#!/usr/bin/env python3
"""Açılış ekranı görselleri: STM.audio logosu (SVG -> saydam PNG, kiosk tarayıcısında çizdirilir),
ince yükleme çubuğu ve arayüz gelene kadar arkada duran tam ekran görsel.
Çıktı: config/plymouth/stm-audio/{logo.png, bar-bg.png, bar-fg.png}, frontend/icons/brand/splash-1280x720.png
Kullanım: .venv/bin/python tools/make_splash.py   (kiosk tarayıcısı açık olmalı: CDP 9222)"""
import asyncio, base64, io, json, urllib.request
from pathlib import Path
import websockets
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
THEME = ROOT / "config" / "plymouth" / "stm-audio"
SVG = ROOT / "frontend" / "icons" / "brand" / "stm-audio-boot.svg"   # animasyonlu logo (arayüz açılışında canlı oynar)
LOGO_W = 420                        # mantıksal (yatay 1280x720) ekranda logo kutusu (kart ~%83'ü)
FREEZE_MS = 2950                    # animasyonun "bitmiş" anı: kart, çerçeve, çubuklar ve yazı tam görünür
BAR_W, BAR_H = 360, 5
LOGO_CY, BAR_CY = 300, 580          # dikey merkezler (plymouth betiği ve app/boot-intro.js ile aynı olmalı)


async def render_logo(width):
    svg = SVG.read_text()
    html = ('<html><body style="margin:0;background:transparent"><style>#l svg{width:100%%;height:auto;display:block}</style>'
            '<div id=l style="width:%dpx;color:#fff">%s</div></body></html>' % (width, svg))
    v = json.loads(urllib.request.urlopen("http://127.0.0.1:9222/json/version").read())
    async with websockets.connect(v["webSocketDebuggerUrl"], max_size=None) as ws:
        n = 0
        async def call(m, p=None, sid=None):
            nonlocal n; n += 1
            msg = {"id": n, "method": m, "params": p or {}}
            if sid: msg["sessionId"] = sid
            await ws.send(json.dumps(msg))
            while True:
                r = json.loads(await ws.recv())
                if r.get("id") == n: return r
        tid = (await call("Target.createTarget", {"url": "about:blank", "background": True}))["result"]["targetId"]
        sid = (await call("Target.attachToTarget", {"targetId": tid, "flatten": True}))["result"]["sessionId"]
        await call("Emulation.setDefaultBackgroundColorOverride", {"color": {"r": 0, "g": 0, "b": 0, "a": 0}}, sid)
        await call("Page.navigate", {"url": "data:text/html;base64," + base64.b64encode(html.encode()).decode()}, sid)
        await asyncio.sleep(1)
        # sabit resim için animasyonu "bitmiş" anında dondur (yazı ve çubuklar tam görünür)
        await call("Runtime.evaluate", {"expression": "document.getAnimations().forEach(a => { a.pause(); a.currentTime = %d; }); 1"
                                        % FREEZE_MS}, sid)
        await asyncio.sleep(0.3)
        box = (await call("Runtime.evaluate", {"expression": "JSON.stringify(document.getElementById('l').getBoundingClientRect())",
                                              "returnByValue": True}, sid))["result"]["result"]["value"]
        b = json.loads(box)
        r = await call("Page.captureScreenshot", {"format": "png", "clip": {"x": b["x"], "y": b["y"], "width": b["width"],
                                                                         "height": b["height"], "scale": 1}}, sid)
        await call("Target.closeTarget", {"targetId": tid})
    return Image.open(io.BytesIO(base64.b64decode(r["result"]["data"]))).convert("RGBA")


def bar(color):
    im = Image.new("RGBA", (BAR_W, BAR_H), (0, 0, 0, 0))
    ImageDraw.Draw(im).rounded_rectangle((0, 0, BAR_W - 1, BAR_H - 1), radius=BAR_H // 2, fill=color)
    return im


def main():
    THEME.mkdir(parents=True, exist_ok=True)
    logo = asyncio.run(render_logo(LOGO_W))
    logo.save(THEME / "logo.png")
    bar((255, 255, 255, 46)).save(THEME / "bar-bg.png")
    bar((255, 255, 255, 235)).save(THEME / "bar-fg.png")
    # arayüz açılana kadar (labwc arka planı): aynı yerde logo ve dolu çubuk (açılış ekranından kesintisiz geçiş)
    full = Image.new("RGB", (1280, 720), (0, 0, 0))
    full.paste(logo, ((1280 - logo.width) // 2, LOGO_CY - logo.height // 2), logo)
    for b in (bar((255, 255, 255, 46)), bar((255, 255, 255, 235))):
        full.paste(b, ((1280 - BAR_W) // 2, BAR_CY - BAR_H // 2), b)
    full.save(ROOT / "frontend" / "icons" / "brand" / "splash-1280x720.png")
    print("logo", logo.size, "-> ", THEME)


if __name__ == "__main__":
    main()
