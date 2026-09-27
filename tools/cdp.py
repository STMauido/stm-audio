#!/home/can/mediaplayer/.venv/bin/python
"""Kiosk Chromium'unda JS çalıştırır (CDP, localhost:9222). Kullanım: cdp.py '<js ifadesi>'"""
import asyncio, json, sys, urllib.request, websockets
async def main(expr):
    tabs = json.load(urllib.request.urlopen("http://127.0.0.1:9222/json"))
    ws_url = next(t["webSocketDebuggerUrl"] for t in tabs if t["type"] == "page" and "8000" in t["url"])
    async with websockets.connect(ws_url, max_size=None) as ws:
        await ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate",
            "params": {"expression": expr, "awaitPromise": True, "returnByValue": True}}))
        while True:
            r = json.loads(await ws.recv())
            if r.get("id") == 1:
                res = r.get("result", {})
                if "exceptionDetails" in res:
                    ex = res["exceptionDetails"]
                    print("JS HATASI:", ex.get("exception", {}).get("description") or ex.get("text")); return
                print(res.get("result", {}).get("value", res)); return
asyncio.run(main(sys.argv[1]))
