"""Görüntü: dahili ekran ölçeği + TV (HDMI) çıkışı. Ayar: settings "display" (Genel Ayarlar > Görüntü ve TV, web kumanda).

Arayüz sabit 1280x720 (16:9, yatay) tasarlandı. Ekran yöneticisi (labwc) çıkışları ölçekleyebildiği için:
  - Dahili ekran: hangi panel takılırsa takılsın her zaman YATAY kullanılır (dikey panel 90° döndürülür) ve ölçek
    "otomatik"te min(genişlik/1280, yükseklik/720) olur: 720p'de 1, 1080p'de 1,5, 480p'de 0,67... Arayüz tam ekran ve keskin.
    16:9 olmayan panelde kısa kenara göre sığar (kenarda bant kalır).
  - TV (HDMI-A-1 / -2): kip
      "off":    görüntü gitmez
      "mirror": dahili ekranla aynı yere (0,0) ve aynı mantıksal boyuta (1280x720) yerleştirilir -> aynı görüntü (ayna)
      "video":  dahili ekranın sağına ayrı ekran olarak açılır (şimdilik boş; videonun TV'de oynatılması TV bağlıyken
                eklenecek)
    Çözünürlük: "auto" = TV'nin önerdiği, en çok 1080p (4K TV'de 1080p: arayüz keskin kalır, işlemci rahat eder),
    "720" / "1080" = o boyut (TV desteklemiyorsa en yakını).
  - Tak-çıkar: /sys/class/drm/*-HDMI-A-*/status izlenir; TV takılınca seçili kip uygulanır, ekranda bildirim çıkar.
  - Bekleme: TV'ye giden görüntü kesilir, uyanınca geri gelir.
Ekran yöneticisine wlr-randr ile (kullanıcı oturumu, yönetici şifresi gerekmez) ulaşılır.
"""
import asyncio
import glob
import json
import logging
import os
import re
import signal
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("display")

DESIGN_W, DESIGN_H = 1280, 720
LABWC_RC = Path.home() / ".config" / "labwc" / "rc.xml"
# "Yalnız video" kipinde TV'deki oynatıcı penceresi (tv_player.py; Chromium --app kimliği adresten gelir) TV'ye taşınır
TV_RULE = """    <!-- mediahub-tv: "Yalnız video" kipinde TV'deki oynatıcı (backend/display.py yazar) -->
    <windowRule identifier="chrome-127.0.0.1__tv.html*" serverDecoration="no">
      <action name="MoveToOutput" output="%s"/>
      <action name="ToggleFullscreen"/>
    </windowRule>
"""
ENV = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", WAYLAND_DISPLAY="wayland-0")


def _is_tv(name):
    return name.startswith("HDMI")


def _mode_of(o):
    ms = o.get("modes") or []
    return next((m for m in ms if m.get("current")), None) or next((m for m in ms if m.get("preferred")), None) or (ms[0] if ms else None)


def pick_tv_mode(modes, res):
    """TV için çözünürlük: res "auto" | "720" | "1080". 16:9 ve <= 60 Hz tercih edilir."""
    if not modes:
        return None
    def score(m):
        return (abs(m["refresh"] - 60) < 1.5, m["refresh"] <= 61)
    if res in ("720", "1080"):
        h = int(res)
        same = [m for m in modes if m["height"] == h and m["width"] * 9 == m["height"] * 16]
        if same:
            return max(same, key=score)
    pref = next((m for m in modes if m.get("preferred")), modes[0])
    if res == "auto" and pref["height"] <= 1080:
        return pref
    # 4K vb.: 1080p (yoksa en büyük 16:9, yoksa önerilen)
    hd = [m for m in modes if m["height"] == 1080 and m["width"] == 1920]
    if hd:
        return max(hd, key=score)
    wide = [m for m in modes if m["width"] * 9 == m["height"] * 16 and m["height"] <= 1080]
    return max(wide, key=lambda m: (m["height"], score(m))) if wide else pref


class Display:
    def __init__(self):
        self.outputs = []            # son okunan çıkışlar (wlr-randr --json)
        self.tv_connected = {}       # HDMI adı -> bağlı mı (/sys)
        self.standby = False
        self._lock = asyncio.Lock()
        self.ready = False           # ekran yöneticisine ulaşıldı mı (açılışta labwc'den önce başlayabiliriz)

    # ---------------------------------------------------------------- wlr-randr
    async def _randr(self, *args):
        proc = await asyncio.create_subprocess_exec("wlr-randr", *args, env=ENV,
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        out, err = await proc.communicate()
        if proc.returncode != 0:
            raise RuntimeError(err.decode(errors="replace").strip()[:200] or "wlr-randr hatası")
        return out.decode()

    async def scan(self):
        try:
            self.outputs = json.loads(await self._randr("--json"))
            self.ready = True
        except Exception as e:  # noqa: BLE001 - ekran yöneticisi henüz yok
            log.debug("çıkışlar okunamadı: %s", e)
            return None
        return self.outputs

    # ---------------------------------------------------------------- durum
    def state(self):
        cfg = settings_store.get("display")
        internal = next((o for o in self.outputs if not _is_tv(o["name"])), None)
        tv = next((o for o in self.outputs if _is_tv(o["name"])), None)

        def info(o):
            if not o:
                return None
            m = _mode_of(o) or {}
            pref = next((x for x in o.get("modes", []) if x.get("preferred")), {})
            return {"name": o["name"], "enabled": o.get("enabled"), "width": m.get("width"), "height": m.get("height"),
                    "refresh": round(m.get("refresh", 0), 2), "scale": o.get("scale"), "make": o.get("make") or "",
                    "model": o.get("model") or "", "max": [pref.get("width"), pref.get("height")] if pref else None}
        return {"ready": self.ready, "settings": cfg, "internal": info(internal), "tv": info(tv), "standby": self.standby}

    # ---------------------------------------------------------------- uygula
    async def apply(self, reason=""):
        async with self._lock:
            outs = await self.scan()
            if outs is None:
                return False
            cfg = settings_store.get("display")
            args = []
            internal = next((o for o in outs if not _is_tv(o["name"])), None)
            logical_w = DESIGN_W
            if internal:
                m = _mode_of(internal)
                if m:
                    w, h = m["width"], m["height"]
                    lw, lh = max(w, h), min(w, h)                # her zaman yatay
                    flip = str(cfg.get("rotate", "0")) == "180"         # ekran ters monte edildi: 180° çevir
                    transform = ("270" if flip else "90") if h > w else ("180" if flip else "normal")
                    try:
                        scale = float(cfg.get("scale")) if cfg.get("scale") not in (None, "", "auto") else min(lw / DESIGN_W, lh / DESIGN_H)
                    except (TypeError, ValueError):
                        scale = min(lw / DESIGN_W, lh / DESIGN_H)
                    scale = max(0.5, min(4.0, scale))
                    logical_w = lw / scale
                    if (str(internal.get("transform")) != transform or abs((internal.get("scale") or 1) - scale) > 0.001
                            or internal.get("position", {}).get("x") != 0 or internal.get("position", {}).get("y") != 0):
                        args += ["--output", internal["name"], "--transform", transform, "--scale", f"{scale:.4f}", "--pos", "0,0"]
            for tv in (o for o in outs if _is_tv(o["name"])):
                self._ensure_tv_rule(tv["name"])
                mode = cfg.get("tv_mode", "mirror")
                if mode == "off" or self.standby:
                    if tv.get("enabled"):
                        args += ["--output", tv["name"], "--off"]
                    continue
                m = pick_tv_mode(tv.get("modes") or [], cfg.get("tv_res", "auto"))
                if not m:
                    continue
                tscale = m["width"] / DESIGN_W if m["width"] * 9 == m["height"] * 16 else min(m["width"] / DESIGN_W, m["height"] / DESIGN_H)
                pos = "0,0" if mode == "mirror" else f"{int(round(logical_w))},0"
                args += ["--output", tv["name"], "--on", "--mode", f"{m['width']}x{m['height']}@{m['refresh']:.3f}Hz",
                         "--transform", "normal", "--scale", f"{tscale:.4f}", "--pos", pos]
            if args:
                try:
                    await self._randr(*args)
                    log.info("görüntü uygulandı%s: %s", f" ({reason})" if reason else "", " ".join(args))
                except Exception as e:  # noqa: BLE001
                    log.warning("görüntü uygulanamadı: %s", e)
                await self.scan()
            hub.publish("display", self.state())
            tvp = getattr(self, "tv_player", None)              # TV çıkarıldı / kip değişti: TV penceresi dokunmatik ekrana düşmesin
            if tvp and tvp.running() and not tvp.available():
                asyncio.get_running_loop().create_task(tvp.stop())
            card = self.audio_card()
            if card != getattr(self, "_audio_card", "?"):           # TV hoparlörüne geç / geri dön
                a = getattr(self, "audio", None)
                try:
                    if a:
                        a._route_default(a.active)
                    self._audio_card = card
                except Exception as e:  # noqa: BLE001 - ses yolu yazılamadı: bir sonraki uygulamada yeniden denenir
                    log.warning("ses yolu güncellenemedi: %s", e)
            return True

    def audio_card(self):
        """Uygulama / video sesi TV'ye gitmeli mi: "TV hoparlörü" seçili, TV bağlı ve görüntü açık (kapalı kipte değil,
        beklemede değil) ise HDMI ses kartı adı."""
        cfg = settings_store.get("display")
        if cfg.get("tv_audio") != "hdmi" or cfg.get("tv_mode") == "off" or self.standby:
            return None
        tv = next((o for o in self.outputs if _is_tv(o["name"]) and o.get("enabled")), None)
        if not tv:
            return None
        return "vc4hdmi0" if tv["name"].endswith("-1") else "vc4hdmi1"

    def _ensure_tv_rule(self, output):
        """labwc kuralı: TV oynatıcısı penceresi bu çıkışa (HDMI-A-1 / -2) gitsin. Değiştiyse labwc yeniden okur (SIGHUP)."""
        try:
            s = LABWC_RC.read_text(encoding="utf-8")
        except OSError:
            return
        block = TV_RULE % output
        if block in s:
            return
        s2 = re.sub(r"    <!-- mediahub-tv:.*?</windowRule>\n", "", s, flags=re.S)
        if "</windowRules>" not in s2:
            return
        s2 = s2.replace("  </windowRules>", block + "  </windowRules>", 1)
        try:
            LABWC_RC.write_text(s2, encoding="utf-8")
            pid = int(os.popen("pgrep -o -x labwc").read().strip() or 0)
            if pid:
                os.kill(pid, signal.SIGHUP)
            log.info("labwc kuralı: TV oynatıcısı -> %s", output)
        except (OSError, ValueError) as e:
            log.warning("labwc kuralı yazılamadı: %s", e)

    async def set_standby(self, on):
        self.standby = bool(on)
        if any(_is_tv(o["name"]) for o in self.outputs):
            await self.apply("bekleme" if on else "uyanma")

    # ---------------------------------------------------------------- tak-çıkar
    @staticmethod
    def _hdmi_status():
        st = {}
        for f in glob.glob("/sys/class/drm/card*-HDMI-A-*/status"):
            name = "HDMI-A-" + f.split("HDMI-A-")[1].split("/")[0]
            try:
                st[name] = open(f).read().strip() == "connected"
            except OSError:
                pass
        return st

    async def loop(self):
        """Açılışta ekran yöneticisi hazır olunca bir kez uygula; sonra HDMI tak-çıkarı izle (2 sn'de bir, yalnız dosya okur)."""
        for _ in range(90):
            try:
                if await self.apply("açılış"):
                    break
            except Exception as e:  # noqa: BLE001
                log.warning("açılışta görüntü uygulanamadı: %s", e)
            await asyncio.sleep(2)
        self.tv_connected = self._hdmi_status()
        while True:
            await asyncio.sleep(2)
            now = self._hdmi_status()
            if now == self.tv_connected:
                continue
            plugged = [n for n, c in now.items() if c and not self.tv_connected.get(n)]
            self.tv_connected = now
            await asyncio.sleep(1.5)                       # TV EDID'sini bildirsin
            try:
                await self.apply("TV takıldı" if plugged else "TV çıkarıldı")
            except Exception as e:  # noqa: BLE001 - izleme sürsün
                log.warning("TV değişikliği uygulanamadı: %s", e)
            tv = self.state()["tv"]
            hub.publish("display_event", {"plugged": bool(plugged), "tv": tv,
                                          "mode": settings_store.get("display").get("tv_mode", "mirror")})
