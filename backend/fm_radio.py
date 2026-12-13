"""FM radyo alıcısı: Si4703 (I2C 0x10, /dev/i2c-1 = GPIO2/3, DAC Pro ile aynı hat).

Donanım (kart planı, 2026-10-18): RST → GPIO 23, SEN → 3,3 V. 2 telli (I2C) kip için RST yükselirken SDIO (SDA)
düşük olmalı: açılışta SDA kısa süre (~10 ms) GPIO çıkışı yapılıp düşük tutulur, sonra I2C işlevine geri verilir.
Ses: Si4703'ün analog çıkışı → TLV320AIC3104 LINE2 → I2S kayıt → çıkış (AUX ile aynı yol; kart gelince bağlanacak).

Si4703'ün I2C protokolü sıradan değil: okuma her zaman 0x0A'dan başlar (0x0A..0x0F, 0x00..0x09 — 32 bayt),
yazma her zaman 0x02'den başlar (0x02..0x07 — 12 bayt). Bu yüzden smbus değil, düz read/write kullanılır.

Tüm I2C işleri tek bir iş parçacığında, kilit altında yapılır; durum değişince hub "fm" olayı yayınlanır.
Kart yoksa present=False döner; sayfa "alıcı bekleniyor" gösterir (geliştirmede ?dev=1 ile demo istasyonlar).
"""
import asyncio
import fcntl
import json
import logging
import os
import subprocess
import threading
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("fm")

I2C_BUS = "/dev/i2c-1"
ADDR = 0x10
I2C_SLAVE = 0x0703
SDA_GPIO = 2
BAND_LO, BAND_HI, STEP = 87.5, 108.0, 0.1          # Avrupa bandı, 100 kHz aralık
DATA = Path(__file__).resolve().parent.parent / "data"
SCAN_FILE = DATA / "fm_stations.json"

# kayıtlar
DEVICEID, CHIPID, POWERCFG, CHANNEL, SYSCONFIG1, SYSCONFIG2, SYSCONFIG3, TEST1 = range(8)
STATUSRSSI, READCHAN, RDSA, RDSB, RDSC, RDSD = 0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F
# POWERCFG bitleri
DSMUTE, DMUTE, MONO, RDSM, SKMODE, SEEKUP, SEEK, DISABLE, ENABLE = (1 << 15, 1 << 14, 1 << 13, 1 << 11, 1 << 10,
                                                                    1 << 9, 1 << 8, 1 << 6, 1)
# STATUSRSSI bitleri
RDSR, STC, SFBL, ST = 1 << 15, 1 << 14, 1 << 13, 1 << 8
SEEKTH, SKSNR, SKCNT = 25, 4, 8                     # AN230 "daha çok istasyon" önerisi

# RDS karakter tablosu (EN 50067 Ek E): 0x20-0x7E ASCII; Türkçe harflerin geçtiği satırlar
RDS_CHARS = {
    0x80: "á", 0x81: "à", 0x82: "é", 0x83: "è", 0x84: "í", 0x85: "ì", 0x86: "ó", 0x87: "ò",
    0x88: "ú", 0x89: "ù", 0x8A: "Ñ", 0x8B: "Ç", 0x8C: "Ş", 0x8D: "ß", 0x8E: "¡", 0x8F: "Ĳ",
    0x90: "â", 0x91: "ä", 0x92: "ê", 0x93: "ë", 0x94: "î", 0x95: "ï", 0x96: "ô", 0x97: "ö",
    0x98: "û", 0x99: "ü", 0x9A: "ñ", 0x9B: "ç", 0x9C: "ş", 0x9D: "ğ", 0x9E: "ı", 0x9F: "ĳ",
}


def _ch(c):
    if 0x20 <= c <= 0x7E:
        return chr(c)
    return RDS_CHARS.get(c, " ")


def chan_of(freq):
    return max(0, min(round((BAND_HI - BAND_LO) / STEP), round((float(freq) - BAND_LO) / STEP)))


def freq_of(chan):
    return round(BAND_LO + chan * STEP, 1)


def _pinctrl(*args):
    subprocess.run(["pinctrl", *map(str, args)], check=True, capture_output=True, timeout=3)


class Rds:
    """RDS çözücü: istasyon adı (PS, grup 0), radyo yazısı (RT, grup 2), program türü (PTY), saat (CT, grup 4A)."""

    def __init__(self):
        self.reset()

    def reset(self):
        self.pi = None
        self.pty = 0
        self.ps_buf = [" "] * 8
        self.ps_seen = 0
        self.ps = ""
        self.rt_buf = [" "] * 64
        self.rt_seen = set()
        self.rt_end = None
        self.rt_ab = None
        self.rt = ""
        self.ct = None
        self.groups = 0

    def feed(self, a, b, c, d, bler):
        """bler: (A, B, C, D) blok hata düzeyleri 0..3 (3 = düzeltilemedi). Değişiklik olduysa True."""
        if bler[1] > 1:
            return False
        before = (self.pi, self.pty, self.ps, self.rt, self.ct)
        self.groups += 1
        if bler[0] < 2:
            self.pi = a
        group, ver = b >> 12, (b >> 11) & 1
        self.pty = (b >> 5) & 31
        if group == 0 and bler[3] < 2:
            i = b & 3
            self.ps_buf[i * 2], self.ps_buf[i * 2 + 1] = _ch(d >> 8), _ch(d & 0xFF)
            self.ps_seen |= 1 << i
            if self.ps_seen == 0xF:
                self.ps = "".join(self.ps_buf).strip()
                self.ps_seen = 0
        elif group == 2:
            ab = (b >> 4) & 1
            if ab != self.rt_ab:                     # A/B bayrağı değişti: yeni metin
                self.rt_ab = ab
                self.rt_buf = [" "] * 64
                self.rt_seen.clear()
                self.rt_end = None
            i = b & 15
            chars = ([(c >> 8, bler[2]), (c & 0xFF, bler[2]), (d >> 8, bler[3]), (d & 0xFF, bler[3])] if ver == 0
                     else [(d >> 8, bler[3]), (d & 0xFF, bler[3])])
            if all(e < 2 for _, e in chars):
                base = i * len(chars)
                for k, (cv, _) in enumerate(chars):
                    if cv == 0x0D:
                        self.rt_end = base + k
                        break
                    if base + k < 64:
                        self.rt_buf[base + k] = _ch(cv)
                self.rt_seen.add(i)
                n = 64 // len(chars)
                end_seg = (self.rt_end // len(chars)) if self.rt_end is not None else n - 1
                if all(s in self.rt_seen for s in range(end_seg + 1)):
                    text = "".join(self.rt_buf[: self.rt_end if self.rt_end is not None else 64])
                    self.rt = " ".join(text.split())
        elif group == 4 and ver == 0 and bler[2] < 2 and bler[3] < 2:
            hour, minute = ((c & 1) << 4) | (d >> 12), (d >> 6) & 0x3F
            off = (d & 0x1F) * 30 * (-1 if d & 0x20 else 1)
            if hour < 24 and minute < 60:
                m = (hour * 60 + minute + off) % 1440
                self.ct = f"{m // 60:02d}:{m % 60:02d}"
        return before != (self.pi, self.pty, self.ps, self.rt, self.ct)

    def public(self):
        return {"pi": f"{self.pi:04X}" if self.pi is not None else None, "pty": self.pty, "ps": self.ps,
                "rt": self.rt, "ct": self.ct, "ok": self.groups > 0}


class Si4703:
    def __init__(self):
        self.fd = None
        self.r = [0] * 16

    def open(self):
        self.fd = os.open(I2C_BUS, os.O_RDWR)
        fcntl.ioctl(self.fd, I2C_SLAVE, ADDR)

    def close(self):
        if self.fd is not None:
            try:
                os.close(self.fd)
            except OSError:
                pass
            self.fd = None

    def read(self):
        data = os.read(self.fd, 32)
        for i in range(16):
            self.r[(0x0A + i) & 0x0F] = (data[2 * i] << 8) | data[2 * i + 1]

    def write(self):
        out = bytearray()
        for reg in range(POWERCFG, TEST1 + 1):
            out += bytes((self.r[reg] >> 8, self.r[reg] & 0xFF))
        os.write(self.fd, bytes(out))

    @staticmethod
    def reset(rst_gpio):
        """RST'yi düşür, SDA'yı düşük tut, RST'yi yükselt (2 telli kip), SDA'yı I2C işlevine geri ver."""
        func = "a3"
        try:
            out = subprocess.run(["pinctrl", "get", str(SDA_GPIO)], capture_output=True, text=True, timeout=3).stdout
            func = out.split(":", 1)[1].split()[0] or "a3"
        except (OSError, IndexError, subprocess.SubprocessError):
            pass
        _pinctrl("set", rst_gpio, "op", "dl")
        time.sleep(0.005)
        try:
            _pinctrl("set", SDA_GPIO, "op", "dl")
            time.sleep(0.002)
            _pinctrl("set", rst_gpio, "op", "dh")
            time.sleep(0.002)
        finally:
            _pinctrl("set", SDA_GPIO, func)
        time.sleep(0.01)

    def power_up(self, mono=False):
        self.read()
        self.r[TEST1] = 0x8100                      # kristal osilatörü aç
        self.write()
        time.sleep(0.5)
        self.read()
        self.r[POWERCFG] = DMUTE | RDSM | ENABLE | (MONO if mono else 0)
        self.r[SYSCONFIG1] |= (1 << 12) | (1 << 11)     # RDS açık, de-emphasis 50 µs (Avrupa)
        self.r[SYSCONFIG2] = (SEEKTH << 8) | (0b01 << 4) | 0x0F    # bant 87.5–108, 100 kHz aralık, ses en yüksek
        self.r[SYSCONFIG3] = (SKSNR << 4) | SKCNT
        self.write()
        time.sleep(0.11)

    def power_down(self):
        self.r[POWERCFG] = DMUTE | DISABLE | ENABLE
        self.write()

    def _wait_stc(self, timeout, cancel=None):
        t_end = time.monotonic() + timeout
        while time.monotonic() < t_end:
            self.read()
            if self.r[STATUSRSSI] & STC:
                return True
            if cancel and cancel():
                return False
            time.sleep(0.02)
        return False

    def _clear_stc(self):
        for _ in range(50):
            self.read()
            if not self.r[STATUSRSSI] & STC:
                return
            time.sleep(0.01)

    def tune(self, chan):
        self.r[CHANNEL] = 0x8000 | chan
        self.write()
        self._wait_stc(1.0)
        self.r[CHANNEL] &= ~0x8000
        self.write()
        self._clear_stc()

    def seek(self, up, wrap=True, cancel=None):
        """Bulduysa True; bant sonuna geldiyse ya da bulamadıysa False."""
        self.r[POWERCFG] = (self.r[POWERCFG] & ~(SKMODE | SEEKUP)) | SEEK | (SEEKUP if up else 0) | (0 if wrap else SKMODE)
        self.write()
        self._wait_stc(10.0, cancel)
        found = not (self.r[STATUSRSSI] & SFBL)
        self.r[POWERCFG] &= ~SEEK
        self.write()
        self._clear_stc()
        return found

    def set_bits(self, reg, mask, on):
        self.r[reg] = (self.r[reg] | mask) if on else (self.r[reg] & ~mask)
        self.write()

    @property
    def chan(self):
        return self.r[READCHAN] & 0x3FF

    @property
    def rssi(self):
        return self.r[STATUSRSSI] & 0xFF

    @property
    def stereo(self):
        return bool(self.r[STATUSRSSI] & ST)

    def bler(self):
        return ((self.r[STATUSRSSI] >> 9) & 3, (self.r[READCHAN] >> 14) & 3,
                (self.r[READCHAN] >> 12) & 3, (self.r[READCHAN] >> 10) & 3)


class FmRadio:
    def __init__(self):
        self.chip = Si4703()
        self.lock = threading.RLock()
        self.present = False
        self.on = False
        self.chan = chan_of(settings_store.get("fm").get("freq", 100.0))
        self.rssi = 0
        self.stereo = False
        self.rds = Rds()
        self.busy = None                 # "seek" | "scan" | None
        self.scan_progress = 0.0
        self.scan_cancel = False
        self.stations = self._load_scan()
        self.error = None
        self._last_pub = 0.0
        self._thread = None

    # ------------------------------------------------------------- durum
    @staticmethod
    def _load_scan():
        try:
            return json.loads(SCAN_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return []

    def _save_scan(self):
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = SCAN_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.stations, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(SCAN_FILE)

    def state(self):
        cfg = settings_store.get("fm")
        return {"present": self.present, "on": self.on, "freq": freq_of(self.chan), "rssi": self.rssi,
                "stereo": self.stereo, "mono": bool(cfg.get("mono")), "rds": self.rds.public(), "busy": self.busy,
                "scan_progress": round(self.scan_progress, 3), "stations": self.stations, "error": self.error,
                "band": [BAND_LO, BAND_HI, STEP], "presets": cfg.get("presets") or []}

    def list_items(self):
        """Kumanda listesi: önce hafızalar, sonra hafızada olmayan taranmış istasyonlar (frekans sırasıyla)."""
        out, seen = [], set()
        for p in settings_store.get("fm").get("presets") or []:
            f = round(float(p.get("freq", 0)), 1)
            if f in seen:
                continue
            seen.add(f)
            out.append({"freq": f, "name": p.get("name") or self._name_of(f), "preset": True})
        for s in self.stations:
            f = round(float(s.get("freq", 0)), 1)
            if f not in seen:
                seen.add(f)
                out.append({"freq": f, "name": s.get("name") or "", "preset": False})
        return out

    def _name_of(self, freq):
        s = next((x for x in self.stations if abs(x.get("freq", 0) - freq) < 0.05), None)
        return (s or {}).get("name") or ""

    def _publish(self, force=True):
        now = time.monotonic()
        if force or now - self._last_pub > 0.5:
            self._last_pub = now
            hub.publish("fm", self.state())

    # ------------------------------------------------------------- donanım
    def detect(self):
        cfg = settings_store.get("fm")
        with self.lock:
            self.chip.close()
            try:
                self.chip.open()
                try:                                     # daha önce kurulduysa sıfırlamadan yanıt verir
                    self.chip.read()
                except OSError:
                    Si4703.reset(int(cfg.get("rst_gpio", 23)))
                    self.chip.read()
                dev = self.chip.r[DEVICEID]
                self.present = (dev & 0x0FFF) == 0x0242          # Si4702/03: 0x1242
                if not self.present:
                    log.info("FM: 0x10 adresinde Si4703 yok (aygıt kimliği %04X)", dev)
                    self.chip.close()
                else:
                    log.info("FM alıcı bulundu: Si4703 (kimlik %04X, yonga %04X)", dev, self.chip.r[CHIPID])
            except (OSError, subprocess.SubprocessError) as e:
                self.present = False
                self.chip.close()
                log.info("FM alıcı yok (%s)", e)
        self._publish()
        return self.present

    def _need(self):
        if not self.present:
            raise RuntimeError("FM alıcı bağlı değil")

    def power(self, on):
        self._need()
        with self.lock:
            if on and not self.on:
                self.chip.power_up(mono=bool(settings_store.get("fm").get("mono")))
                self.on = True
                self._tune_locked(self.chan)
            elif not on and self.on:
                self.chip.power_down()
                self.on = False
        self._publish()

    def _tune_locked(self, chan):
        self.chip.tune(chan)
        self.chan = self.chip.chan
        self.rssi, self.stereo = self.chip.rssi, self.chip.stereo
        self.rds.reset()

    def _remember(self):
        settings_store.put("fm", {"freq": freq_of(self.chan)})

    def tune(self, freq):
        self._need()
        if not self.on:
            self.power(True)
        with self.lock:
            self._tune_locked(chan_of(freq))
        self._remember()
        self._publish()

    def step(self, delta):
        n = round((BAND_HI - BAND_LO) / STEP) + 1
        self.tune(freq_of((self.chan + int(delta)) % n))

    def preset(self, delta):
        """Sonraki / önceki hafıza (frekans sırasıyla); hafıza yoksa taranmış istasyonlar, o da yoksa 0,1 MHz adım."""
        freqs = sorted({round(float(p.get("freq", 0)), 1) for p in settings_store.get("fm").get("presets") or []})
        if not freqs:
            freqs = sorted({round(float(s.get("freq", 0)), 1) for s in self.stations})
        if not freqs:
            return self.step(delta)
        cur = freq_of(self.chan)
        if delta > 0:
            nxt = next((f for f in freqs if f > cur + 0.05), freqs[0])
        else:
            nxt = next((f for f in reversed(freqs) if f < cur - 0.05), freqs[-1])
        self.tune(nxt)

    def seek(self, up):
        self._need()
        if not self.on:
            self.power(True)
        with self.lock:
            self.busy = "seek"
            self._publish()
            try:
                self.chip.seek(up, wrap=True)
                self.chan = self.chip.chan
                self.rssi, self.stereo = self.chip.rssi, self.chip.stereo
                self.rds.reset()
            finally:
                self.busy = None
        self._remember()
        self._publish()

    def set_mono(self, mono):
        settings_store.put("fm", {"mono": bool(mono)})
        if self.present and self.on:
            with self.lock:
                self.chip.set_bits(POWERCFG, MONO, bool(mono))
        self._publish()

    def scan(self):
        """Bandı baştan sona tarar; her istasyonda RDS adını en çok 2,5 sn bekler. Sonuç data/fm_stations.json."""
        self._need()
        if not self.on:
            self.power(True)
        keep = self.chan
        found = []
        self.scan_cancel = False
        with self.lock:
            self.busy = "scan"
            self.scan_progress = 0.0
            self._publish()
            try:
                self.chip.tune(0)
                last = -1
                while not self.scan_cancel:
                    if not self.chip.seek(True, wrap=False, cancel=lambda: self.scan_cancel):
                        break
                    ch = self.chip.chan
                    if ch <= last:
                        break
                    last = ch
                    self.chan = ch
                    self.rssi, self.stereo = self.chip.rssi, self.chip.stereo
                    self.rds.reset()
                    t_end = time.monotonic() + 2.5
                    while time.monotonic() < t_end and not self.scan_cancel:
                        self._poll_rds_locked()
                        if self.rds.ps and self.rds.pi is not None:
                            break
                        time.sleep(0.04)
                    found.append({"freq": freq_of(ch), "name": self.rds.ps, "pi": self.rds.public()["pi"],
                                  "pty": self.rds.pty, "rssi": self.chip.rssi, "stereo": self.chip.stereo})
                    self.scan_progress = ch / round((BAND_HI - BAND_LO) / STEP)
                    self._publish(force=False)
                if not self.scan_cancel:
                    self.stations = found
                    self._save_scan()
                self._tune_locked(keep)
            finally:
                self.busy = None
                self.scan_progress = 0.0
        log.info("FM tarama bitti: %d istasyon", len(found))
        self._publish()

    def _poll_rds_locked(self):
        self.chip.read()
        if self.chip.r[STATUSRSSI] & RDSR:
            r = self.chip.r
            return self.rds.feed(r[RDSA], r[RDSB], r[RDSC], r[RDSD], self.chip.bler())
        return False

    # ------------------------------------------------------------- arka plan
    def _loop(self):
        """Açıkken 40 ms'de bir RDS ve sinyal okur; değişiklik olunca yayınlar (sinyal en çok 2/sn)."""
        while True:
            time.sleep(0.04)
            if not (self.present and self.on) or self.busy:
                time.sleep(0.3)
                continue
            if not self.lock.acquire(timeout=0.2):
                continue
            try:
                changed = self._poll_rds_locked()
                rssi, stereo = self.chip.rssi, self.chip.stereo
            except OSError as e:
                self.error = str(e)
                changed, rssi, stereo = True, self.rssi, self.stereo
            finally:
                self.lock.release()
            moved = abs(rssi - self.rssi) >= 2 or stereo != self.stereo
            self.rssi, self.stereo = rssi, stereo
            if changed:
                self._publish()
            elif moved:
                self._publish(force=False)

    async def run(self):
        await asyncio.to_thread(self.detect)
        self._thread = threading.Thread(target=self._loop, name="fm-rds", daemon=True)
        self._thread.start()


fm = FmRadio()
