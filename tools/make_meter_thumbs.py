#!/usr/bin/env python3
"""Spektrum ayar sayfasındaki tema düğmeleri için küçük önizlemeler üretir: frontend/meters/thumbs/<tema>.jpg

Her tema, ekrandaki gibi çizilir (arka plan + ibre/çubuk yaklaşık %65 seviyede + ön katman).
Koordinat kuralları app/viz.js ile aynı: çubuk temalarında x×1.6 / y×1.5, ibreli temalarda merkez y×1.5.
"Çubuk" (bar) modu SpectrumEngine ile çizildiği için benzeri burada çizilir.

Kullanım:  .venv/bin/python tools/make_meter_thumbs.py
"""
import json
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
METERS = ROOT / "frontend" / "meters"
OUT = METERS / "thumbs"
SIZE = (854, 480)             # tema seçicide büyük gösterilir
LIN_SX, LIN_SY, CIRC_SY = 1280 / 800, 720 / 480, 720 / 480
NEEDLE_CLIP = {"emerald": 505, "tube": 505}
# tasarımdaki düğme adı -> meters.json teması
MODES = {"black": "black-white", "blue": "blue", "dash": "dash", "emerald": "emerald", "gas": "gas", "gold": "gold",
         "orange": "orange", "red": "red", "tube": "tube", "vertical-linear": "vertical-linear",
         "white-red-needle": "white-red"}
LEVEL = {"left": 0.62, "right": 0.70}


def circular(c, img):
    nat = c.get("native")                  # amfi temaları: ölçek yok, konumlar göstergenin köşesine göre
    needle = Image.open(METERS / c.get("dir", "") / c["indicator.filename"]).convert("RGBA")
    w, h = needle.size
    clip = None if nat else NEEDLE_CLIP.get(c["_name"])
    layer = Image.new("RGBA", img.size)
    for side in ("left", "right"):
        if nat:
            ox, oy = c["meter.x"] + c[side + ".origin.x"], c["meter.y"] + c[side + ".origin.y"]
        else:
            ox, oy = c[side + ".origin.x"], c[side + ".origin.y"] * CIRC_SY
        dist = c["distance"]
        ang = c["start.angle"] + (c["stop.angle"] - c["start.angle"]) * LEVEL[side]
        s = int(2 * (dist + h))
        canvas = Image.new("RGBA", (s, s))
        canvas.alpha_composite(needle, (s // 2 - w // 2, int(s // 2 - dist - h / 2)))
        canvas = canvas.rotate(ang, center=(s // 2, s // 2), resample=Image.BICUBIC)
        layer.alpha_composite(canvas, (int(ox - s // 2), int(oy - s // 2)))
    if clip:
        layer.paste((0, 0, 0, 0), (0, clip, img.width, img.height))
    img.alpha_composite(layer)


def linear(c, img):
    nat = c.get("native")
    ind = Image.open(METERS / c.get("dir", "") / c["indicator.filename"]).convert("RGBA")
    vertical = c.get("direction") == "bottom-top"
    sc = 1 if nat else LIN_SY if vertical else LIN_SX
    reg, over = c.get("position.regular", 0), c.get("position.overload", 0)
    w_reg = c.get("step.width.regular", 0) * sc
    w_over = c.get("step.width.overload", c.get("step.width.regular", 0)) * sc
    for side in ("left", "right"):
        if nat:
            x, y = c["meter.x"] + c[side + ".x"], c["meter.y"] + c[side + ".y"]
        else:
            x, y = round(c[side + ".x"] * LIN_SX), round(c[side + ".y"] * LIN_SY)
        steps = round(LEVEL[side] * (reg + over))
        px = int(min(steps, reg) * w_reg + max(0, steps - reg) * w_over)
        if vertical:
            px = min(px, ind.height)
            img.alpha_composite(ind.crop((0, ind.height - px, ind.width, ind.height)), (x, y + ind.height - px))
        else:
            img.alpha_composite(ind.crop((0, 0, min(px, ind.width), ind.height)), (x, y))


def spectrum():
    """SpectrumEngine benzeri: mavi->kırmızı segmentli çubuklar + tepe çizgileri + L/R göstergeleri."""
    img = Image.new("RGB", (1280, 720), (8, 8, 12))
    d = ImageDraw.Draw(img)
    random.seed(7)
    bars, segs = 40, 20
    x0, x1, y0, y1 = 110, 1170, 90, 680
    bw = (x1 - x0) / bars
    sh = (y1 - y0) / segs
    for i in range(bars):
        level = max(0.15, min(0.95, 0.8 - 0.45 * i / bars + random.uniform(-0.18, 0.18)))
        lit = round(level * segs)
        for s in range(segs):
            t = s / (segs - 1)
            col = tuple(int(a + (b - a) * t) for a, b in zip((59, 130, 246), (232, 72, 74)))
            if s >= lit:
                col = tuple(int(v * 0.12) for v in col)
            y = y1 - (s + 1) * sh
            d.rectangle((x0 + i * bw + 3, y + 2, x0 + (i + 1) * bw - 3, y + sh - 2), fill=col)
        py = y1 - (min(segs - 1, lit + 1) + 1) * sh
        d.rectangle((x0 + i * bw + 3, py + 4, x0 + (i + 1) * bw - 3, py + 10), fill=(240, 240, 240))
    for mx, lv in ((30, 0.7), (1200, 0.62)):
        d.rectangle((mx, y0, mx + 50, y1), fill=(20, 20, 26))
        top = y1 - (y1 - y0) * lv
        for yy in range(int(top), y1, 4):
            t = (y1 - yy) / (y1 - y0)
            d.line((mx, yy, mx + 50, yy), fill=tuple(int(a + (b - a) * t) for a, b in zip((59, 130, 246), (232, 72, 74))))
    return img


def main():
    meters = json.load(open(METERS / "meters.json"))
    OUT.mkdir(exist_ok=True)
    for mode, name in MODES.items():
        c = dict(meters[name], _name=name)
        img = Image.open(METERS / c["bgr.filename"]).convert("RGBA")
        (circular if c["meter.type"] == "circular" else linear)(c, img)
        if c.get("fgr.filename"):
            img.alpha_composite(Image.open(METERS / c["fgr.filename"]).convert("RGBA"))
        img.convert("RGB").resize(SIZE, Image.LANCZOS).save(OUT / f"{mode}.jpg", quality=85)
    # amfi temaları: tam ekran arka plan + gösterge (konumları meter.x / meter.y)
    for name, c in meters.items():
        if not c.get("native"):
            continue
        c = dict(c, _name=name)
        d = METERS / c.get("dir", "")
        img = Image.open(d / c["screen.bgr"]).convert("RGBA")
        pos = (c["meter.x"], c["meter.y"])
        img.alpha_composite(Image.open(d / c["bgr.filename"]).convert("RGBA"), pos)
        (circular if c["meter.type"] == "circular" else linear)(c, img)
        if c.get("fgr.filename"):
            img.alpha_composite(Image.open(d / c["fgr.filename"]).convert("RGBA"), pos)
        img.convert("RGB").resize(SIZE, Image.LANCZOS).save(OUT / f"{name}.jpg", quality=85)
    spectrum().resize(SIZE, Image.LANCZOS).save(OUT / "bar.jpg", quality=85)
    print("önizlemeler:", ", ".join(sorted(p.stem for p in OUT.glob("*.jpg"))))


if __name__ == "__main__":
    main()
