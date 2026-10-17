"""Spotify Connect alıcısı: telefondaki / bilgisayardaki Spotify uygulamasından bu cihazı hoparlör olarak seçme (go-librespot).

Spotify web uygulamasından (backend/webapps.py: ekranda açılan Chromium penceresi, profili data/webapps/spotify) bağımsızdır;
biri diğerine dokunmaz. Spotify Premium gerekir (Connect, Spotify'ın kuralı).

go-librespot tek bir dosyadır, root gerektirmez: install() onu GitHub'dan data/spconnect/ altına indirir (Ayarlar'daki "Kur"
düğmesi). Arka ucun alt süreci olarak çalışır; adı ve aç / kapat ayarı settings "spconnect" bölümündedir.

Ses yolu: AirPlay ile aynı (bt._pcm(): DAC + spektrum kanalı, EQ açıksa EQ'lu); çıkış Bluetooth hoparlörse onun aygıtı.

DAC paylaşımı: go-librespot'un olay kanalı (ws /events) dinlenir. Çalmak üzereyken (active / will_play) radyo, müzik,
telefon ve AirPlay susar. Başka biri başlamak isterse release_dac(): önce duraklatılır; ses aygıtını yine de bırakmazsa
süreç yeniden başlatılır (bağlantı düşer, DAC boşalır).
"""
import asyncio
import hashlib
import io
import json
import logging
import os
import signal
import tarfile
import time
import urllib.request
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("spconnect")

DATA = Path(__file__).resolve().parent.parent / "data"
HOME = DATA / "spconnect"
BIN = HOME / "go-librespot"
CONF_DIR = HOME / "conf"                 # config.yml + state.json (hesap anahtarı: yedeğe girmez)
API = 3678
RELEASE = "0.10.3"
ARCH = {"aarch64": ("go-librespot_linux_arm64.tar.gz", "fdab3c06f3a776a3f696afb26aa59fbdea63557e24d3c39f2df2830ab1851a42")}
URL = "https://github.com/devgianlu/go-librespot/releases/download/v%s/%s"


def _http(method, path, body=None, timeout=4):
    data = json.dumps(body).encode() if body is not None else (b"" if method == "POST" else None)
    req = urllib.request.Request("http://127.0.0.1:%d%s" % (API, path), data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        raw = r.read()
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


class SpotifyConnect:
    def __init__(self, radio, audio, bluetooth, dac_keeper):
        self.radio, self.audio, self.bt, self.keeper = radio, audio, bluetooth, dac_keeper
        self.airplay = None              # AirPlay alıcısı: biz başlarken susar
        self.proc = None
        self.active = False              # bir Spotify uygulaması bu cihazı seçmiş
        self.playing = False
        self.paused = False
        self.track = {}
        self.pos = 0                     # ms, self.pos_at anındaki konum
        self.pos_at = 0.0
        self.user = ""
        self.installing = False
        self.error = None
        self._want = False
        self._pcm = None
        self._restarting = False
        self._lock = asyncio.Lock()         # apply / yeniden başlatma üst üste binmesin (aynı kapı: biri düşüyordu)
        self._began = 0.0
        self._retried = False
        dac_keeper.spconnect = self
        bluetooth.spconnect = self

    @staticmethod
    def installed():
        return BIN.is_file() and os.access(BIN, os.X_OK)

    # ---------------------------------------------------------------- kurulum
    def _download(self):
        name, digest = ARCH[os.uname().machine]
        with urllib.request.urlopen(URL % (RELEASE, name), timeout=60) as r:
            data = r.read(40 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("İndirilen dosya doğrulanamadı")
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as t:
            f = t.extractfile("go-librespot")
            HOME.mkdir(parents=True, exist_ok=True)
            tmp = BIN.with_name("go-librespot.tmp")
            tmp.write_bytes(f.read())
            tmp.chmod(0o755)
            tmp.replace(BIN)

    async def install(self):
        if self.installing:
            return
        if os.uname().machine not in ARCH:
            raise ValueError("Bu işlemci için hazır sürüm yok")
        self.installing, self.error = True, None
        self.publish()
        try:
            await asyncio.to_thread(self._download)
            log.info("go-librespot %s kuruldu", RELEASE)
        except Exception as e:  # noqa: BLE001
            log.warning("go-librespot indirilemedi: %s", e)
            self.error = "İndirilemedi; internet bağlantısını denetle"
        finally:
            self.installing = False
        await self.apply()

    # ---------------------------------------------------------------- yapılandırma + süreç
    def _device(self):
        eq = settings_store.get("audio").get("eq_enabled")
        if self.audio.output == "bt":
            return "mh_bt_eq" if eq else "mh_bt_out"
        return self.bt._pcm()

    def _write_conf(self, name, device):
        cfg = settings_store.get("spconnect")
        CONF_DIR.mkdir(parents=True, exist_ok=True)
        (CONF_DIR / "config.yml").write_text("\n".join([
            "# Otomatik üretilir (backend/spconnect.py) — elle düzenleme",
            "device_name: %s" % json.dumps(name, ensure_ascii=False),
            "device_type: speaker",
            "zeroconf_enabled: true",
            "zeroconf_backend: %s" % ("avahi" if os.path.exists("/run/avahi-daemon/socket") else "builtin"),
            "credentials:",
            "  type: zeroconf",
            "  zeroconf:",
            "    persist_credentials: true",
            "audio_backend: alsa",
            "audio_device: %s" % json.dumps(device),
            "bitrate: %d" % (cfg["bitrate"] if cfg["bitrate"] in (96, 160, 320) else 320),
            "normalisation_disabled: %s" % ("false" if cfg["normalise"] else "true"),
            "server:",
            "  enabled: true",
            "  address: 127.0.0.1",
            "  port: %d" % API,
            "  image_size: large",
            ""]), encoding="utf-8")

    async def run(self):
        await self.apply()
        asyncio.create_task(self._events())
        while True:                       # süreç düşerse yeniden başlat; EQ / çıkış değiştiyse boştayken yeni aygıta geç
            await asyncio.sleep(3)
            if not self._want or self._restarting:
                continue
            if not self.proc or self.proc.returncode is not None:
                async with self._lock:                     # apply ile aynı anda ikinci süreç açılmasın
                    if self._want and (not self.proc or self.proc.returncode is not None):
                        await self._start()
                        self.publish()
            elif not self.playing and self._pcm and self._pcm != self._device() and not self._holds_pcm():
                await self._restart()

    async def apply(self):
        async with self._lock:
            self._want = bool(settings_store.get("spconnect")["enabled"]) and self.installed()
            await self._stop()
            if self._want:
                await self._start()
            self.publish()

    async def _start(self):
        name = (settings_store.get("spconnect")["name"] or "").strip() or "STM.audio"
        self._pcm = self._device()
        try:
            self._write_conf(name, self._pcm)
            self.proc = await asyncio.create_subprocess_exec(
                str(BIN), "--config_dir", str(CONF_DIR), stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
                start_new_session=True)
            asyncio.create_task(self._log_stderr(self.proc))
            log.info("Spotify Connect alıcısı açık: %s (aygıt %s)", name, self._pcm)
        except OSError as e:
            log.warning("Spotify Connect başlatılamadı: %s", e)
            self.proc = None

    async def _log_stderr(self, proc):
        try:
            while True:
                line = await proc.stderr.readline()
                if not line:
                    break
                text = line.decode(errors="replace").strip()
                if "level=info" not in text:              # yalnız uyarı ve hatalar
                    log.info("go-librespot: %s", text[:240])
        except Exception:  # noqa: BLE001
            pass

    async def _stop(self):
        p, self.proc = self.proc, None
        if p and p.returncode is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
                await asyncio.wait_for(p.wait(), 3)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        if self.active or self.playing or self.track:
            self.active = self.playing = self.paused = False
            self.track = {}
            self.publish()

    async def _restart(self):
        async with self._lock:
            self._restarting = True
            try:
                await self._stop()
                if self._want:
                    await self._start()
            finally:
                self._restarting = False

    def _holds_pcm(self):
        """go-librespot bir ALSA ses aygıtını açık tutuyor mu (duraklatılmışken de tutabilir)."""
        p = self.proc
        if not p or p.returncode is not None:
            return False
        try:
            for fd in os.listdir("/proc/%d/fd" % p.pid):
                try:
                    if os.readlink("/proc/%d/fd/%s" % (p.pid, fd)).startswith("/dev/snd/pcm"):
                        return True
                except OSError:
                    pass
        except OSError:
            pass
        return False

    # ---------------------------------------------------------------- DAC paylaşımı
    async def begin(self):
        """Spotify çalmak üzere: diğer sesleri sustur, DAC'ı boşalt."""
        log.info("Spotify Connect çalmaya başlıyor: radyo / müzik / telefon susuyor")
        self._began, self._retried = time.monotonic(), False
        for what, call in (("Bluetooth", lambda: self.bt.release_dac(pause_phone=True)),
                           ("radyo", self.radio.stop_any),
                           ("AirPlay", lambda: self.airplay.release_dac() if self.airplay else asyncio.sleep(0)),
                           ("DAC bekletici", lambda: self.keeper.release(hold=6.0))):
            try:
                await call()
            except Exception as e:  # noqa: BLE001
                log.info("%s bırakılamadı: %s", what, e)

    async def release_dac(self):
        """Radyo / müzik / telefon / AirPlay başlıyor: Spotify'ı duraklat; ses aygıtını bırakmazsa bağlantıyı düşür."""
        if not self.proc or self.proc.returncode is not None or self._restarting:
            return
        if self.playing:
            log.info("başka bir kaynak başlıyor: Spotify Connect duraklatılıyor")
            self.playing = False
            try:
                await asyncio.to_thread(_http, "POST", "/player/pause")
            except Exception as e:  # noqa: BLE001
                log.info("duraklatılamadı: %s", e)
            self.publish()
        for _ in range(12):                               # en fazla ~0.6 sn: aygıtı kendiliğinden bıraksın
            if not self._holds_pcm():
                return
            await asyncio.sleep(0.05)
        log.info("Spotify Connect ses aygıtını bırakmadı: yeniden başlatılıyor")
        await self._restart()

    # ---------------------------------------------------------------- olaylar
    async def _events(self):
        import websockets
        while True:
            if not self._want or not self.proc or self.proc.returncode is not None:
                await asyncio.sleep(2)
                continue
            try:
                async with websockets.connect("ws://127.0.0.1:%d/events" % API, open_timeout=4) as ws:
                    await self._sync()
                    async for msg in ws:
                        try:
                            ev = json.loads(msg)
                        except ValueError:
                            continue
                        await self._on(ev.get("type"), ev.get("data") or {})
            except Exception:  # noqa: BLE001
                await asyncio.sleep(1.5)

    async def _sync(self):
        """Olay kanalı (yeniden) bağlandı: şimdiki durumu al."""
        try:
            st = await asyncio.to_thread(_http, "GET", "/status") or {}
        except Exception:  # noqa: BLE001
            return
        self.user = st.get("username") or ""
        t = st.get("track")
        if t:
            self._set_track(t)
            self.paused = bool(st.get("paused"))
            self.playing = not st.get("paused") and not st.get("stopped")
            self.active = True
        self.publish()

    def _set_track(self, t):
        self.track = {"uri": t.get("uri"), "title": t.get("name") or "", "artist": ", ".join(t.get("artist_names") or []),
                      "album": t.get("album_name") or "", "art": t.get("album_cover_url") or None,
                      "duration": t.get("duration") or 0}
        self.pos, self.pos_at = t.get("position") or 0, time.time()

    async def _on(self, typ, d):
        if typ == "active":
            self.active = True
            if not self.user:
                asyncio.create_task(self._sync())
            await self.begin()                            # cihaz seçildi: şarkı yüklenirken DAC boşalsın
        elif typ == "inactive":
            self.active = self.playing = self.paused = False
            self.track = {}
        elif typ == "metadata":
            self._set_track(d)
        elif typ in ("will_play", "playing"):
            if not self.playing:
                self.playing, self.paused = True, False
                if time.monotonic() - self._began > 3:
                    await self.begin()
            self.pos_at = time.time() if typ == "playing" else self.pos_at
        elif typ == "paused":
            if self.playing:                              # konumu dondur
                self.pos += int((time.time() - self.pos_at) * 1000)
            self.playing, self.paused = False, True
        elif typ in ("not_playing", "stopped"):
            self.playing = False
            if typ == "stopped":
                self.paused = False
        elif typ == "seek":
            self.pos, self.pos_at = d.get("position") or 0, time.time()
        elif typ == "playback_error":
            log.warning("Spotify çalma hatası (%s / %s): %s", d.get("stage"), d.get("kind"), d.get("message"))
            # DAC tam o anda başkasındaydı (radyo yeni susuyordu): bir kez yeniden dene
            if d.get("stage") == "playback" and not self._retried and time.monotonic() - self._began < 6:
                self._retried = True
                asyncio.create_task(self._retry())
            else:
                self.playing = False
        else:
            return
        self.publish()

    async def _retry(self):
        await asyncio.sleep(0.6)
        try:
            await asyncio.to_thread(_http, "POST", "/player/resume")
        except Exception as e:  # noqa: BLE001
            log.info("yeniden denenemedi: %s", e)

    async def control(self, action):
        path = {"play": "/player/resume", "pause": "/player/pause", "toggle": "/player/playpause",
                "next": "/player/next", "prev": "/player/prev"}.get(action)
        if not path:
            raise ValueError("Bilinmeyen işlem")
        if not self.proc or self.proc.returncode is not None:
            raise ValueError("Spotify Connect kapalı")
        try:
            await asyncio.to_thread(_http, "POST", path)
        except Exception:  # noqa: BLE001
            raise ValueError("Spotify yanıt vermedi")

    # ---------------------------------------------------------------- durum
    def snapshot(self):
        cfg = settings_store.get("spconnect")
        t = self.track
        return {"installed": self.installed(), "installing": self.installing, "error": self.error,
                "enabled": bool(cfg["enabled"]), "name": cfg["name"] or "STM.audio", "bitrate": cfg["bitrate"],
                "normalise": bool(cfg["normalise"]),
                "running": bool(self.proc and self.proc.returncode is None), "active": self.active,
                "playing": self.playing, "paused": self.paused, "user": self.user,
                "title": t.get("title", ""), "artist": t.get("artist", ""), "album": t.get("album", ""),
                "art": t.get("art"), "duration": t.get("duration", 0), "position": self.pos, "at": self.pos_at}

    def publish(self):
        hub.publish("spconnect", self.snapshot())
