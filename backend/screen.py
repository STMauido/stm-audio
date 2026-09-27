"""Ekran parlaklığı: dokunma / boşta parlaklığı, otomatik karartma ve otomatik bekleme.

- Dokunma parlaklığı: ekran kullanılırken. Boşta parlaklığı: "karartma süresi" boyunca
  dokunulmazsa yumuşakça bu değere iner; dokununca, encoder çevrilince ya da butona basılınca geri gelir.
- Etkinlik, dokunmatik ekranın kendi giriş cihazından (/dev/input) okunur: ana arayüzde de,
  YouTube penceresinde de aynı şekilde çalışır. Encoder/buton olayları (hub) de etkinlik sayılır.
- Video (YouTube vb.) açıkken ekran kısılmaz; bir şey çalarken otomatik beklemeye geçilmez
  (bekleme modu çalan her şeyi durdurur).
- "Ekran Sürekli Açık": karartma ve otomatik bekleme devre dışı.
Ayarlar data/settings.json "screen" bölümündedir.
"""
import asyncio
import glob
import logging
import os
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("screen")

FADE_MS = 400               # parlaklık geçiş süresi
TICK_S = 1.0                # boşta süresi kontrol aralığı
RESCAN_S = 10               # dokunmatik cihaz bulunamazsa tekrar arama aralığı


def backlight():
    paths = glob.glob("/sys/class/backlight/*")
    return paths[0] if paths else None


def _read_int(path):
    with open(path) as f:
        return int(f.read().strip())


def find_touch():
    for event_dir in sorted(Path("/sys/class/input").glob("event*")):
        try:
            name = (event_dir / "device" / "name").read_text().strip().lower()
        except OSError:
            continue
        if "touch" in name:
            return f"/dev/input/{event_dir.name}"
    return None


class Screen:
    def __init__(self, radio, standby):
        self.radio = radio
        self.standby = standby
        self.bt = None              # main.py bağlar
        self.webapps = None         # main.py bağlar
        self.videos = None          # main.py bağlar: ekranda video oynarken kısma
        self.levels = None          # main.py bağlar: VU metre / spektrum açıkken kısma
        self.last_activity = time.monotonic()
        self.dimmed = False
        self.preview_until = 0.0    # ayar sayfasında kaydırıcı sürüklenirken otomatik ayar beklesin
        self.awake_until = 0.0      # ekran koruyucu açık: ekran kısılmasın (ekran birkaç sn'de bir yeniler)
        self._fade_task = None

    @property
    def cfg(self):
        return settings_store.get("screen")

    # ---------------------------------------------------------------- parlaklık
    def _raw(self, pct):
        bl = backlight()
        if not bl:
            return None
        maximum = _read_int(f"{bl}/max_brightness")
        return max(1, round(maximum * pct / 100)) if pct > 0 else 0

    def _write_raw(self, raw):
        bl = backlight()
        if not bl:
            return
        try:
            with open(f"{bl}/brightness", "w") as f:
                f.write(str(raw))
        except OSError as e:
            log.warning("parlaklık ayarlanamadı: %s", e)

    def current_raw(self):
        bl = backlight()
        try:
            return _read_int(f"{bl}/brightness") if bl else None
        except OSError:
            return None

    def set_pct(self, pct, fade=True):
        """Parlaklığı yüzde olarak ayarla (isteğe bağlı yumuşak geçişle)."""
        try:
            target = self._raw(pct)
        except OSError:
            return
        if target is None:
            return
        if self._fade_task and not self._fade_task.done():
            self._fade_task.cancel()
        start = self.current_raw()
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:                # olay döngüsü dışından (iş parçacığı) çağrıldı: geçişsiz ayarla
            loop = None
        if not fade or loop is None or start is None or start == target:
            self._write_raw(target)
            return
        self._fade_task = loop.create_task(self._fade(start, target))

    async def _fade(self, start, target):
        steps = abs(target - start)
        delay = FADE_MS / 1000 / steps
        step = 1 if target > start else -1
        for raw in range(start + step, target + step, step):
            self._write_raw(raw)
            await asyncio.sleep(delay)

    # ---------------------------------------------------------------- etkinlik
    def activity(self):
        self.last_activity = time.monotonic()
        if self.dimmed and not self.standby.active:
            self.dimmed = False
            self.set_pct(self.cfg["touch_brightness"])

    def _video(self):
        if self.levels and time.monotonic() < self.levels.active_until:
            return True                     # VU metre / spektrum ekranı açık: parlak kalsın
        if time.monotonic() < self.awake_until:
            return True                     # ekran koruyucu açık
        return bool(self.webapps and self.webapps.current) or bool(self.videos and self.videos.playing)

    def _playing(self):
        if self.radio.desired or self.radio.last_status.get("state") == "play":
            return True
        if self.bt and self.bt.aplay:
            return True
        return self._video()

    async def _idle_loop(self):
        while True:
            await asyncio.sleep(TICK_S)
            cfg = self.cfg
            if self.standby.active or cfg["always_on"] or time.monotonic() < self.preview_until:
                continue
            idle = time.monotonic() - self.last_activity
            video = self._video()
            if not self.dimmed and not video and cfg["dim_after_s"] > 0 and idle >= cfg["dim_after_s"]:
                self.dimmed = True
                self.set_pct(cfg["idle_brightness"])
            if cfg["standby_after_s"] > 0 and idle >= cfg["standby_after_s"] and not self._playing():
                await self.standby.enter(source="idle")

    async def _watch_hub(self):
        """Encoder / buton olayları da ekranı uyandırır."""
        queue = hub.subscribe()
        try:
            while True:
                msg = await queue.get()
                if msg["type"] == "input":
                    self.activity()
                elif msg["type"] == "standby":
                    self.last_activity = time.monotonic()
                    self.dimmed = False
        finally:
            hub.unsubscribe(queue)

    async def _watch_touch(self):
        loop = asyncio.get_running_loop()
        while True:
            path = find_touch()
            if not path:
                await asyncio.sleep(RESCAN_S)
                continue
            try:
                fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
            except OSError as e:
                log.warning("dokunmatik okunamıyor: %s", e)
                await asyncio.sleep(RESCAN_S)
                continue
            lost = asyncio.Event()

            def readable():
                try:
                    os.read(fd, 4096)
                except BlockingIOError:
                    return
                except OSError:
                    lost.set()
                    return
                self.activity()

            loop.add_reader(fd, readable)
            log.info("dokunmatik izleniyor: %s", path)
            try:
                await lost.wait()
            finally:
                loop.remove_reader(fd)
                os.close(fd)
            await asyncio.sleep(RESCAN_S)

    # ---------------------------------------------------------------- ayarlar
    def state(self):
        cfg = self.cfg
        return {**cfg, "dimmed": self.dimmed}

    def keep_awake(self, on):
        self.awake_until = time.monotonic() + 8 if on else 0.0
        if on and self.dimmed and not self.standby.active:
            self.dimmed = False
            self.set_pct(self.cfg["touch_brightness"])

    def preview(self, pct):
        """Ayar sayfasında kaydırıcı sürüklenirken değeri anında göster."""
        self.preview_until = time.monotonic() + 3
        self.set_pct(pct, fade=False)

    def end_preview(self):
        self.preview_until = 0
        self.last_activity = time.monotonic()
        self.dimmed = False
        if not self.standby.active:
            self.set_pct(self.cfg["touch_brightness"], fade=True)

    def apply(self):
        """Ayar değişti: bekleme dışındaysa dokunma parlaklığına dön."""
        self.last_activity = time.monotonic()
        self.dimmed = False
        if not self.standby.active:
            self.set_pct(self.cfg["touch_brightness"])

    async def run(self):
        if not self.standby.active:
            self.set_pct(self.cfg["touch_brightness"])
        await asyncio.gather(self._idle_loop(), self._watch_hub(), self._watch_touch())
