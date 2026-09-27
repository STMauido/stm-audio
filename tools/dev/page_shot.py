#!/usr/bin/env python3
"""Geliştirme: kiosk tarayıcısında görünmeyen bir sekmede arayüzü açar, JS çalıştırır, ekran görüntüsü alır.
Gerçek ekrana dokunmaz (ayrı sekme). Arka plan sekmesinde CSS geçişleri donabilir: gerekirse JS'te kapatın.

Kullanım:  page_shot.py çıktı.png "js" [bekleme_sn] [genişlik yükseklik] [yol]
  ör.  page_shot.py /tmp/a.png "showView('home'); 1" 3
       page_shot.py /tmp/m.png "1" 3 390 844 /m/          (telefon sayfası, mobil görünüm)
"""
import asyncio
import base64
import json
import sys
import urllib.request

import websockets


async def main(out, js, wait, w, h, path):
    v = json.loads(urllib.request.urlopen("http://127.0.0.1:9222/json/version").read())
    async with websockets.connect(v["webSocketDebuggerUrl"], max_size=None) as ws:
        n = [0]

        async def call(m, p=None, sid=None):
            n[0] += 1
            msg = {"id": n[0], "method": m, "params": p or {}}
            if sid:
                msg["sessionId"] = sid
            await ws.send(json.dumps(msg))
            while True:
                r = json.loads(await ws.recv())
                if r.get("id") == n[0]:
                    return r

        tid = (await call("Target.createTarget", {"url": "about:blank", "background": True}))["result"]["targetId"]
        try:
            sid = (await call("Target.attachToTarget", {"targetId": tid, "flatten": True}))["result"]["sessionId"]
            await call("Emulation.setDeviceMetricsOverride",
                       {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": path.startswith("/m")}, sid)
            await call("Page.navigate", {"url": "http://127.0.0.1:8000" + path}, sid)
            await asyncio.sleep(4)
            r = await call("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True}, sid)
            val = r.get("result", {}).get("result", {}).get("value")
            if val not in (None, 1):
                print(val)
            await asyncio.sleep(wait)
            shot = await call("Page.captureScreenshot", {}, sid)
            with open(out, "wb") as f:
                f.write(base64.b64decode(shot["result"]["data"]))
        finally:
            await call("Target.closeTarget", {"targetId": tid})     # sekme açık kalmasın


if __name__ == "__main__":
    a = sys.argv
    asyncio.run(main(a[1], a[2], float(a[3]) if len(a) > 3 else 2.5,
                     int(a[4]) if len(a) > 4 else 1280, int(a[5]) if len(a) > 5 else 720, a[6] if len(a) > 6 else "/"))
