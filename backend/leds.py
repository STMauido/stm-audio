"""LED halka (WS2812B): ses düğmesinin çevresindeki adreslenebilir LED'ler.

Ne gösterir:
  - Temel renk: sabit renk ya da çalan şeyin (radyo logosu / şarkı kapağı) baskın CANLI rengi. Siyah, gri ve beyaz
    pikseller renk seçiminde sayılmaz; resimde canlı renk yoksa kullanıcının seçtiği renge dönülür.
  - Ses çevrilince: halka ses seviyesi kadar dolar (yay), birkaç saniye sonra temel renge döner.
  - Sessiz: kısık kırmızı. Bekleme: sönük / kısık / "nefes alan" ışık.

Donanım: CM5 (Pi 5 ailesi) RP1 PIO ile sürülür (adafruit_raspberry_pi5_neopixel_write, /dev/pio0; "gpio" grubu).
Kurulum: .venv/bin/pip install Adafruit-Blinka-Raspberry-Pi5-Neopixel   (renk bulma için Pillow da gerekir)
Kütüphane ya da LED yoksa her şey yine çalışır; ayar sayfasındaki önizleme halkası aynı kareleri gösterir.
Ayarlar: settings "leds". Olaylar hub'dan dinlenir (radio / music / bt / volume / standby / settings).
"""
import asyncio
import colorsys
import io
import logging
import math
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("leds")

FPS = 30
ARC_HOLD_S = 2.2            # ses yayı son değişiklikten sonra bu kadar görünür
ARC_FADE_S = 0.6            # sonra temel renge yumuşak dönüş
COLOR_FADE_S = 0.9          # temel renk değişimi
GAMMA = 2.2
MUTE_COLOR = (1.0, 0.08, 0.06)

# Kapağı / logosu olmayan kaynaklar: uygulamanın kendi logo renkleri (halkaya yumuşak geçişle dağıtılır)
PALETTES = {
    "youtube": [(1.0, 0.0, 0.0), (1.0, 0.0, 0.0), (1.0, 1.0, 1.0)],                    # kırmızı + beyaz
    "ytmusic": [(1.0, 0.0, 0.05), (1.0, 0.25, 0.3), (1.0, 1.0, 1.0)],                   # kırmızı + açık kırmızı + beyaz
    "spotify": [(0.11, 0.84, 0.38), (0.11, 0.84, 0.38), (0.75, 1.0, 0.82)],             # yeşil
    "soundcloud": [(1.0, 0.33, 0.0), (1.0, 0.55, 0.1), (1.0, 0.9, 0.75)],               # turuncu
    "deezer": [(0.55, 0.15, 1.0), (0.75, 0.35, 1.0), (0.95, 0.85, 1.0)],                # mor
    "applemusic": [(1.0, 0.18, 0.3), (1.0, 0.4, 0.5), (1.0, 0.85, 0.88)],               # kırmızı-pembe
    "fizy": [(1.0, 0.75, 0.0), (1.0, 0.85, 0.3), (1.0, 0.95, 0.8)],                     # sarı
    "bt": [(0.0, 0.35, 1.0), (0.1, 0.6, 1.0), (1.0, 1.0, 1.0)],                         # Bluetooth mavisi + beyaz
    "fm": [(0.15, 1.0, 0.45), (0.1, 0.85, 0.75), (0.75, 1.0, 0.4)],                     # FM Radyo kutucuğu: yeşil tonları
    "aux": [(0.55, 0.7, 1.0), (1.0, 1.0, 1.0), (0.4, 0.55, 1.0)],                       # AUX: buz mavisi + beyaz
    "video": [(0.6, 0.3, 1.0), (1.0, 0.3, 0.8), (0.35, 0.4, 1.0)],                      # Video: mor tonları
}
VIEW_PALETTE = {"fmradio": "fm", "aux": "aux", "video": "video", "btmedia": "bt"}     # ekranda açık sayfa -> palet


def palette_ring(stops, n):
    """Renk duraklarını halkaya döngüsel, yumuşak geçişle dağıtır."""
    out, m = [], len(stops)
    for i in range(n):
        pos = i / n * m
        a, b, f = stops[int(pos) % m], stops[(int(pos) + 1) % m], pos - int(pos)
        f = f * f * (3 - 2 * f)
        out.append(tuple(x + (y - x) * f for x, y in zip(a, b)))
    return out


def hex_to_rgb(text, default=(0.95, 0.65, 0.35)):
    try:
        t = str(text).lstrip("#")
        return tuple(int(t[i:i + 2], 16) / 255 for i in (0, 2, 4))
    except (ValueError, IndexError):
        return default


def rgb_to_hex(c):
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(v * 255))) for v in c)


def vivid_color(data):
    """Resmin baskın canlı rengi (r, g, b 0..1, tam parlak) ya da None (resim siyah-beyaz / çok soluk).
    Renk tonu histogramı: her piksel doygunluğu² × parlaklığı kadar oy verir; koyu ve soluk pikseller oy vermez."""
    from PIL import Image
    try:
        img = Image.open(io.BytesIO(data)).convert("RGBA").resize((48, 48))
    except Exception:  # noqa: BLE001 - bozuk / desteklenmeyen resim
        return None
    bins = [[0.0, 0.0, 0.0] for _ in range(24)]          # [oy, ton toplamı (sin), ton toplamı (cos)] yerine ağırlıklı s
    hx = [0.0] * 24
    hy = [0.0] * 24
    total = 0.0
    for r, g, b, a in img.getdata():
        if a < 128:
            continue
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s < 0.28 or v < 0.22:                          # gri / beyaz / siyah: sayılmaz
            continue
        w = s * s * v
        i = int(h * 24) % 24
        bins[i][0] += w
        bins[i][1] += w * s
        hx[i] += w * math.cos(2 * math.pi * h)
        hy[i] += w * math.sin(2 * math.pi * h)
        total += w
    if total < 12:                                        # ~resmin %1'inden az canlı renk: yok say
        return None
    # komşu kutularla birlikte en çok oy alan ton
    best = max(range(24), key=lambda i: bins[i][0] + 0.5 * (bins[i - 1][0] + bins[(i + 1) % 24][0]))
    w = sum(bins[j % 24][0] for j in (best - 1, best, best + 1))
    hue = (math.atan2(sum(hy[j % 24] for j in (best - 1, best, best + 1)),
                      sum(hx[j % 24] for j in (best - 1, best, best + 1))) / (2 * math.pi)) % 1.0
    sat = sum(bins[j % 24][1] for j in (best - 1, best, best + 1)) / w
    return colorsys.hsv_to_rgb(hue, max(0.65, min(1.0, sat)), 1.0)


def ring_colors(data, n):
    """Televizyonlardaki ortam ışığı gibi: resmin çevresindeki renkler halkaya dağıtılır. Her LED, resmin merkezinden
    kendi yönüne bakan dilimin rengini alır (1. LED sol altta, saat yönünde — önizlemedeki ve ses yayındaki sıra).
    Dilimdeki canlı pikseller ağır basar; açık renkli (beyaz) dilim beyaz kalır; koyu / siyah dilim komşularından
    doldurulur. Sonuç tam parlaktır (siyah ton çıkmaz). Resimde hiç renk yoksa None."""
    from PIL import Image
    try:
        img = Image.open(io.BytesIO(data)).convert("RGBA").resize((64, 64))
    except Exception:  # noqa: BLE001
        return None
    acc = [[0.0, 0.0, 0.0, 0.0] for _ in range(n)]        # r, g, b, ağırlık
    px = img.load()
    for y in range(64):
        for x in range(64):
            r, g, b, a = px[x, y]
            if a < 128:
                continue
            dx, dy = x - 31.5, 31.5 - y
            rad = math.hypot(dx, dy)
            if rad < 9:                                    # tam orta: yönü belirsiz
                continue
            h, sat, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if v < 0.2:
                continue                                   # siyah / çok koyu: sayılmaz
            w = (sat * sat * v * 4 + 0.15 * v) * min(1.0, rad / 24)   # canlı ve kenara yakın pikseller ağır basar
            pos = ((225 - math.degrees(math.atan2(dy, dx))) % 360) / 360 * n
            i0 = int(pos) % n
            f = pos - int(pos)
            for i, k in ((i0, 1 - f), ((i0 + 1) % n, f)):
                c = acc[i]
                c[0] += r * w * k; c[1] += g * w * k; c[2] += b * w * k; c[3] += w * k
    need = 64 * 64 / n * 0.012                             # dilimde yeterli (koyu olmayan) piksel var mı
    out = []
    for r, g, b, w in acc:
        if w < need:
            out.append(None)
            continue
        h, sat, v = colorsys.rgb_to_hsv(r / w / 255, g / w / 255, b / w / 255)
        out.append(colorsys.hsv_to_rgb(h, min(1.0, sat * 1.35) if sat > 0.12 else sat, 1.0))
    if all(c is None for c in out):
        return None
    for i in range(n):                                     # koyu dilimler: en yakın renkli komşulardan
        if out[i] is None:
            left = next(out[(i - d) % n] for d in range(1, n + 1) if out[(i - d) % n] is not None)
            right = next(out[(i + d) % n] for d in range(1, n + 1) if out[(i + d) % n] is not None)
            acc[i] = tuple((a + b) / 2 for a, b in zip(left, right))
        else:
            acc[i] = out[i]
    # komşularla hafif yumuşatma: renkler birbirine geçsin
    return [tuple(0.2 * acc[i - 1][k] + 0.6 * acc[i][k] + 0.2 * acc[(i + 1) % n][k] for k in range(3)) for i in range(n)]


class Driver:
    """WS2812B yazıcı (RP1 PIO). Kütüphane / aygıt yoksa sessizce devre dışı kalır."""
    def __init__(self):
        self.error = None
        self._write = None
        self._pin = None
        try:
            import adafruit_raspberry_pi5_neopixel_write as mod
            self._write = mod.neopixel_write
        except Exception as e:  # noqa: BLE001
            self.error = "LED sürücüsü yüklenemedi: %s" % e

    @property
    def ok(self):
        return self._write is not None and self.error is None

    def write(self, gpio, buf):
        if self._write is None:
            return
        if self._pin is None or self._pin.id != gpio:
            self._pin = type("Pin", (), {"id": int(gpio)})()
        try:
            self._write(self._pin, buf)
            self.error = None
        except Exception as e:  # noqa: BLE001
            if not self.error:
                log.warning("LED yazılamadı: %s", e)
            self.error = str(e)


class Leds:
    def __init__(self, radio, music, bluetooth, logos_dir, webapps=None):
        self.radio, self.music, self.bt = radio, music, bluetooth
        self.webapps = webapps
        self.view = None                                  # cihaz ekranında açık sayfa (frontend bildirir)
        self.logos_dir = Path(logos_dir)
        self.driver = Driver()
        self._wake = asyncio.Event()
        self.target = hex_to_rgb(self.cfg["color"])      # temel renk hedefi (tam parlak): önizleme / özet için
        self.ring_target = None                           # LED başına hedef renkler (çok renkli mod); None = tek renk
        self.ring = []                                    # o an gösterilen LED renkleri (yumuşak geçişli)
        self.source = "fixed"                             # fixed | cover | fallback
        self._src_key = None
        self._colors = {}                                 # kaynak -> renk önbelleği
        self.volume, self.muted, self.standby = 0, False, False
        self._arc_until = 0.0
        self._vol_fade = None                             # (from, to, t0, süre)
        self._test_until = 0.0
        self.preview_until = 0.0
        self._last_buf = None
        self._last_pub = 0.0
        self._last_frame = []
        self._breathing = False

    @property
    def cfg(self):
        return settings_store.get("leds")

    # ---------------------------------------------------------------- kaynak rengi
    def _source_key(self):
        """Renk kaynağı: ("app", palet) | ("cover", dosya) | ("logo", dosya) | None (yedek renk)."""
        app = getattr(self.webapps, "current", None)
        if app in PALETTES:
            return ("app", app)                           # YouTube / YouTube Music / Spotify penceresi açık
        if getattr(getattr(self, "spconnect", None), "playing", False):
            return ("app", "spotify")                     # Spotify Connect ile çalıyor
        if self.bt is not None and getattr(self.bt, "aplay", None):
            return ("app", "bt")                          # telefondan Bluetooth ile ses geliyor
        ms = getattr(self.music, "last", None) or {}
        rs = self.radio.last_state or {}
        playing = rs.get("state") == "play" or ms.get("state") == "play"
        if self.view in VIEW_PALETTE and not playing:
            return ("app", VIEW_PALETTE[self.view])       # FM Radyo / AUX / Video / Bluetooth sayfası açık, başka bir şey çalmıyor
        # önce müzik: yerel şarkı çalarken MPD durumu da "play" görünür ve son istasyon hâlâ kayıtlıdır
        if ms.get("active") and ms.get("song"):
            return ("cover", ms["song"]["file"])
        if (rs.get("desired") or rs.get("state") == "play") and rs.get("station"):
            logo = rs["station"].get("logo") or ""
            logo = logo.rsplit("/", 1)[-1] if logo.startswith("/logos/") else ""   # dizinden geçici çalınanın logosu internette
            return ("logo", logo) if logo else None
        return None

    async def _refresh_color(self):
        cfg = self.cfg
        fixed = hex_to_rgb(cfg["color"])
        if cfg["mode"] not in ("cover", "ambient"):
            self.target, self.ring_target, self.source = fixed, None, "fixed"
            return
        key = self._source_key()
        self._src_key = key
        n = max(1, min(300, int(cfg["count"])))
        ckey = (key, cfg["mode"], n)
        found = None
        if key:
            if key[0] == "app":
                stops = PALETTES[key[1]]
                self._colors[ckey] = (stops[0], palette_ring(stops, n) if cfg["mode"] == "ambient" else None)
            if ckey not in self._colors:
                data = None
                try:
                    if key[0] == "logo":
                        data = await asyncio.to_thread((self.logos_dir / key[1]).read_bytes)
                    else:
                        art = await self.music.cover(key[1])
                        data = art[1] if art else None
                except Exception as e:  # noqa: BLE001
                    log.info("renk için resim okunamadı: %s", e)
                res = None
                if data:
                    one = await asyncio.to_thread(vivid_color, data)
                    ring = await asyncio.to_thread(ring_colors, data, n) if cfg["mode"] == "ambient" else None
                    if ring:
                        res = (one or tuple(sum(c[k] for c in ring) / n for k in range(3)), ring)
                    elif one:
                        res = (one, None)
                if len(self._colors) > 200:
                    self._colors.clear()
                self._colors[ckey] = res
            if key != self._src_key:
                return                                    # bu arada kaynak değişti
            found = self._colors[ckey]
        if found:
            self.target, self.ring_target = found
            self.source = "app" if key[0] == "app" else "ambient" if found[1] else "cover"
        else:
            self.target, self.ring_target, self.source = fixed, None, "fallback"

    # ---------------------------------------------------------------- olaylar
    async def _events(self):
        queue = hub.subscribe()
        try:
            while True:
                msg = await queue.get()
                t, s = msg.get("type"), msg.get("state") or {}
                if t in ("radio", "music", "bt", "app"):
                    await self._refresh_color()
                elif t == "volume":
                    self.muted = bool(s.get("muted"))
                    if isinstance(s.get("volume"), (int, float)):
                        fade = s.get("fade")
                        now = time.monotonic()
                        if fade and fade.get("ms"):
                            self._vol_fade = (fade["from"], fade["to"], now, fade["ms"] / 1000)
                            self._arc_until = now + fade["ms"] / 1000 + ARC_HOLD_S
                        else:
                            self._vol_fade = None
                            self._arc_until = now + ARC_HOLD_S
                        self.volume = s["volume"]
                elif t == "standby":
                    self.standby = bool(s.get("active"))
                elif t == "settings" and s.get("section") == "leds":
                    self._colors.clear()
                    await self._refresh_color()
                else:
                    continue
                self._wake.set()
        finally:
            hub.unsubscribe(queue)

    # ---------------------------------------------------------------- kare hesabı
    def _frame(self, now):
        """(renk listesi 0..1, canlandırma sürüyor mu)"""
        self._breathing = False
        cfg = self.cfg
        n = max(1, min(300, int(cfg["count"])))
        off = [(0.0, 0.0, 0.0)] * n
        if now < self._test_until:                        # donanım testi: dönen gökkuşağı
            k = (self._test_until - now)
            return [colorsys.hsv_to_rgb((i / n + k * 0.5) % 1.0, 1.0, 0.5) for i in range(n)], True
        if not cfg["enabled"]:
            return off, False
        animating = False
        # LED başına temel renk: hedefe yumuşak geçiş
        goal = self.ring_target if self.ring_target and len(self.ring_target) == n else [self.target] * n
        if len(self.ring) != n:
            self.ring = list(goal)
        elif self.ring != goal:
            step = 1.0 / (COLOR_FADE_S * FPS)
            self.ring = [tuple(c + max(-step, min(step, t - c)) for c, t in zip(cur, g)) for cur, g in zip(self.ring, goal)]
            animating = True
        ring = self.ring
        bright = max(0.0, min(1.0, cfg["brightness"] / 100))
        if self.standby:
            mode = cfg["standby"]
            if mode == "off":
                return off, animating
            if mode == "breath":
                # nefes: 6 sn'lik yumuşak inip çıkma. Kısık ışıkta 8 bitlik LED'in yalnız birkaç kademesi kalıyordu
                # (basamak basamak artıyordu): tepe biraz yükseltildi, ara değerler zamanla titreştirilerek (dithering) verilir.
                self._breathing = True
                x = 0.5 - 0.5 * math.cos(2 * math.pi * now / 6.0)
                k = 0.16 + 0.18 * x * x * (3 - 2 * x)          # en kısık %16, en parlak %34 (algılanan parlaklık)
                return [tuple(c * k for c in col) for col in ring], True
            return [tuple(c * 0.06 for c in col) for col in ring], animating
        base = [tuple(c * bright for c in col) for col in ring]
        if self.muted and cfg["mute_red"]:
            base = [tuple(c * 0.22 * bright for c in MUTE_COLOR)] * n
        if cfg["volume_arc"] and now < self._arc_until + ARC_FADE_S:
            vol = self.volume
            if self._vol_fade:
                f0, f1, t0, dur = self._vol_fade
                k = min(1.0, (now - t0) / dur) if dur > 0 else 1.0
                vol = f0 + (f1 - f0) * k
            lit = max(0.0, min(1.0, vol / 100)) * n
            ab = max(bright, 0.35)
            arc = [tuple(c * ab * (0.06 + 0.94 * max(0.0, min(1.0, lit - i))) for c in ring[i]) for i in range(n)]
            mix = 1.0 if now < self._arc_until else max(0.0, 1 - (now - self._arc_until) / ARC_FADE_S)
            base = [tuple(a * mix + b * (1 - mix) for a, b in zip(arc[i], base[i])) for i in range(n)]
            animating = True
        return base, animating

    def _encode(self, frame):
        cfg = self.cfg
        n = len(frame)
        order = {"GRB": (1, 0, 2), "RGB": (0, 1, 2), "BRG": (2, 0, 1)}.get(cfg["order"], (1, 0, 2))
        offset, rev = int(cfg["offset"]) % n, bool(cfg["reverse"])
        buf = bytearray(n * 3)
        # Kısık ışıkta 8 bitlik LED'in kademeleri kaba (1 -> 2 parlaklığın iki katı). Nefeste ara değerler "uzamsal"
        # titreştirmeyle verilir: her LED'in sabit bir eşiği var; kesir eşiği geçince o LED bir üst kademeye çıkar.
        # Halkanın ortalama parlaklığı pürüzsüz değişir, her LED bir kademeden diğerine yalnız bir kez geçer —
        # zamanla titreştirmedeki gibi yanıp sönme (titreme) olmaz.
        dither = self._breathing
        for i, c in enumerate(frame):
            p = (offset + (n - 1 - i if rev else i)) % n
            thr = (i * 0.6180339887 + 0.31) % 1.0         # eşikler halkaya eşit dağılsın (altın oran dizisi)
            out = []
            for v in c:
                val = 255 * (max(0.0, min(1.0, v)) ** GAMMA)
                if dither:
                    base = int(val)
                    out.append(min(255, base + (1 if val - base > thr else 0)))
                else:
                    out.append(round(val))
            buf[p * 3:p * 3 + 3] = bytes(out[k] for k in order)
        return bytes(buf)

    def state(self):
        return {"colors": [rgb_to_hex(c) for c in self._last_frame], "color": rgb_to_hex(self.target), "source": self.source,
                "driver": self.driver.ok, "driver_error": self.driver.error, "view": self.view, "settings": self.cfg}

    async def run(self):
        asyncio.get_running_loop().create_task(self._events())
        await self._refresh_color()
        while True:
            now = time.monotonic()
            try:
                frame, animating = self._frame(now)
                self._last_frame = frame
                buf = self._encode(frame)
                if buf != self._last_buf:
                    self._last_buf = buf
                    await asyncio.to_thread(self.driver.write, int(self.cfg["gpio"]), buf)
                    if now < self.preview_until and now - self._last_pub > 0.06:      # önizleme: yalnız ayar sayfası açıkken
                        self._last_pub = now
                        hub.publish("leds", self.state())
            except Exception as e:  # noqa: BLE001
                log.warning("LED karesi: %s", e)
                animating = False
            if animating:
                await asyncio.sleep(1 / (60 if self._breathing else FPS))      # nefeste daha akıcı kare
            else:
                self._wake.clear()
                try:
                    await asyncio.wait_for(self._wake.wait(), 5.0)
                except asyncio.TimeoutError:
                    pass

    async def set_view(self, view):
        if view != self.view:
            self.view = view
            await self._refresh_color()
            self._wake.set()

    def preview(self, seconds=15):
        self.preview_until = time.monotonic() + seconds
        self._last_buf = None                             # ilk kare hemen yayınlansın
        self._wake.set()
        return self.state()

    def test(self, seconds=4):
        self._test_until = time.monotonic() + seconds
        self._wake.set()
        return self.state()
