#!/usr/bin/env python3
"""STM.audio logosunu SVG olarak üretir (ölçüler kullanıcının logo görselinden alındı, 1402x1122 tuval).
Yazı Space Grotesk ile çizgiye (path) çevrilir: logo her yerde aynı görünür, yazı tipine ihtiyaç duymaz.
Çıktı: frontend/icons/brand/stm-audio-logo.svg (renk: currentColor -> beyaz zemin üstünde de kullanılabilir)
Kullanım: .venv/bin/python tools/make_logo.py"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = Path(__file__).resolve().parent.parent
FONTS = Path.home() / "reference" / "ui-parts" / "font"
OUT = ROOT / "frontend" / "icons" / "brand" / "stm-audio-logo.svg"

# tuval: çerçevenin çevresinde küçük pay bırakarak kırp
X0, Y0, W, H = 190, 90, 1015, 960
FRAME = dict(x=212 + 13.5, y=109 + 13.5, w=971 - 27, h=920 - 27, r=110, stroke=27)
# (merkez x, üst, alt, genişlik): iki yanda nokta + 7 çubuk
BARS = [(337, 477, 542, 36), (414, 429, 586, 58), (504, 374, 627, 62), (598, 311, 675, 64),
        (698, 229, 712, 68), (800, 311, 675, 64), (894, 375, 626, 62), (984, 429, 586, 58), (1060, 477, 542, 36)]
TEXT_BASELINE, TEXT_LEFT, TEXT_RIGHT, CAP_H = 872, 288, 1106, 92
TEXT_EMBOLDEN = 9          # yazıya dış çizgi: orijinal logodaki dolgun harfler (yazı tipi 700'den de kalın)


def glyph_run(font_path, text, x, baseline, scale):
    font = TTFont(font_path)
    gs = font.getGlyphSet()
    cmap = font.getBestCmap()
    paths = []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        # yazı tipi y ekseni yukarı, SVG aşağı: ters çevir
        gs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        paths.append(pen.getCommands())
        x += gs[name].width * scale
    return paths, x


def main():
    bold = FONTS / "space-grotesk-latin-700-normal.woff2"
    medium = FONTS / "space-grotesk-latin-700-normal.woff2"     # orijinalde ".audio" da kalın
    f = TTFont(bold)
    cap = f["OS/2"].sCapHeight or 700
    scale = CAP_H / cap
    # önce doğal genişliği ölç, sonra hedef genişliğe sığdır
    _p, x1 = glyph_run(bold, "STM", 0, 0, scale)
    _p, x2 = glyph_run(medium, ".audio", x1, 0, scale)
    scale *= (TEXT_RIGHT - TEXT_LEFT) / x2
    p1, x = glyph_run(bold, "STM", TEXT_LEFT, TEXT_BASELINE, scale)
    p2, _ = glyph_run(medium, ".audio", x, TEXT_BASELINE, scale)
    text_d = " ".join(p for p in p1 + p2 if p)

    bars = "".join(
        f'<rect x="{cx - w / 2:.1f}" y="{top}" width="{w}" height="{bot - top}" rx="{w / 2:.1f}"/>'
        for cx, top, bot, w in BARS)
    fr = FRAME
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{X0} {Y0} {W} {H}" fill="none">\n'
           f'  <title>STM.audio</title>\n'
           f'  <rect x="{fr["x"]}" y="{fr["y"]}" width="{fr["w"]}" height="{fr["h"]}" rx="{fr["r"]}" '
           f'stroke="currentColor" stroke-width="{fr["stroke"]}"/>\n'
           f'  <g fill="currentColor">{bars}</g>\n'
           f'  <path fill="currentColor" stroke="currentColor" stroke-width="{TEXT_EMBOLDEN}" stroke-linejoin="round" '
           f'd="{text_d}"/>\n'
           f'</svg>\n')
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(svg, encoding="utf-8")
    print("yazıldı:", OUT, len(svg), "bayt")


if __name__ == "__main__":
    main()
