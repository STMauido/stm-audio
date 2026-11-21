"""HDMI-CEC: TV kumandasıyla kontrol (Samsung Anynet+, LG SimpLink, Sony Bravia Sync ...).

Cihazın HDMI çıkışı bir TV'ye bağlıysa:
  - CEC hattında "STM.audio" adlı oynatıcı cihaz olarak tanıtılır (cec-ctl --playback),
  - TV'nin sorularına (ad, güç durumu, menü durumu ...) cec-follower cevap verir; Samsung cihazı ancak böyle
    kaynak olarak kabul edip kumanda tuşlarını yollar,
  - TV kumandasının tuşları çekirdeğin "rc-cec" giriş aygıtından okunur ve IR kumandanın işlerine bağlanır
    (remote.act: yön tuşları / Tamam / Geri ekranda gezinir, oynat / ileri / geri çalan kaynağa gider).

Hangi tuşların geleceğine TV karar verir: Samsung genelde yalnız yön tuşları, Tamam ve Geri/Çıkış'ı yollar.
Root gerekmez (kullanıcı "input" grubunda; cec-ctl / cec-follower izleme kipi dışında yetki istemez).
HDMI takılıp çıkarıldıkça RESCAN_S'de bir yeniden bakılır.
"""
import asyncio
import logging
import os
import struct
from pathlib import Path

log = logging.getLogger("cec")

OSD_NAME = "STM.audio"
RESCAN_S = 10
EVENT = struct.Struct("llHHi")          # struct input_event (64 bit): sn, µs, tür, kod, değer
EV_KEY = 1

# Linux tuş kodu (çekirdeğin rc-cec tuş haritası) -> remote.act işi
KEYMAP = {
    103: "up", 108: "down", 105: "left", 106: "right", 352: "ok",
    174: "back", 158: "back",                              # Çıkış / Geri
    139: "home", 618: "home", 141: "home",                 # menü tuşları: ana sayfa
    164: "playpause", 207: "playpause", 119: "playpause", 128: "playpause",
    163: "next", 208: "next", 165: "prev", 168: "prev",
    402: "chup", 403: "chdown",
    115: "volup", 114: "voldown", 113: "mute",
    **{2 + i: f"num{(i + 1) % 10}" for i in range(10)},  # KEY_1..KEY_9, KEY_0
}
REPEATABLE = {"up", "down", "left", "right", "volup", "voldown"}


def _adapters():
    """[(cec aygıtı, rc giriş aygıtı, HDMI bağlı mı)] — vc4-hdmi-N <-> cardX-HDMI-A-(N+1)."""
    out = []
    for rc in sorted(Path("/sys/class/rc").glob("rc*")):
        try:
            ue = dict(l.split("=", 1) for l in (rc / "uevent").read_text().split() if "=" in l)
        except OSError:
            continue
        if ue.get("DRV_NAME") != "cec" or not ue.get("DEV_NAME", "").startswith("vc4-hdmi-"):
            continue
        n = int(ue["DEV_NAME"].rsplit("-", 1)[1])
        ev = next((p.name for i in rc.glob("input*") for p in i.glob("event*")), None)
        con = False
        for s in Path("/sys/class/drm").glob(f"card*-HDMI-A-{n + 1}/status"):
            try:
                con = s.read_text().strip() == "connected"
            except OSError:
                pass
        if ev:
            out.append((f"/dev/cec{n}", f"/dev/input/{ev}", con))
    return out


class Cec:
    def __init__(self, remote):
        self.remote = remote
        self._live = {}                 # cec aygıtı -> {"follower": süreç, "fd": dosya}

    def state(self):
        return {"connected": [d for d in self._live]}

    async def _start(self, dev, evdev):
        proc = await asyncio.create_subprocess_exec(
            "cec-ctl", "-d", dev, "--playback", "--osd-name", OSD_NAME,
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        await proc.wait()
        follower = await asyncio.create_subprocess_exec(
            "cec-follower", "-d", dev, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        try:
            fd = os.open(evdev, os.O_RDONLY | os.O_NONBLOCK)
        except OSError as e:
            log.warning("CEC tuş aygıtı açılamadı (%s): %s", evdev, e)
            follower.terminate()
            return
        asyncio.get_running_loop().add_reader(fd, self._read, fd)
        self._live[dev] = {"follower": follower, "fd": fd}
        # TV'ye kendini duyur (kaynak listesinde görünsün); girişi değiştirmez
        await asyncio.create_subprocess_exec("cec-ctl", "-d", dev, "--to", "15", "--report-physical-addr",
                                             stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        log.info("HDMI-CEC açık (%s): TV kumandası dinleniyor", dev)

    def _stop(self, dev):
        x = self._live.pop(dev, None)
        if not x:
            return
        try:
            asyncio.get_running_loop().remove_reader(x["fd"])
            os.close(x["fd"])
        except OSError:
            pass
        if x["follower"].returncode is None:
            x["follower"].terminate()
        log.info("HDMI-CEC kapandı (%s)", dev)

    def _read(self, fd):
        try:
            data = os.read(fd, EVENT.size * 32)
        except BlockingIOError:
            return
        except OSError:
            return
        for i in range(0, len(data) - EVENT.size + 1, EVENT.size):
            _s, _us, typ, code, val = EVENT.unpack_from(data, i)
            if typ != EV_KEY or val == 0:
                continue
            func = KEYMAP.get(code)
            if not func or (val == 2 and func not in REPEATABLE):
                continue
            asyncio.get_running_loop().create_task(self._act(func, val == 2))

    async def _act(self, func, repeat):
        try:
            await self.remote.act(func, repeat=repeat)
        except Exception as e:  # noqa: BLE001
            log.debug("CEC tuşu işlenemedi (%s): %s", func, e)

    async def run(self):
        try:
            while True:
                for dev, evdev, con in _adapters():
                    live = self._live.get(dev)
                    if con and (not live or live["follower"].returncode is not None):
                        if live:
                            self._stop(dev)
                        await self._start(dev, evdev)
                    elif not con and live:
                        self._stop(dev)
                await asyncio.sleep(RESCAN_S)
        except FileNotFoundError:
            log.info("cec-ctl / cec-follower yok: HDMI-CEC kapalı")
        finally:
            for dev in list(self._live):
                self._stop(dev)
