"""CD / DVD'den kopyalama (Depolama > CD / DVD Kopyala sayfası, frontend app/views/disc.js).

Sürücü: /dev/sr0 (M.2 -> SATA dönüştürücü üzerinden DVD-RW). İki tür disk:
  data   CD-R / DVD üzerinde dosyalar (MP3, FLAC, video...): sistem bağlar (config/automount, salt okunur),
         seçilen hedefe klasör yapısıyla aynen kopyalanır (biçim değişmez).
  audio  Ses CD'si (CDDA): her parça cdparanoia ile okunur, FLAC (kayıpsız) ya da MP3'e (lame) kodlanır.
         Albüm / sanatçı / parça adları MusicBrainz'den (disk kimliği, TOC) aranır; bulunamazsa "Parça 01".
Hedef: takılı disklerden biri (M.2 SSD, USB) ya da dahili hafıza (~/Music); bitince MPD kütüphanesi taranır.
İş tek seferde bir tane; Duraklat (kopyalama bekler / cdparanoia SIGSTOP), Devam, İptal (yarım dosya silinir).
Durum "disc" ve "disc_job" olaylarıyla yayınlanır. Sürücü yokken "demo" aynı akışı dosya yazmadan canlandırır.
"""
import asyncio
import json
import logging
import os
import re
import shutil
import signal
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

import hub
import services
from storage import MUSIC_DIR, _unescape, mounted

log = logging.getLogger("disc")

DRIVE = "/dev/sr0"
PLAY_SPEED = 4      # doğrudan çalarken sürücü hızı (x): ince sürücü tam hızda (24x) diski okuyamıyor, ses takılıyordu
RIP_SPEEDS = (4, 8, 12, 16, 24)      # kopyalarken sürücü hız kademeleri (x); duruma göre kendiliğinden seçilir
RIP_START = 2                        # başlangıç kademesi (12x)
CHUNK = 1 << 20                                       # kopyalama parçası (1 MB): duraklat / iptal bu aralıkla denetlenir
AUDIO_EXT = {"mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "wma", "aiff", "aif", "ape", "wv", "dsf", "dff"}
VIDEO_EXT = {"mp4", "mkv", "avi", "mov", "webm", "m4v", "wmv", "mpg", "mpeg", "ts", "vob"}
FORMATS = {
    "flac": {"ext": "flac", "label": "FLAC (kayıpsız)"},
    "mp3-320": {"ext": "mp3", "label": "MP3 320 kbps"},
    "mp3-v0": {"ext": "mp3", "label": "MP3 V0 (~245 kbps)"},
}
TOOLS = {"cdparanoia": "cdparanoia", "flac": "flac", "lame": "lame"}
APT_HINT = "sudo apt install -y cdparanoia flac lame"
SAFE = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def _safe(name, fallback="Disk"):
    name = SAFE.sub("_", (name or "").strip()).strip(". ")
    return name[:80] or fallback


def _udev(dev):
    try:
        out = os.popen(f"udevadm info --query=property --name={dev} 2>/dev/null").read()
    except OSError:
        return {}
    return dict(line.split("=", 1) for line in out.splitlines() if "=" in line)


def _mount_of(dev):
    try:
        with open("/proc/mounts") as f:
            for line in f:
                d, mp = line.split()[:2]
                if d == dev:
                    return _unescape(mp)
    except OSError:
        pass
    return None


_probe = {}         # yol -> (zaman, yazılamıyor mu)


def _unwritable(path):
    """Bağlı görünen ama yazılamayan disk (kablo / besleme / bozuk dosya sistemi): küçük bir deneme dosyasıyla sına.
    Sonuç 20 sn saklanır; disk bilgisi sık sorulduğu için her seferinde yazmayız."""
    now = time.monotonic()
    hit = _probe.get(path)
    if hit and now - hit[0] < 20:
        return hit[1]
    probe = os.path.join(path, ".stm-yazma-denemesi")
    try:
        with open(probe, "w") as f:
            f.write("1")
        os.unlink(probe)
        bad = False
    except OSError:
        bad = True
    _probe[path] = (now, bad)
    return bad


def _read_error(msg):
    """cdparanoia'nın İngilizce hata çıktısını kısa Türkçe iletiye çevir."""
    low = (msg or "").lower()
    if "no medium" in low or "not ready" in low or "unable to open disc" in low:
        return "Sürücüde disk yok ya da disk okunamıyor"
    return "Okuma hatası (çizik)"


def _error_text(e):
    """Sistem hatasını (İngilizce errno metni) ekranda gösterilecek Türkçe iletiye çevir."""
    import errno
    if isinstance(e, OSError):
        msg = {errno.EIO: "Hedef diske yazılamıyor (disk hatası). Başka bir hedef seçin.",
               errno.ENOSPC: "Hedef diskte yer kalmadı",
               errno.EROFS: "Hedef disk salt okunur, yazılamıyor",
               errno.EACCES: "Hedef klasöre yazma izni yok",
               errno.ENOENT: "Hedef klasör bulunamadı (disk çıkarılmış olabilir)",
               errno.ENODEV: "Hedef disk bağlı değil"}.get(e.errno)
        if msg:
            return msg
    return str(e)


def set_speed(x=PLAY_SPEED):
    """Sürücünün okuma hızını sınırla (CDROM_SELECT_SPEED); disk değişene kadar geçerli. Olmazsa sessizce geç."""
    import fcntl
    try:
        fd = os.open(DRIVE, os.O_RDONLY | os.O_NONBLOCK)
    except OSError as e:
        log.info("sürücü hızı ayarlanamadı: %s", e)
        return False
    try:
        fcntl.ioctl(fd, 0x5322, int(x))
        return True
    except OSError as e:
        log.info("sürücü hızı ayarlanamadı: %s", e)
        return False
    finally:
        os.close(fd)


class Paused(Exception):
    pass


class Cancelled(Exception):
    pass


class DiscManager:
    def __init__(self, radio, storage):
        self._names = {}                 # kopyalamada kullanıcının verdiği dosya adları
        self._ejecting_at = 0.0          # ekrandan çıkarıldı (sürücü düğmesiyle çıkarılmadan ayırmak için)
        self.radio = radio
        self.storage = storage
        self.demo = None                              # demo diski: {"kind": "audio" | "data"}
        self.job = None                               # çalışan / biten iş durumu (dict)
        self._task = None
        self._resume = threading.Event(); self._resume.set()
        self._cancel = threading.Event()
        self._proc = None                             # çalışan cdparanoia / kodlayıcı
        self._last_pub = 0
        self._mb_cache = {}

    # ---------------------------------------------------------------- disk bilgisi
    def tools(self):
        return {k: bool(shutil.which(v)) for k, v in TOOLS.items()}

    def destinations(self):
        """Yazılabilir hedefler: takılı diskler + dahili hafıza."""
        out = []
        for name, v in sorted(mounted().items()):
            if v.get("readonly") or v["dev"] == DRIVE:
                continue
            try:
                st = os.statvfs(v["path"])
                free = st.f_bavail * st.f_frsize
            except OSError:
                free = None
            kind = v.get("kind", "disk")
            bad = _unwritable(v["path"])
            out.append({"id": v["path"], "name": name, "kind": kind, "free": free, "lib": name, "bad": bad})
        try:
            st = os.statvfs(MUSIC_DIR)
            free = st.f_bavail * st.f_frsize
        except OSError:
            free = None
        out.append({"id": "internal", "name": "Dahili Hafıza", "kind": "internal", "free": free, "lib": ""})
        # M.2 SSD önce (müzik arşivi için asıl hedef)
        out.sort(key=lambda d: (bool(d.get("bad")), {"ssd": 0, "usb": 1, "disk": 2, "internal": 3}.get(d["kind"], 2)))
        return out

    async def _destinations(self):
        """Hedef listesi ayrı iş parçacığında: takılmış bir disk (yanıt vermeyen SSD) arayüzü dondurmasın."""
        task = getattr(self, "_dest_task", None)
        if task is None or task.done():
            task = self._dest_task = asyncio.get_running_loop().run_in_executor(None, self.destinations)
        try:
            self._dest_last = await asyncio.wait_for(asyncio.shield(task), 2)
        except asyncio.TimeoutError:
            log.info("hedef diskler 2 sn içinde yanıt vermedi; son bilinen liste kullanılıyor")
        except Exception as e:  # noqa: BLE001
            log.info("hedef listesi alınamadı: %s", e)
        return getattr(self, "_dest_last", [])

    async def info(self):
        base = {"drive": False, "disc": None, "tools": self.tools(), "apt": APT_HINT, "demo": bool(self.demo),
                "destinations": await self._destinations(), "formats": [{"id": k, "label": v["label"]} for k, v in FORMATS.items()],
                "job": self.job}
        if self.demo:
            return {**base, "drive": True, "disc": self._demo_disc()}
        if not os.path.exists(DRIVE):
            return base
        base["drive"] = True
        p = await asyncio.to_thread(_udev, DRIVE)
        if p.get("ID_CDROM_MEDIA") != "1":
            return base                               # sürücü var, disk yok
        if p.get("ID_CDROM_MEDIA_STATE") == "blank":
            base["disc"] = {"kind": "blank", "label": "Boş disk"}
            return base
        audio = int(p.get("ID_CDROM_MEDIA_TRACK_COUNT_AUDIO") or 0)
        if audio and not p.get("ID_FS_TYPE"):
            base["disc"] = await self._audio_disc(audio)
        else:
            base["disc"] = await asyncio.to_thread(self._data_disc, p)
        return base

    def _data_disc(self, p):
        mp = _mount_of(DRIVE)
        disc = {"kind": "data", "label": p.get("ID_FS_LABEL") or "Veri diski", "fs": p.get("ID_FS_TYPE"),
                "mounted": bool(mp), "path": mp, "files": 0, "audio": 0, "video": 0, "size": 0}
        if mp:
            for root, _dirs, files in os.walk(mp):
                for f in files:
                    try:
                        disc["size"] += os.path.getsize(os.path.join(root, f))
                    except OSError:
                        continue
                    disc["files"] += 1
                    ext = f.rsplit(".", 1)[-1].lower() if "." in f else ""
                    disc["audio"] += ext in AUDIO_EXT
                    disc["video"] += ext in VIDEO_EXT
        return disc

    async def _toc(self):
        """cdparanoia -Q: parça başlangıç sektörleri ve uzunlukları."""
        if not shutil.which("cdparanoia"):
            return []
        proc = await asyncio.create_subprocess_exec("cdparanoia", "-Q", "-d", DRIVE, stdout=asyncio.subprocess.PIPE,
                                                    stderr=asyncio.subprocess.PIPE)
        _out, err = await proc.communicate()
        tracks = []
        for m in re.finditer(r"^\s*(\d+)\.\s+(\d+)\s+\[[^\]]*\]\s+(\d+)", err.decode(errors="replace"), re.M):
            n, length, start = int(m.group(1)), int(m.group(2)), int(m.group(3))
            tracks.append({"n": n, "start": start, "sectors": length, "duration": round(length / 75, 1)})
        return tracks

    async def _audio_disc(self, count):
        tracks = await self._toc()
        if not tracks:
            tracks = [{"n": i + 1, "duration": None} for i in range(count)]
        disc = {"kind": "audio", "label": "Ses CD'si", "artist": None, "album": None, "tracks": tracks,
                "duration": sum(t.get("duration") or 0 for t in tracks) or None}
        meta = await self._musicbrainz(tracks)
        if meta:
            disc.update({"artist": meta["artist"], "album": meta["album"], "label": meta["album"], "year": meta.get("year")})
            for t, title in zip(disc["tracks"], meta["titles"]):
                t["title"] = title
        return disc

    async def _musicbrainz(self, tracks):
        """Albüm bilgisi: MusicBrainz TOC araması (internet yoksa ya da bulunamazsa None)."""
        if not tracks or "start" not in tracks[0]:
            return None
        last = tracks[-1]
        leadout = last["start"] + last["sectors"] + 150
        toc = "+".join(str(x) for x in [1, len(tracks), leadout] + [t["start"] + 150 for t in tracks])
        if toc in self._mb_cache:
            return self._mb_cache[toc]

        def fetch():
            url = services.get("musicbrainz").rstrip("/") + "/discid/-?fmt=json&inc=recordings+artist-credits&toc=" + toc
            req = urllib.request.Request(url, headers={"User-Agent": "STM.audio/1.0 (CM5 media player)"})
            with urllib.request.urlopen(req, timeout=8) as r:
                return json.loads(r.read())
        try:
            data = await asyncio.to_thread(fetch)
        except Exception as e:  # noqa: BLE001
            log.info("MusicBrainz araması yapılamadı: %s", e)
            return None
        for rel in data.get("releases") or []:
            for medium in rel.get("media") or []:
                tr = medium.get("tracks") or []
                if len(tr) != len(tracks):
                    continue
                artist = "".join(a.get("name", "") + a.get("joinphrase", "") for a in rel.get("artist-credit") or [])
                meta = {"artist": artist or None, "album": rel.get("title"), "year": (rel.get("date") or "")[:4] or None,
                        "titles": [t.get("title") for t in tr]}
                self._mb_cache[toc] = meta
                return meta
        self._mb_cache[toc] = None
        return None

    def _demo_disc(self):
        if self.demo["kind"] == "audio":
            titles = ["Gece Yolculuğu", "Kuzey Rüzgârı", "Mavi Saatler", "Sessiz Liman", "Eski Plak", "Şehir Işıkları",
                      "Son Tren", "Yağmur Sonrası", "Uzak Kıyılar", "Veda"]
            tracks = [{"n": i + 1, "duration": 180 + (i * 37) % 120, "title": t} for i, t in enumerate(titles)]
            return {"kind": "audio", "label": "Demo Albüm", "artist": "STM Demo", "album": "Demo Albüm", "year": "2026",
                    "tracks": tracks, "duration": sum(t["duration"] for t in tracks), "demo": True}
        return {"kind": "data", "label": "MP3_ARSIV", "fs": "udf", "mounted": True, "path": None, "files": 48,
                "audio": 46, "video": 0, "size": 412_000_000, "demo": True}

    async def publish(self):
        hub.publish("disc", await self.info())

    async def run(self):
        """Disk takılıp çıkarılınca ekranlara bildir (sürücü varsa 3 sn'de bir udev durumuna bakılır)."""
        last = None
        while True:
            await asyncio.sleep(3)
            if self.demo or not os.path.exists(DRIVE):
                continue
            p = await asyncio.to_thread(_udev, DRIVE)
            sig = (p.get("ID_CDROM_MEDIA"), p.get("ID_FS_LABEL"), p.get("ID_CDROM_MEDIA_TRACK_COUNT"), bool(_mount_of(DRIVE)))
            if sig != last:
                if last is not None and sig[0] == "1" and last[0] != "1":
                    hub.publish("disc_inserted", {"t": time.time()})
                elif last is not None and last[0] == "1" and sig[0] != "1" and time.time() - self._ejecting_at > 15:
                    hub.publish("disc_eject", {"stage": "done", "t": time.time()})     # sürücünün kendi düğmesiyle çıkarıldı
                last = sig
                try:
                    await self.publish()
                except Exception as e:  # noqa: BLE001
                    log.warning("disk bilgisi okunamadı: %s", e)

    # ---------------------------------------------------------------- iş durumu
    def _pub_job(self, force=False):
        now = time.monotonic()
        if force or now - self._last_pub > 0.25:
            self._last_pub = now
            hub.publish("disc_job", self.job)

    def _set(self, **kw):
        self.job.update(kw)
        j = self.job
        el = max(0.001, time.time() - j["started"] - j.get("paused_total", 0))
        if j.get("done_bytes") and j.get("total_bytes"):
            j["speed"] = j["done_bytes"] / el
            j["eta"] = max(0, (j["total_bytes"] - j["done_bytes"]) / j["speed"]) if j["speed"] else None
            j["percent"] = round(100 * j["done_bytes"] / j["total_bytes"], 1)
        self._pub_job(force=kw.get("_force", False))

    def _wait(self):
        """İş parçacığından: duraklatılmışsa bekle, iptal edildiyse çık."""
        if not self._resume.is_set():
            t0 = time.time()
            self._resume.wait()
            self.job["paused_total"] = self.job.get("paused_total", 0) + time.time() - t0
        if self._cancel.is_set():
            raise Cancelled()

    # ---------------------------------------------------------------- başlat / denetim
    async def start(self, dest, folder=None, fmt="flac", tracks=None, path="", flat=False, names=None):
        """flat: yeni "Sanatçı - Albüm" klasörü açmadan doğrudan seçilen klasöre yaz (müzik çalardaki "indir").
        names: {parça no: dosya adı (uzantısız)} — kullanıcının verdiği adlar."""
        self._names = {int(k): _safe(v) for k, v in (names or {}).items() if (v or "").strip()}
        if self.job and self.job.get("running"):
            raise ValueError("Bir kopyalama zaten sürüyor")
        info = await self.info()
        disc = info["disc"]
        if not disc or disc["kind"] not in ("audio", "data"):
            raise ValueError("Sürücüde kopyalanacak bir disk yok")
        dests = {d["id"]: d for d in info["destinations"]}
        if dest not in dests:
            raise ValueError("Hedef bulunamadı")
        d = dests[dest]
        if d.get("bad"):
            raise ValueError("Hedef diske yazılamıyor (disk hatası). Başka bir hedef seçin.")
        if disc["kind"] == "audio" and not disc.get("demo"):
            missing = [k for k, ok in info["tools"].items() if not ok and (k == "cdparanoia" or k == ("flac" if fmt == "flac" else "lame"))]
            if missing:
                raise ValueError("Gerekli araçlar kurulu değil: " + ", ".join(missing) + " (" + APT_HINT + ")")
        if fmt not in FORMATS:
            fmt = "flac"
        default = disc.get("label") or "Disk"
        if disc["kind"] == "audio" and disc.get("artist") and disc.get("album"):
            default = f'{disc["artist"]} - {disc["album"]}'
        name = _safe(folder or default)
        root = MUSIC_DIR if dest == "internal" else Path(dest)
        # path: hedefin içinde kullanıcının seçtiği alt klasör (ör. "Karışık Müzik Videolarım"); dışına çıkılamaz
        sub = os.path.normpath((path or "").strip("/")) if (path or "").strip("/") else ""
        if sub and (sub == ".." or sub.startswith("../") or os.path.isabs(sub)):
            raise ValueError("Geçersiz klasör")
        parent = root / sub if sub else root
        if not parent.is_dir():
            raise ValueError("Seçilen klasör bulunamadı")
        if not os.access(parent, os.W_OK):
            raise ValueError("Seçilen klasöre yazılamıyor")
        target = parent if flat else parent / name
        self._resume.set(); self._cancel.clear()
        self.job = {"running": True, "paused": False, "kind": disc["kind"], "demo": bool(disc.get("demo")),
                    "format": fmt if disc["kind"] == "audio" else None, "dest": d["name"], "dest_kind": d["kind"],
                    "folder": (sub if flat else (sub + "/" + name) if sub else name) or "", "path": str(target),
                    "lib": "/".join(x for x in (d["lib"], sub, None if flat else name) if x),
                    "label": disc.get("label"), "artist": disc.get("artist"), "album": disc.get("album"),
                    "started": time.time(), "paused_total": 0, "done_items": 0, "total_items": 0,
                    "done_bytes": 0, "total_bytes": 0, "percent": 0, "speed": None, "eta": None,
                    "current": None, "phase": "prepare", "log": [], "error": None, "finished": None}
        runner = self._run_demo if disc.get("demo") else self._run_audio if disc["kind"] == "audio" else self._run_data
        self._task = asyncio.get_running_loop().create_task(self._guard(runner, disc, target, fmt, tracks))
        self._pub_job(force=True)
        return self.job

    async def _guard(self, runner, disc, target, fmt, tracks):
        try:
            await runner(disc, target, fmt, tracks)
            self._set(running=False, paused=False, phase="done", finished=time.time(), current=None, percent=100, _force=True)
            if not self.job["demo"]:
                await self.storage._update_db(self.job["lib"])        # Müzik Çalar'da görünsün
        except Cancelled:
            self._set(running=False, paused=False, phase="cancelled", finished=time.time(), current=None, _force=True)
        except Exception as e:  # noqa: BLE001
            log.exception("kopyalama hatası")
            self._set(running=False, paused=False, phase="error", error=_error_text(e), finished=time.time(), current=None, _force=True)

    def pause(self):
        if not (self.job and self.job.get("running")) or self.job.get("paused"):
            return self.job
        self._resume.clear()
        if self._proc and self._proc.returncode is None:
            try:
                os.kill(self._proc.pid, signal.SIGSTOP)
            except ProcessLookupError:
                pass
        self.job["paused"] = True
        self.job["paused_at"] = time.time()
        self._pub_job(force=True)
        return self.job

    def resume(self):
        if not (self.job and self.job.get("running")) or not self.job.get("paused"):
            return self.job
        if self._proc and self._proc.returncode is None:
            try:
                os.kill(self._proc.pid, signal.SIGCONT)
            except ProcessLookupError:
                pass
        self.job["paused_total"] += time.time() - self.job.pop("paused_at", time.time())
        self.job["paused"] = False
        self._resume.set()
        self._pub_job(force=True)
        return self.job

    def cancel(self):
        if not (self.job and self.job.get("running")):
            return self.job
        self._cancel.set()
        if self._proc and self._proc.returncode is None:
            try:
                os.kill(self._proc.pid, signal.SIGCONT)
                self._proc.kill()
            except ProcessLookupError:
                pass
        self._resume.set()
        return self.job

    def clear(self):
        if self.job and not self.job.get("running"):
            self.job = None
            self._pub_job(force=True)

    async def eject(self):
        if self.job and self.job.get("running"):
            raise ValueError("Kopyalama sürerken disk çıkarılamaz")
        self._ejecting_at = time.time()
        hub.publish("disc_eject", {"stage": "start", "t": time.time()})          # ekranda tepsi açılma animasyonu
        if self.demo:
            self.demo = None
            await self.publish()
            return await self.info()
        part = os.path.basename(DRIVE)
        if _mount_of(DRIVE):
            await asyncio.create_subprocess_exec("systemctl", "stop", "--no-ask-password", f"mediahub-mount@{part}.service")
        proc = await asyncio.create_subprocess_exec("eject", DRIVE, stderr=asyncio.subprocess.PIPE)
        _o, err = await proc.communicate()
        if proc.returncode != 0:
            hub.publish("disc_eject", {"stage": "error", "t": time.time()})
            raise ValueError("Disk çıkarılamadı: " + err.decode(errors="replace").strip()[-200:])
        hub.publish("disc_eject", {"stage": "done", "t": time.time()})
        await asyncio.sleep(1)
        await self.publish()
        return await self.info()

    async def set_demo(self, kind):
        self.demo = {"kind": kind} if kind in ("audio", "data") else None
        if not self.demo and self.job and self.job.get("demo") and not self.job.get("running"):
            self.job = None
            self._pub_job(force=True)
        await self.publish()
        return await self.info()

    # ---------------------------------------------------------------- veri diski: dosya kopyalama
    async def _run_data(self, disc, target, _fmt, _tracks):
        src = disc.get("path")
        if not src:
            raise ValueError("Disk bağlanmadı (salt okunur bağlama bekleniyor)")
        await asyncio.to_thread(self._copy_tree, Path(src), target)

    def _copy_tree(self, src, target):
        files = []
        for root, _dirs, names in os.walk(src):
            for n in sorted(names):
                p = Path(root) / n
                try:
                    files.append((p, p.stat().st_size))
                except OSError:
                    continue
        total = sum(s for _, s in files)
        free = shutil.disk_usage(target.parent if target.parent.exists() else MUSIC_DIR).free
        if total > free:
            raise ValueError("Hedefte yeterli yer yok")
        self._set(total_items=len(files), total_bytes=total, phase="copy", _force=True)
        done = 0
        for i, (p, size) in enumerate(files):
            rel = p.relative_to(src)
            out = target / rel
            out.parent.mkdir(parents=True, exist_ok=True)
            self._set(current=str(rel), current_bytes=0, current_size=size)
            part = out.with_name(out.name + ".part")
            try:
                with open(p, "rb") as fi, open(part, "wb") as fo:
                    while True:
                        self._wait()
                        buf = fi.read(CHUNK)
                        if not buf:
                            break
                        fo.write(buf)
                        done += len(buf)
                        self.job["current_bytes"] = self.job.get("current_bytes", 0) + len(buf)
                        self._set(done_bytes=done)
                part.replace(out)
                ok, msg = True, None
            except Cancelled:
                part.unlink(missing_ok=True)
                raise
            except OSError as e:                      # çizik / okunamayan dosya: atla, kayda yaz
                part.unlink(missing_ok=True)
                ok, msg = False, e.strerror or str(e)
                done += max(0, size - self.job.get("current_bytes", 0))
            self.job["log"].append({"name": str(rel), "size": size, "ok": ok, "error": msg})
            self._set(done_items=i + 1, done_bytes=done, _force=True)

    # ---------------------------------------------------------------- ses CD'si: parça okuma + kodlama
    async def _run_audio(self, disc, target, fmt, tracks):
        sel = [t for t in disc["tracks"] if not tracks or t["n"] in tracks]
        bytes_per = [int((t.get("duration") or 240) * 176400) for t in sel]     # 44.1 kHz, 16 bit, stereo
        self._set(total_items=len(sel), total_bytes=sum(bytes_per), phase="rip", _force=True)
        target.mkdir(parents=True, exist_ok=True)
        ext = FORMATS[fmt]["ext"]
        done = 0
        step, clean = RIP_START, 0
        with tempfile.TemporaryDirectory(prefix="stm-rip-") as tmp:
            for i, (t, nbytes) in enumerate(zip(sel, bytes_per)):
                await asyncio.to_thread(self._wait)
                title = t.get("title") or f"Parça {t['n']:02d}"
                name = getattr(self, "_names", {}).get(t["n"]) or _safe(f"{t['n']:02d} - {title}" if t.get("title") else title)
                wav = Path(tmp) / f"{t['n']:02d}.wav"
                out = target / f"{name}.{ext}"
                k = 2
                while out.exists():                            # aynı adda dosya varsa üzerine yazma
                    out = target / f"{name} ({k}).{ext}"
                    k += 1
                self._set(current=f"{name}.{ext}", phase="rip", current_size=nbytes)
                # 1) okuma (cdparanoia): ilerleme = wav dosyasının büyüklüğü
                # Hız kendiliğinden ayarlanır: parça okunamazsa ya da okuma sürünürse bir kademe düş (aynı parçayı yeniden dene),
                # art arda iki parça rahat okunursa bir kademe çık.
                while True:
                    speed = RIP_SPEEDS[step]
                    self._set(read_speed=speed)
                    t0, paused0 = time.monotonic(), self.job.get("paused_total", 0)
                    self._proc = await asyncio.create_subprocess_exec("cdparanoia", "-q", "-S", str(speed), "-d", DRIVE, "-w", str(t["n"]), str(wav),
                                                                      stderr=asyncio.subprocess.PIPE)
                    while self._proc.returncode is None:
                        try:
                            await asyncio.wait_for(self._proc.wait(), 0.5)
                        except asyncio.TimeoutError:
                            pass
                        if self._cancel.is_set():
                            raise Cancelled()
                        try:
                            cur = wav.stat().st_size
                        except OSError:
                            cur = 0
                        self._set(done_bytes=done + min(cur, nbytes))
                    if self._cancel.is_set():
                        raise Cancelled()
                    ok, msg = self._proc.returncode == 0, None
                    took = time.monotonic() - t0
                    rate = nbytes / 176400 / took if took > 0 else 0          # gerçekleşen okuma hızı (x)
                    steady = self.job.get("paused_total", 0) == paused0 and not self.job.get("paused")
                    if ok:
                        if steady and took > 20 and rate < 1.5 and step > 0:     # sürücü zorlanıyor: sonraki parça daha yavaş
                            step, clean = step - 1, 0
                            log.info("CD okuma yavaş (%.1fx), hız %dx'e düşürüldü", rate, RIP_SPEEDS[step])
                        else:
                            clean += 1
                            if clean >= 2 and step < len(RIP_SPEEDS) - 1:
                                step, clean = step + 1, 0
                        break
                    raw = (await self._proc.stderr.read()).decode(errors="replace").strip()[-160:]
                    log.info("cdparanoia (%dx): %s", speed, raw)
                    msg = _read_error(raw)
                    if step == 0 or "disk yok" in msg:
                        break
                    step, clean = step - 1, 0                                    # daha yavaş hızda aynı parçayı yeniden dene
                    wav.unlink(missing_ok=True)
                    log.info("parça %d okunamadı, %dx hızla yeniden deneniyor", t["n"], RIP_SPEEDS[step])
                # 2) kodlama (flac / lame) + etiketler
                if ok:
                    self._set(phase="encode")
                    tags = {"TITLE": title, "TRACKNUMBER": str(t["n"]), "ALBUM": disc.get("album") or "",
                            "ARTIST": disc.get("artist") or "", "DATE": disc.get("year") or ""}
                    if fmt == "flac":
                        cmd = ["flac", "-5", "-f", "-s", "-o", str(out)] + [f"--tag={k}={v}" for k, v in tags.items() if v] + [str(wav)]
                    else:
                        q = ["-b", "320"] if fmt == "mp3-320" else ["-V", "0"]
                        cmd = ["lame", "--quiet", *q, "--tt", tags["TITLE"], "--tn", tags["TRACKNUMBER"]]
                        for flag, k in (("--tl", "ALBUM"), ("--ta", "ARTIST"), ("--ty", "DATE")):
                            if tags[k]:
                                cmd += [flag, tags[k]]
                        cmd += [str(wav), str(out)]
                    self._proc = await asyncio.create_subprocess_exec(*cmd, stderr=asyncio.subprocess.PIPE)
                    _o, err = await self._proc.communicate()
                    if self._cancel.is_set():
                        out.unlink(missing_ok=True)
                        raise Cancelled()
                    ok = self._proc.returncode == 0
                    msg = None
                    if not ok:                        # kodlayıcının İngilizce çıktısı kayda, ekrana Türkçe ileti
                        log.info("kodlama hatası: %s", err.decode(errors="replace").strip()[-300:])
                        msg = "Hedefe yazılamadı"
                wav.unlink(missing_ok=True)
                done += nbytes
                size = out.stat().st_size if ok and out.exists() else 0
                self.job["log"].append({"name": out.name, "size": size, "ok": ok, "error": msg})
                self._set(done_items=i + 1, done_bytes=done, _force=True)
        self._proc = None

    # ---------------------------------------------------------------- demo: aynı akış, dosya yazılmaz
    async def _run_demo(self, disc, _target, fmt, _tracks):
        if disc["kind"] == "audio":
            items = [(f'{t["n"]:02d} - {t["title"]}.{FORMATS[fmt]["ext"]}', int(t["duration"] * 176400)) for t in disc["tracks"]]
        else:
            items = [(f"Albüm {1 + i // 12}/{i % 12 + 1:02d} - Demo Şarkı {i + 1}.mp3", 6_000_000 + (i * 917_000) % 5_000_000)
                     for i in range(disc["files"])]
        total = sum(s for _, s in items)
        self._set(total_items=len(items), total_bytes=total, phase="rip" if disc["kind"] == "audio" else "copy", _force=True)
        rate = total / 45                             # demo yaklaşık 45 saniyede biter
        done = 0
        for i, (name, size) in enumerate(items):
            self._set(current=name, current_size=size, current_bytes=0)
            left = size
            while left > 0:
                await asyncio.to_thread(self._wait)
                step = min(left, int(rate / 8))
                await asyncio.sleep(0.125)
                left -= step; done += step
                self._set(done_bytes=done)
            ok = not (disc["kind"] == "data" and i == 17)                     # demo: bir dosya "okunamadı" örneği
            self.job["log"].append({"name": name, "size": size if ok else 0, "ok": ok,
                                    "error": None if ok else "Okuma hatası (çizik)"})
            self._set(done_items=i + 1, done_bytes=done, _force=True)
