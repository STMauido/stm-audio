"""TV'de video ("Görüntü ve TV" > Kip: Yalnız video): film TV'de tam ekran oynar, dokunmatik ekran kumanda olur.

TV ayrı bir ekran olarak açıktır (display.py, dahili ekranın sağında). Burada ayrı, hafif bir Chromium penceresi
(frontend/tv.html, kendi profili data/tvplayer) açılır; labwc kuralı (display.py yazar) bu pencereyi TV'ye taşıyıp tam
ekran yapar. Kiosk'taki Video sayfası oynatmayı bu pencereye devreder (app/views/video.js içindeki TV vekili):
  kiosk -> POST /api/tv/cmd {cmd: load | play | pause | seek | stop, url, pos}  -> hub "tvcmd" -> tv.html
  tv.html -> POST /api/tv/state {pos, dur, paused, ended, error}             -> hub "tv"    -> kiosk
Ses: uygulama sesi yolu (amfi ya da "TV hoparlörü"; audio_dsp.py). Video bitince / kapatılınca pencere kapanır, TV boş kalır.
"""
import asyncio
import logging
import os
import shutil
import signal
import time
import urllib.parse
from pathlib import Path

import hub

log = logging.getLogger("tv")

ROOT = Path(__file__).resolve().parent.parent
PROFILE = ROOT / "data" / "tvplayer"
PAGE = "http://127.0.0.1:8000/tv.html"
ENV = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", WAYLAND_DISPLAY="wayland-0")


class TvPlayer:
    def __init__(self, display):
        self.display = display
        self.proc = None
        self.st = {"active": False}
        self._watch = None

    def state(self):
        return self.st

    def _publish(self):
        hub.publish("tv", self.st)

    def available(self):
        """TV bağlı ve "Yalnız video" kipinde mi."""
        s = self.display.state()
        return bool(s.get("tv") and s["tv"].get("enabled") and s["settings"].get("tv_mode") == "video")

    # ---------------------------------------------------------------- pencere
    async def _launch(self, url, pos):
        PROFILE.mkdir(parents=True, exist_ok=True)
        q = urllib.parse.urlencode({"u": url, "t": f"{pos:.1f}"})
        args = ["chromium", "--ozone-platform=wayland", f"--user-data-dir={PROFILE}", f"--app={PAGE}?{q}",
                "--no-first-run", "--noerrdialogs", "--password-store=basic", "--disable-infobars",
                "--autoplay-policy=no-user-gesture-required", "--disable-features=Translate",
                "--check-for-update-interval=31536000", "--disk-cache-dir=/tmp/chromium-tv-cache"]
        self.proc = await asyncio.create_subprocess_exec(*args, env=ENV, stdout=asyncio.subprocess.DEVNULL,
                                                         stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
        self._watch = asyncio.get_running_loop().create_task(self._wait(self.proc))
        log.info("TV oynatıcısı açıldı")

    async def _wait(self, proc):
        await proc.wait()
        if self.proc is proc:                       # pencere kendiliğinden kapandı / çöktü
            self.proc = None
            self.st = {"active": False, "closed": True}
            self._publish()

    def running(self):
        return self.proc is not None and self.proc.returncode is None

    # ---------------------------------------------------------------- komutlar
    async def cmd(self, cmd, url=None, pos=None):
        if cmd == "stop":
            await self.stop()
            return self.st
        if cmd == "load":
            if not self.available():
                raise ValueError("TV bağlı değil ya da \"Yalnız video\" kipinde değil")
            self.st = {"active": True, "url": url, "pos": float(pos or 0), "dur": None, "paused": True, "t": time.time()}
            self._publish()
            if self.running():
                hub.publish("tvcmd", {"cmd": "load", "url": url, "pos": float(pos or 0)})
            else:
                await self._launch(url, float(pos or 0))
            return self.st
        if not self.running():
            return self.st
        hub.publish("tvcmd", {"cmd": cmd, "pos": pos})
        return self.st

    def report(self, data):
        """tv.html'den durum (yarım saniyede bir + olaylarda)."""
        if not self.running():
            return
        self.st = {**self.st, **{k: data.get(k) for k in ("pos", "dur", "paused", "ended", "error", "url")}, "active": True,
                   "t": time.time()}
        self._publish()

    async def stop(self):
        proc, self.proc = self.proc, None
        if proc and proc.returncode is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                await asyncio.wait_for(proc.wait(), 3)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            log.info("TV oynatıcısı kapatıldı")
        if self.st.get("active"):
            self.st = {"active": False}
            self._publish()

    def cleanup(self):
        """Açılışta: önceki arka ucun bıraktığı TV penceresi (profil yolundan tanınır)."""
        if shutil.which("pkill"):
            os.system(f"pkill -f -- '--user-data-dir={PROFILE}' >/dev/null 2>&1")
