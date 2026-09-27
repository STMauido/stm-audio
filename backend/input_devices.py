"""Donanım girişleri: döner encoder (ses) ve buton (sessiz).

Encoder ve buton Linux çekirdeğinin kendi sürücüleriyle okunur (config.txt'de
dtoverlay=rotary-encoder ve dtoverlay=gpio-key). Çekirdek, pin her değiştiğinde
donanım kesmesiyle çalışır ve geçersiz (parazit) geçişleri reddeder; burada sadece
hazır olayları /dev/input/eventX'ten okuruz. Yoklama (polling) yoktur, adım kaçmaz.

Encoder "çeyrek adım" modunda kurulur: her geçiş +1/-1 olay üretir ve bir tık
(detent) kaç geçiş sürüyor burada ayarlanır (counts_per_detent). Böylece encoder
modeline göre ayar için yeniden başlatma gerekmez.

Olaylar ekrana da gönderilir ("input" türü): ileride encoder menüde gezinmek,
butonun uzun basışı "Tamam" için kullanılabilir.
"""
import asyncio
import logging
import os
import struct
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("input")

EVENT = struct.Struct("llHHi")      # input_event: saniye, mikrosaniye, tür, kod, değer
EV_KEY, EV_REL = 0x01, 0x02
REL_X, REL_DIAL = 0x00, 0x07       # encoder "kadran" eksenine bağlanır (fare hareketi sanılmasın)

RESCAN_S = 5                        # cihaz yoksa (sürücü yüklenmemiş) bu aralıkla tekrar ara
PARTIAL_RESET_S = 0.6               # bu kadar hareketsizlikten sonra yarım kalan tık sıfırlanır


def _device_name(event_dir):
    try:
        return (event_dir / "device" / "name").read_text().strip()
    except OSError:
        return ""


def find_devices():
    """{"encoder": "/dev/input/eventN", "button": "/dev/input/eventM"} (bulunanlar)."""
    found = {}
    for event_dir in sorted(Path("/sys/class/input").glob("event*")):
        name = _device_name(event_dir)
        if name.startswith("rotary"):
            found.setdefault("encoder", f"/dev/input/{event_dir.name}")
        elif name.startswith("button") or "gpio-keys" in name or "gpio_keys" in name:
            found.setdefault("button", f"/dev/input/{event_dir.name}")
    return found


class InputController:
    def __init__(self, radio, standby):
        self.radio = radio
        self.standby = standby
        self.hold_task = None       # 3 sn basılı tutma zamanlayıcısı
        self.hold_fired = False     # bu basış beklemeye geçirdi mi
        self.webapps = None         # main.py bağlar: orta basış açık uygulamadan ana arayüze döner
        self.partial = 0            # tamamlanmamış tık içindeki geçiş sayısı
        self.last_move = 0.0
        self.last_detent = 0.0
        self.press_started = None
        self.attached = {}          # tür -> cihaz yolu

    @property
    def cfg(self):
        return settings_store.get("input")

    # ---- encoder ----
    async def on_rotate(self, value):
        if self.standby.active:
            return                  # beklemede encoder bir şey yapmaz
        now = time.monotonic()
        if now - self.last_move > PARTIAL_RESET_S:
            self.partial = 0        # uzun aradan sonra yarım tıkları unut (kayma olmasın)
        self.last_move = now
        cfg = self.cfg
        if cfg["reverse"]:
            value = -value
        self.partial += value
        per = max(1, int(cfg["counts_per_detent"]))
        detents = int(self.partial / per)           # sıfıra doğru yuvarlar
        if not detents:
            return
        self.partial -= detents * per

        # ivmelenme: tıklar arası süre kısaldıkça adım büyür
        gap = now - self.last_detent
        self.last_detent = now
        mult = 1
        if cfg["acceleration"]:
            mult = 3 if gap < 0.035 else 2 if gap < 0.08 else 1

        hub.publish("input", {"event": "rotate", "detents": detents})
        await self.radio.change_volume(detents * int(cfg["volume_step"]) * mult, source="encoder")

    # ---- buton ----
    # kısa (< long_press_ms): sessiz aç/kapa | beklemedeyken: uyan
    # orta: "long" olayı (ileride Tamam) | 3 sn basılı tut: beklemeye geç (bırakmayı beklemez)
    async def _hold_timer(self):
        await asyncio.sleep(self.cfg["standby_hold_ms"] / 1000)
        if self.press_started is not None and not self.standby.active:
            self.hold_fired = True
            await self.standby.enter(source="button")

    async def on_button(self, pressed):
        now = time.monotonic()
        if pressed:
            self.press_started = now
            self.hold_fired = False
            if self.hold_task:
                self.hold_task.cancel()
            self.hold_task = asyncio.create_task(self._hold_timer())
            return
        if self.press_started is None:
            return
        held_ms = (now - self.press_started) * 1000
        self.press_started = None
        if self.hold_task:
            self.hold_task.cancel()
            self.hold_task = None
        if self.hold_fired:
            return                              # bu basış zaten beklemeye geçirdi
        if self.standby.active:
            await self.standby.exit(source="button")
        elif held_ms >= self.cfg["long_press_ms"]:
            if self.webapps and self.webapps.current:
                await self.webapps.close()                              # YouTube vb. -> ana arayüz
            else:
                hub.publish("input", {"event": "button", "kind": "long"})   # ileride: Tamam / menü
        else:
            hub.publish("input", {"event": "button", "kind": "short"})
            await self.radio.toggle_mute(source="button")

    # ---- cihaz okuma ----
    async def _read_device(self, kind, path):
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue = asyncio.Queue()

        def readable():
            try:
                data = os.read(fd, EVENT.size * 64)
            except BlockingIOError:
                return
            except OSError:
                queue.put_nowait(None)      # cihaz kayboldu
                return
            for i in range(0, len(data) - EVENT.size + 1, EVENT.size):
                queue.put_nowait(EVENT.unpack_from(data, i)[2:])

        loop.add_reader(fd, readable)
        log.info("%s bağlandı: %s", kind, path)
        try:
            while True:
                ev = await queue.get()
                if ev is None:
                    return
                ev_type, code, value = ev
                try:
                    if ev_type == EV_REL and code in (REL_DIAL, REL_X):
                        await self.on_rotate(value)
                    elif ev_type == EV_KEY and value in (0, 1):      # 2 = otomatik tekrar, yok say
                        await self.on_button(value == 1)
                except Exception as e:  # noqa: BLE001 - tek olay hatası okumayı durdurmasın
                    log.warning("%s olayı işlenemedi: %s", kind, e)
        finally:
            loop.remove_reader(fd)
            os.close(fd)
            log.warning("%s bağlantısı koptu: %s", kind, path)

    async def run(self):
        """Encoder ve butonu bulur, okur; kaybolursa ya da henüz yoksa tekrar arar."""
        tasks = {}
        warned = False
        while True:
            devices = find_devices()
            for kind, path in devices.items():
                task = tasks.get(kind)
                if task is None or task.done():
                    tasks[kind] = asyncio.create_task(self._read_device(kind, path))
                    self.attached[kind] = path
            missing = {"encoder", "button"} - set(devices)
            if missing and not warned:
                log.info("bulunamadı (sürücü yüklü değil ya da bağlı değil): %s", ", ".join(sorted(missing)))
                warned = True
            await asyncio.sleep(RESCAN_S)
