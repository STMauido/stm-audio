"""Kiosk bekçisi: ekrandaki arayüz çökerse, donarsa ya da yüklenemezse kendiliğinden toparlar.

scripts/kiosk.sh Chromium tamamen kapanınca yeniden açar; ama sayfa çökmesi ("Aw, Snap!"), sayfanın donması ya da arayüzün
yüklenememesi ("siteye ulaşılamıyor": ör. backend geç açıldı) durumunda Chromium'un ana süreci çalışmaya devam eder ve ekranda
hata sayfası kalırdı. Burada 15 sn'de bir (sorun görülünce 3 sn'de bir) sayfaya (DevTools, 127.0.0.1:9222) "orada mısın?" diye sorulur:
  - hata sayfası / yanlış adres -> arayüz yeniden açılır
  - yanıt yok ya da sayfa çökmüş (art arda 2 kez) -> sayfa yeniden yüklenir (çökme böyle düzelir, ~20 sn)
  - yine yanıt yoksa (donma: yeniden yükleme işe yaramaz) -> Chromium kapatılır, kiosk.sh yeniden açar (~60 sn)
  (adres boşsa sayfa yükleniyordur: hata sayfası sayılmaz)
Yalnız okur ve gerekince yeniler; arayüzün işleyişine karışmaz. Geliştirme araçlarının açtığı gizli sekmeler (?remote=1) yok sayılır.
"""
import asyncio
import json
import logging
import os
import signal
import time
import urllib.request

import websockets

import hub

log = logging.getLogger("kiosk")

CDP = "http://127.0.0.1:9222"
KIOSK_URL = "http://localhost:8000/?kiosk=1"
EVERY_S = 15
RECHECK_S = 3                 # bir sorun görülünce sonraki kontrol hemen (çökmüş ekran 45 sn değil ~20 sn kalsın)
ANSWER_S = 8                  # sayfa bu sürede yanıt vermezse "yanıt yok"
FAILS_TO_RELOAD = 2
RELOADS_TO_RESTART = 1        # donmuş sayfada yeniden yükleme işe yaramaz: bir deneme, olmazsa tarayıcı yeniden başlar
START_GRACE_S = 60            # backend açıldıktan sonra kiosk.sh'in Chromium'u açması için süre


class KioskGuard:
    def __init__(self):
        self.fails = 0
        self.reloads = 0
        self.last_action = None       # {"at", "what"} — Sistem sayfası / tanılama için

    @staticmethod
    def _targets():
        return json.loads(urllib.request.urlopen(CDP + "/json/list", timeout=3).read())

    @staticmethod
    def _pick(targets):
        """Kiosk sekmesi: ?kiosk=1 adresli sayfa; çökmüş / hata sayfasıysa adresi değişmiş olabilir — gizli test sekmeleri hariç."""
        pages = [t for t in targets if t.get("type") == "page" and "remote=1" not in t.get("url", "")]
        return next((t for t in pages if "kiosk=1" in t.get("url", "")), pages[0] if len(pages) == 1 else None)

    async def _cdp(self, ws_url, method, params=None, timeout=ANSWER_S):
        async with websockets.connect(ws_url, max_size=None, open_timeout=5) as ws:
            await ws.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
            end = time.monotonic() + timeout
            while True:
                left = end - time.monotonic()
                if left <= 0:
                    raise asyncio.TimeoutError
                msg = json.loads(await asyncio.wait_for(ws.recv(), left))
                if msg.get("id") == 1:
                    if "error" in msg:
                        raise RuntimeError(msg["error"].get("message", "CDP hatası"))
                    return msg.get("result", {})

    def _note(self, what):
        self.last_action = {"at": time.time(), "what": what}
        log.warning("%s", what)
        hub.publish("kiosk_guard", self.last_action)

    async def check(self):
        try:
            targets = await asyncio.to_thread(self._targets)
        except Exception:  # noqa: BLE001 — Chromium kapalı / açılıyor: kiosk.sh ilgilenir
            self.fails = 0
            return
        t = self._pick(targets)
        if not t or not t.get("webSocketDebuggerUrl"):
            return
        url = t.get("url", "")
        if url and (url.startswith("chrome-error://") or not url.startswith("http://localhost:8000/")):
            self._note(f"arayüz yüklenemedi ({url[:60]}): yeniden açılıyor")
            try:
                await self._cdp(t["webSocketDebuggerUrl"], "Page.navigate", {"url": KIOSK_URL})
            except Exception as e:  # noqa: BLE001
                log.warning("yeniden açılamadı: %s", e)
            return
        try:
            r = await self._cdp(t["webSocketDebuggerUrl"], "Runtime.evaluate", {"expression": "1+1", "returnByValue": True})
            if r.get("result", {}).get("value") != 2:
                raise RuntimeError("beklenmeyen yanıt")
            self.fails = 0
            self.reloads = 0
            return
        except Exception as e:  # noqa: BLE001 — yanıt yok ya da sayfa çökmüş
            self.fails += 1
            why = "yanıt yok" if isinstance(e, asyncio.TimeoutError) else str(e)[:80]
        if self.fails < FAILS_TO_RELOAD:
            return
        self.fails = 0
        if self.reloads < RELOADS_TO_RESTART:
            self.reloads += 1
            self._note(f"arayüz {why}: sayfa yeniden yükleniyor ({self.reloads}/{RELOADS_TO_RESTART})")
            try:
                await self._cdp(t["webSocketDebuggerUrl"], "Page.reload", {"ignoreCache": True})
            except Exception as e:  # noqa: BLE001
                log.warning("sayfa yenilenemedi: %s", e)
            return
        self.reloads = 0
        self._note("arayüz toparlanmadı: tarayıcı yeniden başlatılıyor")
        await asyncio.to_thread(self._kill_browser)

    async def rescue(self):
        """Alttan çekip bekleme hareketi (edge_gesture.py): sayfa yanıt vermiyorsa sıradaki kontrolü beklemeden yeniden
        yükle; yeniden yükleme de olmazsa tarayıcıyı yeniden başlat. Sayfa yanıt veriyorsa hiçbir şey yapmaz."""
        try:
            targets = await asyncio.to_thread(self._targets)
        except Exception:  # noqa: BLE001 — Chromium kapalı / açılıyor: kiosk.sh ilgilenir
            return
        t = self._pick(targets)
        if not t or not t.get("webSocketDebuggerUrl"):
            return
        try:
            r = await self._cdp(t["webSocketDebuggerUrl"], "Runtime.evaluate", {"expression": "1+1", "returnByValue": True}, timeout=2)
            if r.get("result", {}).get("value") == 2:
                return
        except Exception:  # noqa: BLE001
            pass
        self._note("alttan çekme: arayüz yanıt vermiyor, sayfa yeniden yükleniyor")
        try:
            await self._cdp(t["webSocketDebuggerUrl"], "Page.reload", {"ignoreCache": True}, timeout=4)
        except Exception:  # noqa: BLE001 — yenileme de yanıtsız: donmuş
            self._note("alttan çekme: sayfa yenilenemedi, tarayıcı yeniden başlatılıyor")
            await asyncio.to_thread(self._kill_browser)

    @staticmethod
    def _kill_browser():
        """Kiosk Chromium'unun ana sürecini kapat (kiosk.sh 2 sn sonra yeniden açar). Uygulama pencereleri (9223) dokunulmaz."""
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            try:
                with open(f"/proc/{pid}/cmdline", "rb") as f:
                    cmd = f.read().decode(errors="replace").replace("\0", " ")
            except OSError:
                continue
            if "chromium" in cmd.split(" ", 1)[0] and " --type=" not in cmd and "--remote-debugging-port=9222" in cmd:
                try:
                    os.kill(int(pid), signal.SIGTERM)
                except OSError:
                    pass

    async def run(self):
        await asyncio.sleep(START_GRACE_S)
        while True:
            try:
                await self.check()
            except Exception as e:  # noqa: BLE001
                log.warning("kiosk bekçisi: %s", e)
            await asyncio.sleep(RECHECK_S if self.fails else EVERY_S)
