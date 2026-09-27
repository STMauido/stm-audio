#!/usr/bin/env python3
"""Geliştirme: kiosk tarayıcısında görünmeyen bir sekmede URL açıp ekran görüntüsü alır.
Kullanım: bg_shot.py URL çıktı.png [genişlik yükseklik]"""
import asyncio, base64, json, sys, urllib.request
import websockets
async def call(ws, i, m, p=None, sid=None):
    msg = {"id": i, "method": m, "params": p or {}}
    if sid: msg["sessionId"] = sid
    await ws.send(json.dumps(msg))
    while True:
        r = json.loads(await ws.recv())
        if r.get("id") == i: return r
async def main(url, out, w, h):
    v = json.loads(urllib.request.urlopen("http://127.0.0.1:9222/json/version").read())
    async with websockets.connect(v["webSocketDebuggerUrl"], max_size=None) as ws:
        t = await call(ws, 1, "Target.createTarget", {"url": "about:blank", "background": True})
        tid = t["result"]["targetId"]
        sid = (await call(ws, 2, "Target.attachToTarget", {"targetId": tid, "flatten": True}))["result"]["sessionId"]
        await call(ws, 3, "Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": False}, sid)
        await call(ws, 4, "Page.navigate", {"url": url}, sid)
        await asyncio.sleep(2)
        r = await call(ws, 5, "Page.captureScreenshot", {"captureBeyondViewport": True}, sid)
        open(out, "wb").write(base64.b64decode(r["result"]["data"]))
        await call(ws, 6, "Target.closeTarget", {"targetId": tid})
a = sys.argv
asyncio.run(main(a[1], a[2], int(a[3]) if len(a) > 3 else 1280, int(a[4]) if len(a) > 4 else 720))
