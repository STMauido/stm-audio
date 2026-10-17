"""Gece kendini sınama: her gece 04:30'da, hiçbir şey çalmıyorsa tools/selftest.py --no-ui --deep çalışır.

Sınanan: arka uç uç noktaları, ayar kaydı, bozuk dosyadan kurtarma, ses yolu (seçili çıkışla uyumlu mu), ses düğmesi
donanıma ulaşıyor mu, radyo gerçekten çalıyor mu (sessizde: hoparlörden ses çıkmaz). Bir şey çalıyorsa derin bölüm atlanır.
Ayar: settings "nightly".enabled (Genel Ayarlar > Bakım). Her çalıştırma data/nightly_history.json'a yazılır (son 30);
başarısızsa bildirim panelinde "Gece kontrolünde sorun bulundu" çıkar. "Şimdi kontrol et" ile elle de çalıştırılır.
En düşük öncelikte çalışır (~15 sn).
"""
import asyncio
import json
import logging
import time
from datetime import datetime, timedelta
from pathlib import Path

import hub
import notifications
import settings_store

log = logging.getLogger("nightly")

ROOT = Path(__file__).resolve().parent.parent
HISTORY = ROOT / "data" / "nightly_history.json"
AT = (4, 30)
KEEP = 30
KEY = "nightly_check"
_running = False


def _next_run(now):
    t = now.replace(hour=AT[0], minute=AT[1], second=0, microsecond=0)
    return t if t > now else t + timedelta(days=1)


def history():
    try:
        return json.loads(HISTORY.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def state():
    h = history()
    return {"enabled": settings_store.get("nightly").get("enabled", True), "running": _running,
            "next": _next_run(datetime.now()).timestamp(), "history": h}


def _parse(text):
    """selftest çıktısı -> kontrol listesi [{ok: True/False/None (atlandı), name, detail, group}]."""
    items, group = [], ""
    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        if s[0].isdigit() and " " in s:
            group = s.split(" ", 1)[1]
            continue
        if s.startswith(("✓", "✗")):
            name, _, detail = s[2:].partition(" — ")
            items.append({"ok": s.startswith("✓"), "name": name.strip(), "detail": detail.strip(), "group": group})
        elif s.startswith("atlandı:"):
            items.append({"ok": None, "name": group or "derin kontroller", "detail": s.split(":", 1)[1].strip(), "group": group})
    return items


async def run_once(manual=False):
    global _running
    if _running:
        return None
    _running = True
    hub.publish("nightly", state())
    t0 = time.time()
    try:
        proc = await asyncio.create_subprocess_exec(
            "nice", "-n", "19", str(ROOT / ".venv" / "bin" / "python"), str(ROOT / "tools" / "selftest.py"), "--no-ui", "--deep",
            cwd=str(ROOT), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        try:
            out, _ = await asyncio.wait_for(proc.communicate(), 300)
            code = proc.returncode
        except asyncio.TimeoutError:
            proc.kill()
            out, code = "✗ zaman aşımı — 300 sn içinde bitmedi".encode(), 1
        items = _parse(out.decode(errors="replace"))
        ok = code == 0
        entry = {"time": t0, "seconds": round(time.time() - t0), "ok": ok, "manual": manual,
                 "passed": sum(1 for i in items if i["ok"] is True), "total": sum(1 for i in items if i["ok"] is not None),
                 "skipped": any(i["ok"] is None for i in items), "items": items}
        h = [entry] + history()
        tmp = HISTORY.with_suffix(".tmp")
        tmp.write_text(json.dumps(h[:KEEP], ensure_ascii=False), encoding="utf-8")
        tmp.replace(HISTORY)
        if ok:
            log.info("gece kontrolü geçti (%d/%d)", entry["passed"], entry["total"])
            notifications.remove_key(KEY)
        else:
            failed = "; ".join(i["name"] for i in items if i["ok"] is False)
            log.warning("gece kontrolünde sorun: %s", failed[:300])
            notifications.add("warning", "Gece kontrolünde sorun bulundu", failed[:400] or "Ayrıntı: Genel Ayarlar > Bakım",
                              key=KEY, action="maintenance")
        return entry
    finally:
        _running = False
        hub.publish("nightly", state())


async def loop():
    while True:
        wait = (_next_run(datetime.now()) - datetime.now()).total_seconds()
        await asyncio.sleep(max(60, wait))
        if settings_store.get("nightly").get("enabled", True):
            try:
                await run_once()
            except Exception as e:  # noqa: BLE001
                log.warning("gece kontrolü çalıştırılamadı: %s", e)
        await asyncio.sleep(120)
