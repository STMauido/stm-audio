"""Alttan çek + bekle -> ana ekran (telefonlardaki "ana ekrana dön" hareketi; ekranda çizgi / işaret yok).

Dokunmatik ekran doğrudan /dev/input'tan okunur (yalnız okunur, olaylar tarayıcıya yine gider): sayfa donsa da,
uygulama penceresi (Spotify, fizy…) açıkken de çalışır.
Hareket: parmak ekranın en alt kenarından (EDGE px) başlar, en az RISE px yukarı çıkar ve orada HOLD_S boyunca
(DRIFT px içinde) bekler. Normal kaydırmada bekleme olmadığı için kendiliğinden tetiklenmez; iki parmakta iptal.
Tetiklenince: açık uygulama penceresi kapanır, arayüz ana ekrana döner (açık paneller kapanır); arayüz yanıt
vermiyorsa beklemeden yeniden yüklenir, o da olmazsa tarayıcı yeniden başlatılır (kiosk_guard.rescue).
"""
import asyncio
import fcntl
import logging
import os
import struct
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("gesture")

EVENT = struct.Struct("llHHi")      # input_event: saniye, mikrosaniye, tür, kod, değer
EV_SYN, EV_KEY, EV_ABS = 0x00, 0x01, 0x03
BTN_TOUCH = 0x14A
ABS_X, ABS_Y, ABS_MT_SLOT, ABS_MT_TRACKING_ID = 0x00, 0x01, 0x2F, 0x39
EVIOCGABS = 0x80184540              # + eksen kodu: struct input_absinfo (value, min, max, fuzz, flat, res)

W, H = 1280, 720                    # arayüzün ekran boyutu (yatay)
EDGE = 24                           # alt kenar şeridi (px)
RISE = 90                           # en az bu kadar yukarı çekilmeli
HOLD_S = 1.0                        # sonra bu kadar beklenmeli
DRIFT = 30                          # beklerken bu kadar oynamak sayılmaz
RESCAN_S = 10


def _find():
    """Dokunmatik ekranın olay aygıtı (adında "touch" geçen ilk aygıt)."""
    for d in sorted(Path("/sys/class/input").glob("event*")):
        try:
            name = (d / "device" / "name").read_text().strip()
        except OSError:
            continue
        if "touch" in name.lower():
            return f"/dev/input/{d.name}", name
    return None


def _absmax(fd, code):
    buf = bytearray(24)
    fcntl.ioctl(fd, EVIOCGABS + code, buf)
    return struct.unpack("6i", buf)[2] or 1


class EdgeGesture:
    def __init__(self, webapps=None, guard=None):
        self.webapps = webapps
        self.guard = guard
        self.flip = False
        self.xmax, self.ymax = 719, 1279
        self.snap = None            # son uygulama ekran görüntüsü (/api/ui/homefx.jpg)
        self._reset()

    def _reset(self):
        self.down = False
        self.start = None           # None: ilk nokta bekleniyor, False: alt kenardan başlamadı, (x, y): aday
        self.anchor = None          # (x, y, t): yukarı çekildikten sonra bekleme noktası
        self.fired = False
        self.slots = set()
        self.slot = 0

    def _map(self, rx, ry):
        """Ham dokunma -> ekran (1280x720). Panel dikey (720x1280) takılı, ekran 90° döndürülmüş; ters montajda 180°."""
        x = (self.ymax - ry) * (W - 1) / self.ymax if MAP_FLIP_X else ry * (W - 1) / self.ymax
        y = (self.xmax - rx) * (H - 1) / self.xmax if MAP_FLIP_Y else rx * (H - 1) / self.xmax
        if self.flip:
            x, y = W - 1 - x, H - 1 - y
        return x, y

    async def run(self):
        while True:
            dev = await asyncio.to_thread(_find)
            if dev:
                try:
                    await self._read(*dev)
                except OSError as e:
                    log.info("dokunmatik ekran okunamadı (%s): %s", dev[1], e)
            await asyncio.sleep(RESCAN_S)

    async def _read(self, path, name):
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        loop = asyncio.get_running_loop()
        ready = asyncio.Event()
        loop.add_reader(fd, ready.set)
        try:
            self.xmax, self.ymax = _absmax(fd, ABS_X), _absmax(fd, ABS_Y)
            log.info("alttan çekme hareketi: %s (%dx%d)", name, self.xmax + 1, self.ymax + 1)
            rx = ry = 0
            buf = b""
            while True:
                try:
                    await asyncio.wait_for(ready.wait(), 0.05)     # parmak dururken olay gelmez: bekleme süresi buradan sayılır
                except asyncio.TimeoutError:
                    pass
                ready.clear()
                try:
                    buf += os.read(fd, 4096)
                except BlockingIOError:
                    pass
                while len(buf) >= EVENT.size:
                    _s, _us, typ, code, val = EVENT.unpack_from(buf)
                    buf = buf[EVENT.size:]
                    if typ == EV_ABS:
                        if code == ABS_X:
                            rx = val
                        elif code == ABS_Y:
                            ry = val
                        elif code == ABS_MT_SLOT:
                            self.slot = val
                        elif code == ABS_MT_TRACKING_ID:
                            (self.slots.discard if val < 0 else self.slots.add)(self.slot)
                    elif typ == EV_KEY and code == BTN_TOUCH:
                        if val:
                            self._reset()
                            self.down = True
                            self.flip = str(settings_store.get("display").get("rotate", "0")) == "180"
                        else:
                            self._reset()
                    elif typ == EV_SYN and self.down:
                        self._move(*self._map(rx, ry))
                self._tick()
        finally:
            loop.remove_reader(fd)
            os.close(fd)

    def _move(self, x, y):
        now = time.monotonic()
        if self.start is None:
            self.start = (x, y) if y >= H - EDGE else False
            return
        if not self.start or self.fired:
            return
        if len(self.slots) > 1:                         # iki parmak: hareket değil
            self.start = False
            return
        if self.anchor is None:
            if self.start[1] - y >= RISE:
                self.anchor = (x, y, now)
        elif abs(x - self.anchor[0]) > DRIFT or abs(y - self.anchor[1]) > DRIFT:
            self.anchor = (x, y, now)                   # hâlâ hareket ediyor: bekleme baştan

    def _tick(self):
        if self.down and self.anchor and not self.fired and time.monotonic() - self.anchor[2] >= HOLD_S:
            self.fired = True
            asyncio.get_running_loop().create_task(self._go_home())

    async def _go_home(self):
        """Uygulama açıksa: ekran görüntüsü kioska (önde gösterir), pencere kapanır, kiosk görüntüyü küçültüp kaybeder.
        Değilse: kiosk açık sayfayı küçültüp kaybeder. Her durumda ana ekran; arayüz yanıtsızsa kurtarılır."""
        log.info("alttan çekme: ana ekrana dönülüyor")
        try:
            if self.webapps and self.webapps.current and not self.webapps.minimized:
                snap = await self.webapps.snapshot()
                if snap:
                    self.snap = snap
                    hub.publish("remote", {"action": "home", "fx": "snap", "src": f"/api/ui/homefx.jpg?t={time.time():.3f}",
                                           "t": time.time()})
                    await asyncio.sleep(0.25)               # kiosk görüntüyü öne koysun, sonra pencere kapansın
                await self.webapps.close()
                hub.publish("remote", {"action": "homefx-go", "t": time.time()} if snap else {"action": "home", "t": time.time()})
            else:
                hub.publish("remote", {"action": "home", "fx": "shrink", "t": time.time()})
            if self.guard:
                await self.guard.rescue()
        except Exception as e:  # noqa: BLE001
            log.warning("alttan çekme: %s", e)


# Ham eksen yönleri (ölçümle belirlendi): ekranın x'i ham Y'den, y'si ham X'ten gelir
MAP_FLIP_X = True                   # sol üst köşe ham (19, 1258), sağ alt ham (704, 17) — 2026-12-13 ölçümü
MAP_FLIP_Y = False
