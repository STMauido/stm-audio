"""Gece kendini sınama: her gece ayarlanan saatte (varsayılan 04:30), hiçbir şey çalmıyorsa tools/selftest.py --no-ui --deep çalışır.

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


def _at():
    """Ayarlanan saat (settings nightly.time "SS:DD"); geçersizse 04:30."""
    try:
        h, m = (int(x) for x in str(settings_store.get("nightly").get("time", "04:30")).split(":"))
        if 0 <= h < 24 and 0 <= m < 60:
            return h, m
    except ValueError:
        pass
    return AT


def _next_run(now):
    h, m = _at()
    t = now.replace(hour=h, minute=m, second=0, microsecond=0)
    return t if t > now else t + timedelta(days=1)


def history():
    try:
        return json.loads(HISTORY.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def state():
    h = history()
    return {"enabled": settings_store.get("nightly").get("enabled", True), "running": _running, "time": "%02d:%02d" % _at(),
            "next": _next_run(datetime.now()).timestamp(), "history": h}


def _parse_line(line, group):
    """selftest çıktısının bir satırı -> (grup, kontrol ya da None). Kontrol: {ok: True/False/None (atlandı), name, detail, group}."""
    s = line.strip()
    if not s:
        return group, None
    if s[0].isdigit() and " " in s:
        return s.split(" ", 1)[1], None
    if s.startswith(("✓", "✗")):
        name, _, detail = s[2:].partition(" — ")
        return group, {"ok": s.startswith("✓"), "name": name.strip(), "detail": detail.strip(), "group": group}
    if s.startswith("atlandı:"):
        return group, {"ok": None, "name": group or "derin kontroller", "detail": s.split(":", 1)[1].strip(), "group": group}
    return group, None


def clear_history():
    """Geçmişi temizle (çalışırken olmaz); sorun bildirimi de kalkar."""
    if _running:
        return False
    try:
        HISTORY.unlink()
    except FileNotFoundError:
        pass
    notifications.remove_key(KEY)
    hub.publish("nightly", state())
    return True


async def run_once(manual=False):
    global _running
    if _running:
        return None
    _running = True
    hub.publish("nightly", state())
    t0 = time.time()
    try:
        proc = await asyncio.create_subprocess_exec(
            "nice", "-n", "19", str(ROOT / ".venv" / "bin" / "python"), "-u", str(ROOT / "tools" / "selftest.py"), "--no-ui", "--deep",
            cwd=str(ROOT), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        items, group = [], ""

        async def read():
            # her kontrol biter bitmez ekrana iletilir ("Şimdi kontrol et" penceresi canlı işaretler)
            nonlocal group
            while True:
                raw = await proc.stdout.readline()
                if not raw:
                    break
                group, it = _parse_line(raw.decode(errors="replace"), group)
                if it:
                    items.append(it)
                    hub.publish("nightly_progress", {"item": it, "index": len(items) - 1})
            return await proc.wait()
        try:
            code = await asyncio.wait_for(read(), 300)
        except asyncio.TimeoutError:
            proc.kill()
            items.append({"ok": False, "name": "zaman aşımı", "detail": "300 sn içinde bitmedi", "group": ""})
            code = 1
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
    """20 sn'de bir saate bakılır: ayarlanan dakikaya gelince (o gün daha çalışmadıysa) çalışır. Saat değiştirilince
    hemen geçerli olur; geçmiş bir saate alınırsa o gün çalışmaz (yarın o saatte)."""
    last_day = None
    while True:
        await asyncio.sleep(20)
        now = datetime.now()
        h, m = _at()
        if (now.hour, now.minute) != (h, m) or last_day == now.date():
            continue
        last_day = now.date()
        if settings_store.get("nightly").get("enabled", True):
            try:
                await run_once()
            except Exception as e:  # noqa: BLE001
                log.warning("gece kontrolü çalıştırılamadı: %s", e)
