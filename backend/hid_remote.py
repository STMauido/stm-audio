"""Bluetooth / USB kumandalar ve klavyeler (Fire TV, Xiaomi Mi Box, G20S PRO, "air mouse" kumandalar, sıradan klavye).

Bu kumandalar IR değil: sisteme klavye gibi bağlanır, her tuş standart bir Linux tuş kodu gönderir (yukarı, Tamam, oynat,
ses + ...). Kodlar kumandadan kumandaya değişmediği için öğretme gerekmez: tuşlar IR kumandanın işlerine doğrudan bağlanır
(remote.act). USB alıcılı olanlar takılınca, Bluetooth olanlar Bluetooth sayfasından eşleşince kendiliğinden bulunur.

Aygıt "tutulur" (EVIOCGRAB): tuşlar ekrandaki tarayıcıya ayrıca gitmez, yoksa ok / Enter iki kez işlenirdi.
Cihazın kendi girişleri (döner düğme, sessiz tuşu, güç tuşu, IR alıcı, dokunmatik ekran, HDMI-CEC) atlanır.
"""
import asyncio
import fcntl
import logging
import os
import struct
from pathlib import Path

import hub

log = logging.getLogger("hid")

RESCAN_S = 5
EVENT = struct.Struct("llHHi")               # struct input_event (64 bit)
EV_KEY = 1
EVIOCGRAB = 0x40044590
SKIP_NAMES = ("vc4-hdmi", "HDMI Jack", "button@", "pwr_button", "rotary@", "gpio_ir_recv", "Touch", "touch")

# Linux tuş kodu -> remote.act işi (kumandalarda görülen bütün karşılıklar)
KEYMAP = {
    103: "up", 108: "down", 105: "left", 106: "right",
    28: "ok", 96: "ok", 352: "ok", 353: "ok",                 # Enter, tuş takımı Enter, OK, Select
    1: "back", 158: "back", 14: "back",                       # Esc, Geri, Backspace
    172: "home", 102: "home", 139: "home", 618: "home",       # Ana sayfa, Home, Menü, Kök menü
    164: "playpause", 207: "playpause", 119: "playpause", 200: "playpause", 201: "playpause", 128: "playpause",
    163: "next", 208: "next", 165: "prev", 168: "prev",
    402: "chup", 403: "chdown", 104: "chup", 109: "chdown",   # kanal +/-, Sayfa yukarı / aşağı
    115: "volup", 114: "voldown", 113: "mute",
    116: "power", 217: "search", 364: "favorites", 365: "list", 142: "sleep",
    **{2 + i: f"num{(i + 1) % 10}" for i in range(10)},       # 1..9, 0
    **{k: f"num{d}" for k, d in ((79, 1), (80, 2), (81, 3), (75, 4), (76, 5), (77, 6), (71, 7), (72, 8), (73, 9), (82, 0))},  # tuş takımı
}
REPEATABLE = {"up", "down", "left", "right", "volup", "voldown"}
WANT = (103, 28, 352, 164, 115)              # bu tuşlardan biri varsa kumanda / klavye sayılır


def _keys(event_dir):
    """Aygıtın tanıdığı tuşlar (sysfs bit haritası: en yüksek sözcük önce)."""
    try:
        words = (event_dir / "device" / "capabilities" / "key").read_text().split()
    except OSError:
        return set()
    bits, out = 0, set()
    for w in words:
        bits = (bits << 64) | int(w, 16)
    k = 0
    while bits:
        if bits & 1:
            out.add(k)
        bits >>= 1
        k += 1
    return out


def find():
    """[(event adı, aygıt adı)] — kumanda / klavye gibi davranan, cihazın kendine ait olmayan giriş aygıtları."""
    out = []
    for d in sorted(Path("/sys/class/input").glob("event*")):
        try:
            name = (d / "device" / "name").read_text().strip()
        except OSError:
            continue
        if any(s in name for s in SKIP_NAMES):
            continue
        if any(k in _keys(d) for k in WANT):
            out.append((d.name, name))
    return out


def decode(data):
    """Ham olay baytları -> [(iş, tekrar mı)]."""
    out = []
    for i in range(0, len(data) - EVENT.size + 1, EVENT.size):
        _s, _us, typ, code, val = EVENT.unpack_from(data, i)
        if typ != EV_KEY or val == 0:
            continue
        func = KEYMAP.get(code)
        if func and (val == 1 or func in REPEATABLE):
            out.append((func, val == 2))
    return out


class HidRemote:
    def __init__(self, remote):
        self.remote = remote
        self.devices = {}                    # event adı -> {"name", "fd"}

    def state(self):
        return {"devices": [{"id": k, "name": v["name"]} for k, v in self.devices.items()]}

    def _open(self, ev, name):
        try:
            fd = os.open(f"/dev/input/{ev}", os.O_RDONLY | os.O_NONBLOCK)
        except OSError as e:
            log.warning("kumanda açılamadı (%s, %s): %s", name, ev, e)
            return
        try:
            fcntl.ioctl(fd, EVIOCGRAB, 1)    # tuşlar ekrandaki tarayıcıya ayrıca gitmesin
        except OSError as e:
            log.info("kumanda paylaşımlı okunuyor (%s): %s", name, e)
        asyncio.get_running_loop().add_reader(fd, self._read, ev)
        self.devices[ev] = {"name": name, "fd": fd}
        log.info("Bluetooth / USB kumanda bağlandı: %s", name)
        hub.publish("hid_remote", self.state())

    def _close(self, ev):
        d = self.devices.pop(ev, None)
        if not d:
            return
        try:
            asyncio.get_running_loop().remove_reader(d["fd"])
            os.close(d["fd"])
        except OSError:
            pass
        log.info("Bluetooth / USB kumanda ayrıldı: %s", d["name"])
        hub.publish("hid_remote", self.state())

    def _read(self, ev):
        d = self.devices.get(ev)
        if not d:
            return
        try:
            data = os.read(d["fd"], EVENT.size * 64)
        except BlockingIOError:
            return
        except OSError:                      # aygıt çıkarıldı / bağlantı koptu
            self._close(ev)
            return
        for func, rep in decode(data):
            asyncio.get_running_loop().create_task(self._act(func, rep))

    async def _act(self, func, rep):
        try:
            await self.remote.act(func, repeat=rep)
        except Exception as e:  # noqa: BLE001
            log.debug("kumanda tuşu işlenemedi (%s): %s", func, e)

    async def run(self):
        try:
            while True:
                found = dict(find())
                for ev in list(self.devices):
                    if ev not in found:
                        self._close(ev)
                for ev, name in found.items():
                    if ev not in self.devices:
                        self._open(ev, name)
                await asyncio.sleep(RESCAN_S)
        finally:
            for ev in list(self.devices):
                self._close(ev)
