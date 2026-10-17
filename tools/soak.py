#!/usr/bin/env python3
"""Uzun süreli çalışma (dayanıklılık) testi: dakikada bir ölçüm alır, sonunda özet çıkarır.

  .venv/bin/python tools/soak.py start [saat]     arka planda başlat (varsayılan 72 saat; kendi kapsamında, backend'den bağımsız)
  .venv/bin/python tools/soak.py status           çalışıyor mu, kaç ölçüm alındı
  .venv/bin/python tools/soak.py stop             durdur
  .venv/bin/python tools/soak.py report           özet: sıcaklık, kısılma, bellek eğilimi (sızıntı), yeniden başlamalar, hatalar

Ölçümler: data/soak/soak.csv (her başlatmada yenisi; eskisi soak-<tarih>.csv olarak saklanır).
Ölçülenler: sıcaklık, işlemci kısılması (vcgencmd), işlemci yükü, boş bellek / takas, arka uç / Chromium / MPD / uygulama
penceresi belleği, arka ucun yeniden başlaması, arka uç uyarı / hata sayısı, kiosk bekçisi müdahaleleri, radyo durumu, disk boşluğu.
Yükü: dakikada bir birkaç dosya okuması ve tek bir yerel istek.
"""
import csv
import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "data" / "soak"
CSV = DIR / "soak.csv"
UNIT = "mh-soak"
EVERY_S = int(os.environ.get("SOAK_EVERY", "60"))   # deneme için kısaltılabilir
FIELDS = ["time", "temp_c", "throttled", "throttled_now", "load1", "cpu_pct", "mem_avail_mb", "swap_used_mb",
          "backend_mb", "chromium_mb", "webapp_mb", "mpd_mb", "backend_pid", "backend_restart", "warnings", "errors",
          "kiosk_actions", "radio", "disk_free_gb"]


# ---------------------------------------------------------------- ölçüm
def _read(path, default=""):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return default


def _cpu_times():
    f = _read("/proc/stat").splitlines()[0].split()[1:]
    vals = list(map(int, f))
    idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
    return sum(vals), idle


def _meminfo():
    out = {}
    for line in _read("/proc/meminfo").splitlines():
        k, v = line.split(":", 1)
        out[k] = int(v.split()[0]) // 1024
    return out


def _procs():
    """Süreçlerin bellek kullanımı (MB, RSS) gruplara göre."""
    groups = {"backend": 0, "chromium": 0, "webapp": 0, "mpd": 0}
    backend_pid = None
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            cmd = Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace").replace("\0", " ")
            rss = next((int(l.split()[1]) for l in Path(f"/proc/{pid}/status").read_text().splitlines() if l.startswith("VmRSS:")), 0)
        except (OSError, ValueError, StopIteration):
            continue
        if "uvicorn main:app" in cmd:
            groups["backend"] += rss
            backend_pid = int(pid)
        elif "chromium" in cmd.split(" ", 1)[0]:
            groups["webapp" if "/data/webapps/" in cmd else "chromium"] += rss
        elif cmd.startswith("/usr/bin/mpd"):
            groups["mpd"] += rss
    return {k: v // 1024 for k, v in groups.items()}, backend_pid


def _journal_counts(since):
    """Arka uç kayıtlarındaki uyarı / hata sayısı ve kiosk bekçisi müdahaleleri (son ölçümden beri)."""
    try:
        out = subprocess.run(["journalctl", "-u", "mediahub-backend", "--since", f"@{int(since)}", "--no-pager", "-o", "cat"],
                             capture_output=True, text=True, timeout=20).stdout.splitlines()
    except (OSError, subprocess.TimeoutExpired):
        return 0, 0, 0
    warns = sum(1 for l in out if l.startswith("WARNING"))
    errs = sum(1 for l in out if l.startswith(("ERROR", "CRITICAL")) or l.startswith("Traceback"))
    kiosk = sum(1 for l in out if l.startswith("WARNING kiosk"))
    return warns, errs, kiosk


def _throttled():
    try:
        v = subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, text=True, timeout=5).stdout.strip().split("=")[-1]
        return int(v, 16)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return -1


def _radio():
    try:
        d = json.loads(urllib.request.urlopen("http://127.0.0.1:8000/api/radio", timeout=5).read())["state"]
        return d.get("state") or "?"
    except Exception:  # noqa: BLE001
        return "erişilemedi"


def run(hours):
    DIR.mkdir(parents=True, exist_ok=True)
    if CSV.exists() and CSV.stat().st_size > 200:
        CSV.rename(DIR / f"soak-{datetime.fromtimestamp(CSV.stat().st_mtime):%Y%m%d-%H%M}.csv")
    end = time.time() + hours * 3600
    last_pid, last_t = None, time.time()
    total, idle = _cpu_times()
    with CSV.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        f.flush()
        while time.time() < end:
            time.sleep(EVERY_S)
            now = time.time()
            t2, i2 = _cpu_times()
            cpu = 100 * (1 - (i2 - idle) / max(1, t2 - total))
            total, idle = t2, i2
            mem = _meminfo()
            groups, bpid = _procs()
            thr = _throttled()
            warns, errs, kiosk = _journal_counts(last_t)
            st = os.statvfs("/")
            w.writerow({
                "time": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "temp_c": round(int(_read("/sys/class/thermal/thermal_zone0/temp", "0")) / 1000, 1),
                "throttled": hex(thr) if thr >= 0 else "?", "throttled_now": int(thr >= 0 and bool(thr & 0xF)),
                "load1": _read("/proc/loadavg").split()[0], "cpu_pct": round(cpu, 1),
                "mem_avail_mb": mem.get("MemAvailable", 0), "swap_used_mb": mem.get("SwapTotal", 0) - mem.get("SwapFree", 0),
                "backend_mb": groups["backend"], "chromium_mb": groups["chromium"], "webapp_mb": groups["webapp"], "mpd_mb": groups["mpd"],
                "backend_pid": bpid or 0, "backend_restart": int(last_pid is not None and bpid != last_pid),
                "warnings": warns, "errors": errs, "kiosk_actions": kiosk, "radio": _radio(),
                "disk_free_gb": round(st.f_bavail * st.f_frsize / 1e9, 1),
            })
            f.flush()
            last_pid, last_t = bpid, now


# ---------------------------------------------------------------- rapor
def _slope_per_hour(xs, ys):
    """En küçük kareler eğimi (birim / saat)."""
    n = len(xs)
    if n < 3:
        return 0.0
    mx, my = sum(xs) / n, sum(ys) / n
    den = sum((x - mx) ** 2 for x in xs)
    return 0.0 if den == 0 else sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den


def report():
    if not CSV.exists():
        print("Henüz ölçüm yok (tools/soak.py start)")
        return
    rows = list(csv.DictReader(CSV.open()))
    if not rows:
        print("Henüz ölçüm yok (ilk ölçüm başlatmadan 1 dk sonra)")
        return
    t = [datetime.strptime(r["time"], "%Y-%m-%d %H:%M:%S").timestamp() / 3600 for r in rows]
    hrs = t[-1] - t[0]
    num = lambda k: [float(r[k]) for r in rows]
    temp = num("temp_c")
    print(f"Uzun çalışma testi: {rows[0]['time']} -> {rows[-1]['time']}  ({hrs:.1f} saat, {len(rows)} ölçüm)\n")
    print(f"Sıcaklık        en düşük {min(temp):.1f} °C · ortalama {sum(temp) / len(temp):.1f} °C · en yüksek {max(temp):.1f} °C")
    thr_now = sum(int(r["throttled_now"]) for r in rows)
    print(f"Kısılma         {thr_now} ölçümde etkin" + (" — DİKKAT" if thr_now else " (yok)") + f" · son bayraklar {rows[-1]['throttled']}")
    cpu = num("cpu_pct")
    print(f"İşlemci         ortalama %{sum(cpu) / len(cpu):.0f} · en yüksek %{max(cpu):.0f}")
    print(f"Disk boş        {rows[0]['disk_free_gb']} GB -> {rows[-1]['disk_free_gb']} GB")
    print("\nBellek (MB)      başta   sonda   en yüksek   eğilim")
    for key, name in (("mem_avail_mb", "Boş bellek"), ("backend_mb", "Arka uç"), ("chromium_mb", "Kiosk tarayıcı"),
                      ("webapp_mb", "Uygulama pen."), ("mpd_mb", "MPD"), ("swap_used_mb", "Takas")):
        v = num(key)
        s = _slope_per_hour(t, v)
        flag = ""
        if key != "mem_avail_mb" and key != "swap_used_mb" and hrs >= 6 and s > 5:
            flag = "  <- sürekli büyüyor (sızıntı olabilir)"
        if key == "mem_avail_mb" and hrs >= 6 and s < -10:
            flag = "  <- boş bellek sürekli azalıyor"
        print(f"  {name:<14} {v[0]:>6.0f}  {v[-1]:>6.0f}  {max(v):>9.0f}   {s:+.1f}/saat{flag}")
    restarts = sum(int(r["backend_restart"]) for r in rows)
    print(f"\nArka uç yeniden başlaması   {restarts}")
    print(f"Arka uç uyarı / hata        {sum(int(r['warnings']) for r in rows)} uyarı · {sum(int(r['errors']) for r in rows)} hata")
    print(f"Kiosk bekçisi müdahalesi     {sum(int(r['kiosk_actions']) for r in rows)}")
    radio = {}
    for r in rows:
        radio[r["radio"]] = radio.get(r["radio"], 0) + 1
    print("Radyo durumu                 " + ", ".join(f"{k} {v * 100 // len(rows)}%" for k, v in sorted(radio.items(), key=lambda x: -x[1])))


# ---------------------------------------------------------------- başlat / durdur
def _systemd(*args):
    env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", DBUS_SESSION_BUS_ADDRESS=f"unix:path=/run/user/{os.getuid()}/bus")
    return subprocess.run(["systemctl", "--user", *args], capture_output=True, text=True, env=env)


def start(hours):
    if _systemd("is-active", UNIT).stdout.strip() == "active":
        print("Test zaten çalışıyor (tools/soak.py status)")
        return
    env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", DBUS_SESSION_BUS_ADDRESS=f"unix:path=/run/user/{os.getuid()}/bus")
    extra = ["-E", f"SOAK_EVERY={os.environ['SOAK_EVERY']}"] if os.environ.get("SOAK_EVERY") else []   # systemd ortamı aktarmaz
    p = subprocess.run(["systemd-run", "--user", f"--unit={UNIT}", "--collect", "--quiet", "-p", "Nice=10", *extra,
                        sys.executable, str(Path(__file__).resolve()), "run", str(hours)], capture_output=True, text=True, env=env)
    if p.returncode != 0:
        print("Başlatılamadı:", p.stderr.strip())
        return
    print(f"Uzun çalışma testi başladı: {hours} saat, {EVERY_S} sn'de bir ölçüm -> {CSV}")
    print("Durum: tools/soak.py status · Özet: tools/soak.py report · Durdur: tools/soak.py stop")


def status():
    active = _systemd("is-active", UNIT).stdout.strip() == "active"
    n = max(0, sum(1 for _ in CSV.open()) - 1) if CSV.exists() else 0
    print(f"Test {'çalışıyor' if active else 'çalışmıyor'} · {n} ölçüm ({n / 60:.1f} saat)")


def stop():
    _systemd("stop", UNIT)
    print("Test durduruldu (ölçümler duruyor: tools/soak.py report)")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "status"
    if cmd == "run":
        run(float(sys.argv[2]) if len(sys.argv) > 2 else 72)
    elif cmd == "start":
        start(float(sys.argv[2]) if len(sys.argv) > 2 else 72)
    elif cmd == "stop":
        stop()
    elif cmd == "report":
        report()
    else:
        status()
