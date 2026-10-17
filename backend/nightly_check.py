"""Gece kendini sınama: her gece 04:30'da, hiçbir şey çalmıyorsa tools/selftest.py --no-ui --deep çalışır.

Sınanan: arka uç uç noktaları, ayar kaydı, bozuk dosyadan kurtarma, ses yolu (seçili çıkışla uyumlu mu), ses düğmesi
donanıma ulaşıyor mu, radyo gerçekten çalıyor mu (sessizde: hoparlörden ses çıkmaz). Bir şey çalıyorsa derin bölüm atlanır.
Başarısız olursa bildirim panelinde "Gece kontrolünde sorun bulundu" çıkar (ayrıntı: data/nightly_check.txt).
Sorun yoksa sessiz kalır; önceki sorun bildirimi kaldırılır. En düşük öncelikte çalışır (~15 sn).
"""
import asyncio
import logging
import time
from datetime import datetime, timedelta
from pathlib import Path

import notifications

log = logging.getLogger("nightly")

ROOT = Path(__file__).resolve().parent.parent
REPORT = ROOT / "data" / "nightly_check.txt"
AT = (4, 30)
KEY = "nightly_check"


def _next_run(now):
    t = now.replace(hour=AT[0], minute=AT[1], second=0, microsecond=0)
    return t if t > now else t + timedelta(days=1)


async def run_once():
    proc = await asyncio.create_subprocess_exec(
        "nice", "-n", "19", str(ROOT / ".venv" / "bin" / "python"), str(ROOT / "tools" / "selftest.py"), "--no-ui", "--deep",
        cwd=str(ROOT), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    try:
        out, _ = await asyncio.wait_for(proc.communicate(), 300)
    except asyncio.TimeoutError:
        proc.kill()
        out = b"zaman asimi (300 sn)"
    text = out.decode(errors="replace")
    REPORT.write_text(f"{datetime.now():%Y-%m-%d %H:%M}\n\n{text}", encoding="utf-8")
    failed = [l.strip()[2:] for l in text.splitlines() if l.strip().startswith("✗")]
    if proc.returncode == 0:
        log.info("gece kontrolü geçti")
        notifications.remove_key(KEY)
    else:
        log.warning("gece kontrolünde sorun: %s", "; ".join(failed)[:300])
        notifications.add("warning", "Gece kontrolünde sorun bulundu",
                          "; ".join(failed)[:400] or "Ayrıntı: data/nightly_check.txt", key=KEY)
    return proc.returncode == 0


async def loop():
    while True:
        wait = (_next_run(datetime.now()) - datetime.now()).total_seconds()
        await asyncio.sleep(max(60, wait))
        try:
            await run_once()
        except Exception as e:  # noqa: BLE001
            log.warning("gece kontrolü çalıştırılamadı: %s", e)
        await asyncio.sleep(120)
