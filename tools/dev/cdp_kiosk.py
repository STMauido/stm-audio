#!/usr/bin/env python3
"""Geliştirme: kiosk sayfasında (CDP 9222) sırayla komut çalıştırır.
Argümanlar: JS ifadesi | "sleep:sn" | "shot:dosya.png" | "raw:Method {json}" """
import asyncio, base64, json, sys, urllib.request
import websockets
tabs = json.loads(urllib.request.urlopen("http://127.0.0.1:9222/json").read())
pages = [t for t in tabs if t["type"] == "page" and not t["url"].startswith("chrome")]
url = next((t for t in pages if "kiosk=1" in t["url"]), pages[0])["webSocketDebuggerUrl"]  # kiosk sekmesi öncelikli (artık test sekmesi kalmış olabilir)
async def call(ws, i, m, p=None):
    await ws.send(json.dumps({"id": i, "method": m, "params": p or {}}))
    while True:
        r = json.loads(await ws.recv())
        if r.get("id") == i:
            return r
async def main():
    async with websockets.connect(url, max_size=None) as ws:
        for n, cmd in enumerate(sys.argv[1:], 1):
            if cmd.startswith("shot:"):
                r = await call(ws, n, "Page.captureScreenshot")
                open(cmd[5:], "wb").write(base64.b64decode(r["result"]["data"])); print("shot")
            elif cmd.startswith("sleep:"):
                await asyncio.sleep(float(cmd[6:]))
            elif cmd.startswith("raw:"):
                m, p = cmd[4:].split(" ", 1); await call(ws, n, m, json.loads(p))
            else:
                r = await call(ws, n, "Runtime.evaluate", {"expression": cmd, "returnByValue": True, "awaitPromise": True})
                print(json.dumps(r.get("result", {}).get("result", {}).get("value", r), ensure_ascii=False)[:3000])
asyncio.run(main())
