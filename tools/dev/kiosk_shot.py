"""Kiosk ekranında JS çalıştırır ve ekran görüntüsü alır (gizli sekme yerine gerçek ekran).
Kullanım: kiosk_shot.py <çıktı.png | -> "<js>" [bekleme sn]   — JS'in dönüş değeri yazdırılır."""
import asyncio, base64, json, sys, urllib.request, websockets


async def main(out, js, wait):
    t = [x for x in json.loads(urllib.request.urlopen("http://127.0.0.1:9222/json").read()) if "kiosk=1" in x["url"]][0]
    async with websockets.connect(t["webSocketDebuggerUrl"], max_size=None) as ws:
        n = 0

        async def call(m, p=None):
            nonlocal n
            n += 1
            await ws.send(json.dumps({"id": n, "method": m, "params": p or {}}))
            while True:
                r = json.loads(await ws.recv())
                if r.get("id") == n:
                    return r
        r = await call("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True})
        v = r.get("result", {}).get("result", {}).get("value")
        if v not in (None, 1):
            print(v)
        if "exceptionDetails" in r.get("result", {}):
            print("JS HATA:", r["result"]["exceptionDetails"].get("exception", {}).get("description"))
        await asyncio.sleep(wait)
        if out != "-":
            s = await call("Page.captureScreenshot")
            open(out, "wb").write(base64.b64decode(s["result"]["data"]))

asyncio.run(main(sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 1.5))
