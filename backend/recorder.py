"""Radyo kaydı: çalan web radyo yayınını takılı bir diske (USB bellek / SSD) olduğu gibi yazar.

Ses yeniden kodlanmaz (ffmpeg -c copy): kalite kaybı yok, işlemci yükü çok düşük. ffmpeg ayrı bir süreçte en düşük
öncelikle (nice 19, ionice idle) çalışır; çalmaya, ekrana ya da arka uca dokunmaz. Dahili hafızaya (SD kart) asla
yazılmaz: kayıt yeri yalnız /media/mediahub altındaki yazılabilir disklerden seçilir.

Dosyalar <disk>/Radyo Kayıtları/<istasyon> <tarih saat>.<uzantı>; yazılırken sonuna ".part" eklenir (MPD yarım dosyayı
taramaz), bitince adı düzeltilir ve müzik kütüphanesi o klasörü tarar. Elektrik kesilip yarım kalanlar açılışta
düzeltilir.

Kayıt kendiliğinden durur: istasyon değişince ya da radyo durunca, en uzun süre dolunca, diskte yer azalınca, disk
çıkarılınca ya da yayın uzun süre gelmeyince.

Uygulama kaydı (YouTube, Spotify, SoundCloud...; uygulamadaki yüzen düğmeden): yayın adresi yoktur, uygulamanın sesi
spektrum kanalından (levels.py "app": 48 kHz, 16 bit) alınıp ffmpeg ile AAC'ye (192 kbps, .aac) kodlanır. Aynı klasöre
yazılır (Ses Düzenleyici'de açılır). Duraklatılınca kayıt bekler (ses gelmez, dosya büyümez; "yayın kesildi" sayılmaz);
uygulama kapanınca biter. Çalan şarkı biliniyorsa ad "Sanatçı - Şarkı <tarih>" olur ve etiketlere de yazılır.
"""
import asyncio
import logging
import os
import re
import signal
import time
import urllib.request
from pathlib import Path

import hub
import settings_store
from storage import KIND_NAMES, mounted

log = logging.getLogger("recorder")

FOLDER = "Radyo Kayıtları"
MIN_FREE = 300 * 1024 * 1024          # diskte bu kadar yer kalınca kayıt durur
CHECK_S = 5
STALL_S = 60                          # dosya bu kadar süre büyümezse yayın kesilmiş sayılır
# codec -> (uzantı, ffmpeg biçimi)
FORMATS = {"mp3": ("mp3", "mp3"), "aac": ("aac", "adts"), "flac": ("flac", "flac"),
           "vorbis": ("ogg", "ogg"), "opus": ("opus", "ogg")}


class RecorderError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def targets():
    """Kayıt yapılabilecek diskler: takılı, yazılabilir USB / SSD (SD kart ve optik sürücü değil)."""
    out = []
    for name, v in mounted().items():
        if v.get("readonly") or str(v.get("dev", "")).startswith("/dev/sr") or v.get("kind") == "sd":
            continue
        try:
            st = os.statvfs(v["path"])
        except OSError:
            continue
        out.append({"id": name, "path": v["path"], "kind": v.get("kind", "disk"),
                    "label": KIND_NAMES.get(v.get("kind"), "Disk"), "free": st.f_bavail * st.f_frsize})
    out.sort(key=lambda d: ({"ssd": 0, "usb": 1}.get(d["kind"], 2), d["id"]))
    return out


def _safe(name):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", name or "Radyo")
    return re.sub(r"\s+", " ", name).strip(" .")[:60] or "Radyo"


def _resolve(url):
    """.pls / .m3u çalma listesi ise içindeki ilk yayın adresi (m3u8 = HLS, ffmpeg kendisi açar)."""
    path = url.lower().split("?")[0]
    if not (path.endswith(".pls") or path.endswith(".m3u")):
        return url
    req = urllib.request.Request(url, headers={"User-Agent": "STM.audio"})
    with urllib.request.urlopen(req, timeout=10) as r:
        text = r.read(65536).decode("utf-8", "replace")
    for line in text.splitlines():
        line = line.strip()
        m = re.match(r"(?i)^file\d+\s*=\s*(\S+)", line)
        if m:
            return m.group(1)
        if re.match(r"^https?://", line):
            return line
    raise RecorderError("Yayın adresi bulunamadı")


class Recorder:
    def __init__(self, radio, storage):
        self.radio, self.storage = radio, storage
        self.proc = None
        self.info = None              # kayıt sürerken: {station, sid, disk, path, started_at}
        self.last = None              # son biten kayıt: {name, disk, size, reason}
        self.error = None
        self._task = None
        self._stopping = False
        radio.listeners.append(self._on_radio)

    # ---- durum ----
    def snapshot(self):
        cur = None
        if self.info:
            try:
                size = os.path.getsize(self.info["path"])
            except OSError:
                size = 0
            cur = {k: self.info[k] for k in ("station", "sid", "disk", "started_at")}
            cur["app"] = self.info.get("app")
            cur["name"] = os.path.basename(self.info["final"])
            cur["size"] = size
        return {"active": bool(self.info), "starting": bool(self.info) and self.proc is None,
                "current": cur, "last": self.last, "error": self.error, "targets": targets()}

    def _publish(self):
        hub.publish("recorder", self.snapshot())

    def _target(self):
        disks = targets()
        if not disks:
            raise RecorderError("Kayıt için USB bellek ya da SSD takın")
        want = settings_store.get("recorder").get("target")
        for d in disks:
            if d["id"] == want:
                return d
        if want:
            raise RecorderError(f"Kayıt yeri ({want}) takılı değil; Genel Ayarlar > Radyo Kaydı'ndan seçin")
        return disks[0]               # seçilmemiş: SSD, yoksa USB

    # ---- komutlar ----
    async def start(self):
        if self.info:
            return self.snapshot()
        st = getattr(self.radio, "last_state", None) or {}
        station = st.get("station")
        if not station or not st.get("desired") or st.get("state") != "play":
            raise RecorderError("Kayıt için önce bir radyo istasyonu çalın")
        disk = self._target()
        if disk["free"] < MIN_FREE * 2:
            raise RecorderError(f"{disk['label']} üzerinde yer kalmadı")
        folder = Path(disk["path"]) / FOLDER
        stamp = time.strftime("%Y-%m-%d %H.%M")
        self.error = None
        self.info = {"station": station["name"], "sid": station["id"], "disk": disk["id"], "folder": str(folder),
                     "started_at": time.time(), "path": "", "final": str(folder / f"{_safe(station['name'])} {stamp}")}
        self._stopping = False
        self._publish()
        self._task = asyncio.get_running_loop().create_task(self._run(station["url"], folder, stamp))
        return self.snapshot()

    async def stop(self, reason="user"):
        if not self.info:
            return self.snapshot()
        self._stopping = reason
        proc = self.proc
        if self.info.get("app") and getattr(self, "levels", None):
            self.levels.app_sink = None
        if proc and proc.returncode is None:
            if self.info.get("app") and proc.stdin:
                try:
                    proc.stdin.close()                   # uygulama kaydı: girdi biter, ffmpeg dosyayı kapatır
                except Exception:  # noqa: BLE001
                    pass
                return self.snapshot()
            try:
                proc.send_signal(signal.SIGINT)          # ffmpeg dosyayı düzgün kapatır
            except ProcessLookupError:
                pass
        elif self._task and not self.proc:
            self._task.cancel()                          # henüz başlamadı (yayın sorgulanıyor)
        return self.snapshot()

    async def start_app(self, app_id, app_name, meta=None):
        """Açık uygulamanın sesini kaydet (yüzen düğme). levels: Levels (app_sink)."""
        if self.info:
            return self.snapshot()
        if not getattr(self, "levels", None):
            raise RecorderError("Kayıt yapılamıyor")
        disk = self._target()
        if disk["free"] < MIN_FREE * 2:
            raise RecorderError(f"{disk['label']} üzerinde yer kalmadı")
        folder = Path(disk["path"]) / FOLDER
        stamp = time.strftime("%Y-%m-%d %H.%M")
        meta = meta or {}
        artist, title = (meta.get("artist") or "").strip(), (meta.get("title") or "").strip()
        base = _safe(f"{artist} - {title}" if artist and title else title or app_name)
        self.error = None
        self.info = {"station": app_name, "sid": "app:" + app_id, "app": app_id, "disk": disk["id"], "folder": str(folder),
                     "started_at": time.time(), "path": "", "final": str(folder / f"{base} {stamp}"),
                     "tags": {"artist": artist, "title": title} if title else None}
        self._stopping = False
        self._publish()
        self._task = asyncio.get_running_loop().create_task(self._run_app(folder))
        return self.snapshot()

    async def _run_app(self, folder):
        reason, path = "error", None
        try:
            final = Path(self.info["final"] + ".aac")
            n = 2
            while final.exists():
                final = folder / f"{Path(self.info['final']).name} ({n}).aac"
                n += 1
            await asyncio.to_thread(folder.mkdir, parents=True, exist_ok=True)
            path = Path(str(final) + ".part")
            self.info.update(final=str(final), path=str(path))
            limit_s = max(1, int(settings_store.get("recorder").get("max_hours") or 4)) * 3600
            self.proc = await asyncio.create_subprocess_exec(
                "nice", "-n", "10", "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
                "-f", "s16le", "-ar", "48000", "-ac", "2", "-i", "pipe:0",
                "-c:a", "aac", "-b:a", "192k", "-f", "adts", "-t", str(limit_s), "-y", str(path),
                stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
            proc = self.proc

            def sink(data):
                if proc.stdin and not proc.stdin.is_closing():
                    proc.stdin.write(data)
            self.levels.app_sink = sink
            log.info("uygulama kaydı başladı: %s -> %s", self.info["station"], final)
            self._publish()
            reason = await self._watch(path, limit_s)
        except asyncio.CancelledError:
            reason = self._stopping or "user"
        except RecorderError as e:
            self.error = str(e)
        except Exception as e:  # noqa: BLE001
            log.warning("uygulama kaydı hatası: %s", e)
            self.error = "Kayıt yapılamadı"
        finally:
            if getattr(self, "levels", None):
                self.levels.app_sink = None
            await self._finish(path, reason)

    async def _on_radio(self, _status, _song):
        """İstasyon değişti ya da radyo durdu: kayıt da durur (kaydedilen hep dinlenen yayın olsun)."""
        if not self.info or self._stopping or self.info.get("app"):
            return
        r = self.radio
        if not r.desired or r.current_id != self.info["sid"]:
            await self.stop("station")

    # ---- kayıt süreci ----
    async def _probe(self, url):
        proc = await asyncio.create_subprocess_exec(
            "nice", "-n", "19", "ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_name",
            "-of", "csv=p=0", url, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), 20)
        except asyncio.TimeoutError:
            proc.kill()
            raise RecorderError("Yayına ulaşılamadı")
        codec = next((x.strip() for x in out.decode(errors="replace").splitlines() if x.strip()), "")
        if not codec:
            raise RecorderError("Yayına ulaşılamadı")
        return codec

    async def _run(self, url, folder, stamp):
        reason, path = "error", None
        try:
            url = await asyncio.to_thread(_resolve, url)
            codec = await self._probe(url)
            ext, fmt = FORMATS.get(codec, ("mka", "matroska"))
            final = Path(self.info["final"] + "." + ext)
            n = 2
            while final.exists():
                final = folder / f"{Path(self.info['final']).name} ({n}).{ext}"
                n += 1
            await asyncio.to_thread(folder.mkdir, parents=True, exist_ok=True)
            path = Path(str(final) + ".part")
            self.info.update(final=str(final), path=str(path))
            limit_s = max(1, int(settings_store.get("recorder").get("max_hours") or 4)) * 3600
            self.proc = await asyncio.create_subprocess_exec(
                "nice", "-n", "19", "ionice", "-c", "3",
                "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
                "-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "10", "-rw_timeout", "30000000",
                "-i", url, "-vn", "-sn", "-dn", "-c:a", "copy", "-f", fmt, "-t", str(limit_s), "-y", str(path),
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
            log.info("kayıt başladı: %s -> %s (%s)", self.info["station"], final, codec)
            self._publish()
            reason = await self._watch(path, limit_s)
        except asyncio.CancelledError:
            reason = self._stopping or "user"
        except RecorderError as e:
            self.error = str(e)
        except Exception as e:  # noqa: BLE001
            log.warning("kayıt hatası: %s", e)
            self.error = "Kayıt yapılamadı"
        finally:
            await self._finish(path, reason)

    async def _watch(self, path, limit_s):
        proc, last_size, grew_at = self.proc, -1, time.monotonic()
        while True:
            try:
                await asyncio.wait_for(proc.wait(), CHECK_S)
                break
            except asyncio.TimeoutError:
                pass
            if self._stopping:
                continue
            try:
                size = os.path.getsize(path)
                free = os.statvfs(path.parent)
                free = free.f_bavail * free.f_frsize
            except OSError:
                self._stopping = "disk"                 # disk çıkarıldı
                proc.kill()
                continue
            if size != last_size:
                last_size, grew_at = size, time.monotonic()
            if free < MIN_FREE:
                await self.stop("full")
            elif time.monotonic() - grew_at > STALL_S and not (self.info and self.info.get("app")):   # uygulama duraklatılmış olabilir
                await self.stop("stalled")
            elif self.info and time.time() - self.info["started_at"] > limit_s + 30:
                await self.stop("limit")
            self._publish()
        if self._stopping:
            return self._stopping
        err = (await proc.stderr.read()).decode(errors="replace").strip() if proc.stderr else ""
        if proc.returncode == 0 and self.info and time.time() - self.info["started_at"] >= limit_s - 5:
            return "limit"
        if err:
            log.warning("ffmpeg: %s", err.splitlines()[-1])
        if not os.path.exists(path.parent):
            return "disk"
        return "stream"

    async def _finish(self, path, reason):
        info, self.proc, self._task = self.info, None, None
        self.info, self._stopping = None, False
        msgs = {"disk": "Disk çıkarıldı, kayıt durdu", "full": "Diskte yer kalmadı, kayıt durdu",
                "stalled": "Yayın kesildi, kayıt durdu", "stream": "Yayın kesildi, kayıt durdu"}
        if reason in msgs and not self.error:
            self.error = msgs[reason]
        if path and info:
            final = Path(info["final"])
            try:
                size = path.stat().st_size
                if size < 16 * 1024:                       # birkaç saniyelik boş kayıt: tutma
                    path.unlink()
                else:
                    path.rename(final)
                    if info.get("tags"):                   # uygulama kaydı: çalan şarkının adı etiketlere
                        try:
                            from rec_editor import _id3_write
                            st = final.stat()
                            await asyncio.to_thread(_id3_write, final, info["tags"]["artist"], info["tags"]["title"], None, False)
                            os.utime(final, (st.st_atime, st.st_mtime))
                        except Exception as e:  # noqa: BLE001
                            log.info("kayıt etiketlenemedi: %s", e)
                    self.last = {"name": final.name, "disk": info["disk"], "size": size, "reason": reason,
                                 "seconds": int(time.time() - info["started_at"])}
                    log.info("kayıt bitti (%s): %s, %d KB", reason, final, size // 1024)
                    await self.storage._update_db(f"{info['disk']}/{FOLDER}")      # müzik çalarda görünsün
            except OSError as e:
                log.warning("kayıt dosyası kapatılamadı: %s", e)
        self._publish()

    async def run(self):
        """Açılışta: elektrik kesintisinde yarım kalan kayıtların adını düzelt."""
        for d in targets():
            folder = Path(d["path"]) / FOLDER
            try:
                for p in folder.glob("*.part"):
                    p.rename(p.with_suffix(""))
                    log.info("yarım kalan kayıt kurtarıldı: %s", p.with_suffix("").name)
            except OSError:
                pass
