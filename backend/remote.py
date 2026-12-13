"""IR kumanda: alıcı GPIO 5'te (config.txt: dtoverlay=gpio-ir,gpio_pin=5,rc-map-name=rc-empty).

Tuşlar çekirdeğin LIRC arayüzünden "scancode" kipinde okunur: her basış için protokol (RC-5, NEC ...)
ve tuş kodu gelir; yoklama yok. Hangi kodun hangi işe yaradığı Ayarlar > Kumanda'da öğretilir
(data/remote.json). Öğrenilen tuşlar:
  - ses +/−, sessiz, oynat/duraklat, önceki/sonraki, kanal +/−  -> çalan kaynağa (radyo / müzik / telefon)
  - güç -> bekleme modu aç/kapa
  - yön tuşları, Tamam, Liste, geri, ana sayfa -> YouTube açıksa ona; değilse ekranda gezinme ("remote" olayı:
    yön tuşları odağı taşır, Tamam seçer, Liste sayfanın listesini açar/kapatır)
  - Web Radyo / MP3 / Bluetooth / FM -> o sayfa; YouTube -> uygulama; rakamlar -> radyo istasyonu no.
"""
import asyncio
import fcntl
import glob
import json
import logging
import os
import struct
import time
from pathlib import Path

import hub

log = logging.getLogger("remote")

DATA = Path(__file__).resolve().parent.parent / "data"
STATE_FILE = DATA / "remote.json"
RESCAN_S = 10
LIRC_SET_REC_MODE = 0x40046912        # _IOW('i', 0x12, __u32)
LIRC_MODE_SCANCODE = 0x00000008
SCANCODE = struct.Struct("=QHHIQ")    # timestamp, flags, rc_proto, keycode, scancode (24 bayt)
FLAG_REPEAT = 0x02
DIGIT_WAIT_S = 1.8                    # rakamlar arası bekleme: "1", "2" -> 12. istasyon
REPEATABLE = {"volup", "voldown", "up", "down", "left", "right"}   # basılı tutunca tekrarlar
NAV_KEYS = {"up", "down", "left", "right"}
NAV_REPEAT_DELAY = 0.5                # yön tuşu basılı tutulunca: ilk tekrardan önce bekleme (sn)
NAV_REPEAT_EVERY = 0.22               # sonra en sık bu aralıkla bir adım (kumanda ~0.11 sn'de bir gönderir)

PROTOCOLS = {2: "RC-5", 3: "RC-5X", 4: "RC-5 (SZ)", 5: "JVC", 6: "Sony SIRC", 7: "Sony SIRC", 8: "Sony SIRC",
             9: "NEC", 10: "NEC", 11: "NEC", 12: "Sanyo", 15: "RC-6", 16: "RC-6", 17: "RC-6", 18: "RC-6",
             19: "RC-6 (MCE)", 20: "Sharp", 21: "XMP"}

# Ayarlar > Kumanda'daki tuşlar (tasarımdaki sıra)
FUNCTIONS = ["power", "playpause", "next", "prev", "up", "down", "left", "right", "ok", "list", "favorites", "search", "spectrum",
             "home", "back",
             "chup", "chdown", "volup", "voldown", "mute", "sleep", "webradio", "fmradio", "mp3", "bluetooth",
             "youtube", "ytmusic", "spotify", "soundcloud"] + [f"num{n}" for n in range(10)]
PAGES = {"webradio": "webradio", "fmradio": "fmradio", "mp3": "music", "bluetooth": "btmedia"}
WEBAPP_KEYS = {"up": "up", "down": "down", "left": "left", "right": "right", "ok": "enter", "back": "back"}


def _read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def find_lirc():
    """gpio-ir alıcısının /dev/lircN aygıtı (HDMI-CEC 'rc' aygıtlarını atla)."""
    for rc in sorted(glob.glob("/sys/class/rc/rc*")):
        try:
            driver = os.path.basename(os.path.realpath(os.path.join(rc, "device", "driver")))
        except OSError:
            driver = ""
        lircs = glob.glob(os.path.join(rc, "lirc*"))
        if lircs and "cec" not in driver:
            return "/dev/" + os.path.basename(lircs[0]), os.path.basename(rc)
    return None, None


class Remote:
    def __init__(self, radio, standby):
        self.radio = radio
        self.standby = standby
        self.music = self.bt = self.webapps = None      # main.py bağlar
        self.sleep_timer = None                         # main.py bağlar: uyku tuşu
        self.typing = False                             # ana arayüzde ekran klavyesi açık: rakamlar yazar (T9)
        state = _read_json(STATE_FILE, {})
        self.keymap = state.get("keymap", {})           # işlev -> {"code": "0x..", "proto": "RC-5"}
        self.protocol = state.get("protocol")
        self.device = None
        self.rc = None
        self._learn = None                              # öğrenme bekleyen Future
        self._digits = ""
        self._digit_task = None
        self._last = (None, 0.0)                        # son kod ve zamanı (tekrar süzgeci)
        self._nav_press = self._nav_step = 0.0          # yön tuşu tekrar hızı

    # ---------------------------------------------------------------- durum / öğrenme
    def _save(self):
        tmp = STATE_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps({"keymap": self.keymap, "protocol": self.protocol}, ensure_ascii=False, indent=1))
        os.replace(tmp, STATE_FILE)

    def state(self):
        return {"available": self.device is not None, "device": self.device, "protocol": self.protocol,
                "keymap": self.keymap, "functions": FUNCTIONS, "learning": self._learn is not None}

    async def learn(self, func, timeout=12):
        """Bir sonraki tuş basışını bu işleve ata. Zaman aşımında None."""
        if func not in FUNCTIONS:
            raise ValueError("Bilinmeyen tuş")
        if self._learn and not self._learn.done():
            self._learn.cancel()
        self._learn = asyncio.get_running_loop().create_future()
        try:
            code, proto = await asyncio.wait_for(self._learn, timeout)
        except (asyncio.TimeoutError, asyncio.CancelledError):
            return {"learned": False, **self.state()}
        finally:
            self._learn = None
        for k in [k for k, v in self.keymap.items() if v["code"] == code and k != func]:
            del self.keymap[k]                          # aynı tuş başka işe atanmışsa oradan kaldır
        self.keymap[func] = {"code": code, "proto": proto}
        self.protocol = proto
        self._save()
        hub.publish("remote_state", self.state())
        return {"learned": True, "func": func, "code": code, **self.state()}

    def cancel_learn(self):
        if self._learn and not self._learn.done():
            self._learn.cancel()
        return self.state()

    def reset(self):
        self.keymap, self.protocol = {}, None
        self._save()
        hub.publish("remote_state", self.state())
        return self.state()

    # ---------------------------------------------------------------- okuma
    async def run(self):
        loop = asyncio.get_running_loop()
        while True:
            dev, rc = find_lirc()
            if not dev:
                self.device = None
                await asyncio.sleep(RESCAN_S)
                continue
            try:
                fd = os.open(dev, os.O_RDONLY | os.O_NONBLOCK)
                fcntl.ioctl(fd, LIRC_SET_REC_MODE, struct.pack("I", LIRC_MODE_SCANCODE))
            except OSError as e:
                log.warning("IR alıcı açılamadı (%s): %s", dev, e)
                await asyncio.sleep(RESCAN_S)
                continue
            self.device, self.rc = dev, rc
            log.info("IR alıcı hazır: %s (%s)", dev, rc)
            hub.publish("remote_state", self.state())
            queue = asyncio.Queue()

            def readable():
                try:
                    data = os.read(fd, SCANCODE.size * 16)
                except BlockingIOError:
                    return
                except OSError:
                    queue.put_nowait(None)
                    return
                for i in range(0, len(data) - SCANCODE.size + 1, SCANCODE.size):
                    queue.put_nowait(SCANCODE.unpack_from(data, i))

            loop.add_reader(fd, readable)
            try:
                while True:
                    ev = await queue.get()
                    if ev is None:
                        break
                    _ts, flags, proto, _keycode, scancode = ev
                    try:
                        await self._on_code(f"0x{scancode:X}", PROTOCOLS.get(proto, f"#{proto}"), bool(flags & FLAG_REPEAT))
                    except Exception as e:  # noqa: BLE001 - tek tuş hatası okumayı durdurmasın
                        log.warning("kumanda tuşu işlenemedi: %s", e)
            finally:
                loop.remove_reader(fd)
                os.close(fd)
                self.device = None
                log.warning("IR alıcı bağlantısı koptu")
            await asyncio.sleep(RESCAN_S)

    async def _on_code(self, code, proto, repeat):
        # öğrenme: ilk (tekrar olmayan) basış
        if self._learn and not self._learn.done():
            if not repeat:
                self._learn.set_result((code, proto))
            return
        func = next((k for k, v in self.keymap.items() if v["code"] == code), None)
        now = time.monotonic()
        if repeat and func not in REPEATABLE:
            return
        # bazı kumandalar tekrarı işaretlemez: aynı kod çok kısa arayla gelirse (ses dışı) yok say
        if not repeat and func not in REPEATABLE and self._last[0] == code and now - self._last[1] < 0.25:
            return
        if func in NAV_KEYS:
            # listede tek basış = tek adım; basılı tutunca kısa beklemeden sonra yavaşça ilerle
            if not repeat:
                self._nav_press = now
                self._nav_step = now
            elif now - self._nav_press < NAV_REPEAT_DELAY or now - self._nav_step < NAV_REPEAT_EVERY:
                return
            else:
                self._nav_step = now
        self._last = (code, now)
        if not func:
            # öğretilmemiş kod (TV, amfi gibi başka bir kumanda): ekran uyanmaz, ekran koruyucu kapanmaz;
            # yalnız Kumanda ayarları sayfası "tanımsız tuş" olarak gösterir
            hub.publish("remote_unknown", {"code": code, "proto": proto})
            return
        hub.publish("input", {"event": "remote", "key": func, "code": code})     # ekran uyansın, gösterge açılsın
        await self.act(func, repeat)

    # ---------------------------------------------------------------- işlevler
    def _source(self):
        """Çalan kaynak: telefon (Bluetooth) > müzik > radyo."""
        if self.bt and self.bt.aplay:
            return "bt"
        song = self.radio.last_song or {}
        if song.get("file") and "://" not in song["file"]:
            return "music"
        return "radio"

    async def act(self, func, repeat=False):
        if self.standby.active:
            if func == "power":
                await self.standby.exit(source="remote")
            return                                      # beklemede diğer tuşlar bir şey yapmaz
        # küçültülmüş uygulama: tuşlar kioska (menü) gider, yalnız medya tuşları arkadaki uygulamaya
        app_bg = bool(self.webapps and self.webapps.current and self.webapps.minimized)
        webapp = self.webapps and self.webapps.current and not app_bg
        if func == "power":
            await self.standby.enter(source="remote")
        elif func in ("volup", "voldown"):
            await self.radio.change_volume(2 if func == "volup" else -2, source="remote")
        elif func == "mute":
            await self.radio.toggle_mute(source="remote")
        elif func == "sleep" and self.sleep_timer:
            # her basış bir sonraki süre: kapalı -> 15 -> 30 -> 60 -> 90 -> kapalı
            st = self.sleep_timer.cycle()
            hub.publish("remote", {"action": "toast", "icon": "moon", "t": time.time(),
                                   "text": f"Uyku: {st['minutes']} dk" if st["minutes"] else "Uyku zamanlayıcısı kapalı"})
        elif func == "spectrum":
            # spektrum + tema seçici (ekran: app/viz.js); uygulama açıkken spektrum açılmaz
            if not webapp:
                hub.publish("remote", {"action": "spectrum", "t": time.time()})
        elif (webapp or app_bg) and func in ("playpause", "next", "prev", "chup", "chdown"):
            await self.webapps.media({"playpause": "toggle", "next": "next", "chup": "next"}.get(func, "prev"))
        elif webapp and func == "search":
            await self.webapps.search()
        elif webapp and func.startswith("num") and self.webapps.typing:
            await self.webapps.t9(func[3:])                  # uygulamada klavye açık: rakamlarla yazma
        elif webapp and func.startswith("num"):
            return                                          # uygulama açıkken istasyon seçimi (radyo) yapılmaz
        elif webapp and func in ("up", "down", "left", "right", "ok") and \
                (self.webapps.typing or not self.webapps.is_remote_app()):
            # klavye açıkken tuşlarda, Spotify / YouTube Music'te sayfada odak çerçevesiyle gezinme
            await self.webapps.nav(func)
        elif webapp and func == "back" and self.webapps.typing:
            await self.webapps.nav("back")                  # klavye açıkken Geri = son harfi sil
        elif webapp and func in WEBAPP_KEYS:
            await self.webapps.key(WEBAPP_KEYS[func])
        elif webapp and func == "home":
            await self.webapps.close()
        elif func == "playpause":
            await self._media("toggle")
        elif func in ("next", "chup"):
            await self._media("next")
        elif func in ("prev", "chdown"):
            await self._media("prev")
        elif func == "search":
            hub.publish("remote", {"action": "search", "t": time.time()})
        elif func.startswith("num") and self.typing:
            hub.publish("remote", {"action": "t9", "digit": func[3:], "t": time.time()})
        elif func in ("up", "down", "left", "right", "ok", "list", "favorites"):
            # ekranda gezinme: yön tuşları odağı taşır, Tamam seçer, Liste sayfanın listesini açar
            hub.publish("remote", {"action": "nav", "key": func, "t": time.time()})
        elif func in ("home", "back"):
            hub.publish("remote", {"action": func, "t": time.time()})
        elif func in PAGES:
            hub.publish("remote", {"action": "view", "view": PAGES[func], "t": time.time()})
        elif func in ("youtube", "ytmusic", "spotify", "soundcloud") and self.webapps:
            await self.webapps.open(func)
        elif func.startswith("num"):
            self._digit(func[3:])

    async def _media(self, cmd):
        src = self._source()
        if src == "bt":
            now = (self.bt.state().get("now") or {})
            name = {"toggle": "pause" if now.get("status") == "playing" else "play", "next": "next", "prev": "previous"}[cmd]
            await self.bt.player(name)
        elif src == "music" and self.music:
            await (self.music.toggle() if cmd == "toggle" else self.music.step(1 if cmd == "next" else -1))
        else:
            if cmd == "toggle":
                await (self.radio.stop() if self.radio.desired else self.radio.play())
            else:
                await self.radio.step(1 if cmd == "next" else -1)

    def _digit(self, d):
        """Rakamlar: kısa aralıkla basılanlar birleşir (1, 2 -> 12); beklemeden sonra o sıradaki istasyon çalar."""
        self._digits = (self._digits + d)[-3:]
        hub.publish("remote", {"action": "digits", "value": self._digits, "t": time.time()})
        if self._digit_task:
            self._digit_task.cancel()
        self._digit_task = asyncio.get_running_loop().create_task(self._digit_play())

    async def _digit_play(self):
        await asyncio.sleep(DIGIT_WAIT_S)
        num, self._digits = int(self._digits or 0), ""
        from radio import load_stations
        stations = load_stations()
        if 1 <= num <= len(stations):
            await self.radio.play(stations[num - 1]["id"])
            hub.publish("remote", {"action": "view", "view": "webradio"})
        else:
            hub.publish("remote", {"action": "toast", "text": f"{num}. istasyon yok"})
