#!/usr/bin/env python3
"""STM.audio yazısı: "STM" Ethnocentric, ".audio" Montserrat SemiBold; harfler çizgiye (path) çevrilir.
Font dosyaları ürüne girmez (Ethnocentric'in ücretsiz lisansı gömmeye izin vermez, sabit çizim serbesttir); yalnız bu araç okur.
Kullanım: .venv/bin/python tools/wordmark.py  -> frontend/icons/brand/stm-audio-wordmark.svg + kapak ve simgelerdeki yazılar"""
import re
from pathlib import Path
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "frontend" / "icons"
ETHNO = Path.home() / "reference" / "Ethnocentric-Regular.otf"
MONT = Path.home() / "esp32-kumanda/.pio/libdeps/kumanda/lvgl/demos/multilang/assets/fonts/Montserrat-SemiBold.ttf"
FE, FM = TTFont(ETHNO), TTFont(MONT)


def top(f, ch):
    gs = f.getGlyphSet(); b = BoundsPen(gs); gs[f.getBestCmap()[ord(ch)]].draw(b); return b.bounds[3]


def run(f, text, s, x, y, track=0):
    gs, cm, hm = f.getGlyphSet(), f.getBestCmap(), f["hmtx"]
    pen = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip(".")); b = BoundsPen(gs)
    for ch in text:
        g = cm[ord(ch)]
        for p in (pen, b):
            gs[g].draw(TransformPen(p, (s, 0, 0, -s, x, y)))
        x += hm[g][0] * s + track
    return pen.getCommands(), b.bounds


def glyphs(f, text, s, x, y, track=0):
    """Harf harf ayrı yollar: [(yol, sol)] (web başlığındaki harf harf belirme animasyonu için)."""
    gs, cm, hm = f.getGlyphSet(), f.getBestCmap(), f["hmtx"]
    out = []
    for ch in text:
        g = cm[ord(ch)]
        pen = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip("."))
        gs[g].draw(TransformPen(pen, (s, 0, 0, -s, x, y)))
        out.append(pen.getCommands())
        x += hm[g][0] * s + track
    return out


def animated_svg():
    """Web sayfası başlığı: her harf ayrı <path>; STM ve .audio ayrı sınıflı (renk), --i sırası animasyon gecikmesi için."""
    k = 1.0
    _p1, _p2, l, r, t, b = paths(100)
    sx, sy = 100 / top(FE, "M"), 100 / top(FM, "d")
    _a, b1 = run(FE, "STM", sx, 0, 0, 2 * k)
    g1 = glyphs(FE, "STM", sx, 0, 0, 2 * k)
    g2 = glyphs(FM, ".audio", sy, b1[2] + 7 * k, 0)
    parts, i = [], 0
    for cls, gl in (("wm-stm", g1), ("wm-audio", g2)):
        for d in gl:
            if d:
                parts.append(f'<path class="{cls} wg" style="--i:{i}" fill="{"currentColor" if cls == "wm-stm" else "var(--wm-audio, currentColor)"}" d="{d}"/>')
                i += 1
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{l:.1f} {t:.1f} {r - l:.1f} {b - t:.1f}" role="img" aria-label="STM.audio">'
            + "".join(parts) + "</svg>")


def paths(cap, x=0, y=0):
    """(STM yolu, .audio yolu, sol, sağ, üst, alt) — cap: harf yüksekliği, x: sol, y: taban çizgisi"""
    k = cap / 100
    p1, b1 = run(FE, "STM", cap / top(FE, "M"), x, y, 2 * k)
    p2, b2 = run(FM, ".audio", cap / top(FM, "d"), b1[2] + 7 * k, y)
    return p1, p2, b1[0], b2[2], min(b1[1], b2[1]), max(b1[3], b2[3])


def fit(width, cx, y):
    """Verilen genişliğe, cx merkezine ortalanmış yazı."""
    _a, _b, l, r, _t, _u = paths(100)
    cap = 100 * width / (r - l)
    _a, _b, l, r, _t, _u = paths(cap)
    return paths(cap, cx - (r - l) / 2 - l, y)


def main():
    p1, p2, l, r, t, b = paths(100)
    (ICONS / "brand" / "stm-audio-wordmark.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{l:.1f} {t:.1f} {r - l:.1f} {b - t:.1f}" role="img" aria-label="STM.audio"><title>STM.audio</title>'
        f'<path class="wm-stm" fill="currentColor" d="{p1}"/><path class="wm-audio" fill="var(--wm-audio, currentColor)" d="{p2}"/></svg>\n', encoding="utf-8")
    # kapak: geçişli renkler korunur
    f = ICONS / "brand" / "stm-audio-cover.svg"; s = f.read_text(encoding="utf-8")
    p1, p2, *_ = fit(690, 500, 752)
    s, n = re.subn(r'<text x="500" y="752".*?</text>|<path class="wm-stm"[^>]*/><path class="wm-audio"[^>]*/>',
                   f'<path class="wm-stm" fill="url(#gWhite)" d="{p1}"/><path class="wm-audio" fill="url(#gCyan)" d="{p2}"/>', s, flags=re.S)
    assert n == 1; f.write_text(s, encoding="utf-8")
    # simgeler: yazının yeri ve rengi aynı kalır
    for name in ("STM.audio_Web_Radio.svg", "STM.audio(1).svg", "STM.audio(2).svg"):
        f = ICONS / "home" / name; s = f.read_text(encoding="utf-8")
        m = re.search(r'<text x="256" y="([\d.]+)"[^>]*>STM<tspan[^>]*>\.audio</tspan></text>', s)
        if not m:
            continue
        p1, p2, *_ = fit(292, 256, float(m.group(1)))
        s = s[:m.start()] + f'<path fill="currentColor" d="{p1} {p2}"/>' + s[m.end():]
        f.write_text(s, encoding="utf-8")


if __name__ == "__main__":
    main()
