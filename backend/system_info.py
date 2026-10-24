"""Sistem bilgileri: sıcaklık, yavaşlatma (throttling), işlemci, RAM, depolama, çalışma süresi,
donanım (ses kartı, Bluetooth, NVMe), güncellemeler ve güç (yeniden başlat / kapat)."""
import asyncio
import glob
from pathlib import Path
import os
import re
import platform
import shutil
import socket
import subprocess
import time

# vcgencmd get_throttled bitleri
THROTTLE_NOW = {0: "undervoltage", 1: "freq_capped", 2: "throttled", 3: "soft_temp_limit"}
THROTTLE_PAST = {16: "undervoltage", 17: "freq_capped", 18: "throttled", 19: "soft_temp_limit"}

_last_cpu = None  # (idle, total) - işlemci yüzdesi iki okuma arasındaki farktan hesaplanır


def _read(path):
    with open(path) as f:
        return f.read()


def cpu_temp_c():
    return int(_read("/sys/class/thermal/thermal_zone0/temp")) / 1000


def throttled():
    try:
        out = subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, text=True, timeout=2).stdout
        value = int(out.strip().split("=")[1], 16)
    except (OSError, ValueError, IndexError, subprocess.TimeoutExpired):
        return None
    return {
        "raw": hex(value),
        "now": [name for bit, name in THROTTLE_NOW.items() if value & (1 << bit)],
        "since_boot": [name for bit, name in THROTTLE_PAST.items() if value & (1 << bit)],
    }


def cpu_percent():
    global _last_cpu
    fields = [int(x) for x in _read("/proc/stat").split("\n", 1)[0].split()[1:]]
    idle, total = fields[3] + fields[4], sum(fields)
    prev, _last_cpu = _last_cpu, (idle, total)
    if prev is None or total == prev[1]:
        return None
    return round(100 * (1 - (idle - prev[0]) / (total - prev[1])), 1)


def cpu_freq_mhz():
    try:
        return int(_read("/sys/devices/system/cpu/cpu0/cpufreq/scaling_cur_freq")) // 1000
    except OSError:
        return None


def memory():
    info = {}
    for line in _read("/proc/meminfo").splitlines():
        key, val = line.split(":", 1)
        info[key] = int(val.split()[0]) * 1024
    total = info["MemTotal"]
    return {"total": total, "used": total - info["MemAvailable"]}


def storage():
    du = shutil.disk_usage("/")
    return {"total": du.total, "used": du.used}


def uptime_s():
    return int(float(_read("/proc/uptime").split()[0]))


def os_name():
    for line in _read("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip('"')
    return platform.system()


def _app_version():
    """Uygulama sürümü: depodaki VERSION dosyası (GitHub güncellemesiyle değişir)."""
    try:
        return (Path(__file__).resolve().parent.parent / "VERSION").read_text().strip() or "0.0.0"
    except OSError:
        return "0.0.0"


APP_VERSION = _app_version()
_power_task = None


def audio_device():
    try:
        product = _read("/proc/device-tree/hat/product").strip("\x00 \n")
    except OSError:
        product = ""
    if "DAC Pro" in product:
        return "DAC Pro (PCM5242)"
    return product or None


def bluetooth():
    return "Dahili" if glob.glob("/sys/class/bluetooth/hci*") else "Yok"


def storage_kind():
    return "eMMC" if os.path.exists("/sys/block/mmcblk0boot0") else "SD Kart"


def nvme_present():
    return bool(glob.glob("/sys/block/nvme*"))


def _login1(method):
    """login1 izni: yes / challenge (şifre ister) / no."""
    try:
        out = subprocess.run(["busctl", "call", "org.freedesktop.login1", "/org/freedesktop/login1",
                              "org.freedesktop.login1.Manager", method],
                             capture_output=True, text=True, timeout=3).stdout
        return out.split('"')[1]
    except (OSError, IndexError, subprocess.TimeoutExpired):
        return "unknown"


def power_permissions():
    return {"reboot": _login1("CanReboot"), "poweroff": _login1("CanPowerOff")}


def updates():
    """Güncellenebilir paketler (apt'nin son indirdiği listeye göre; yetki gerektirmez)."""
    out = subprocess.run(["apt-get", "-s", "-o", "Debug::NoLocking=1", "upgrade"],
                         capture_output=True, text=True, timeout=60).stdout
    packages = re.findall(r"^Inst (\S+)", out, re.M)
    lists = glob.glob("/var/lib/apt/lists/*_Packages*") or glob.glob("/var/lib/apt/lists/*")
    checked = max((os.path.getmtime(f) for f in lists), default=None)
    return {"count": len(packages), "packages": packages, "lists_updated": int(checked) if checked else None}


async def power(action):
    """Yeniden başlat / kapat. Yanıt ekrana ulaşsın diye kısa gecikmeyle çalıştırılır."""
    cmd = {"reboot": "reboot", "poweroff": "poweroff"}[action]
    perm = _login1("CanReboot" if action == "reboot" else "CanPowerOff")
    if perm != "yes":
        return {"ok": False, "permission": perm}

    async def later():
        await asyncio.sleep(0.8)
        subprocess.run(["systemctl", "--no-ask-password", cmd], timeout=10)

    global _power_task
    _power_task = asyncio.create_task(later())   # referans tutulmazsa görev silinebilir
    return {"ok": True}


def snapshot():
    return {
        "time": int(time.time()),
        "temp_c": round(cpu_temp_c(), 1),
        "throttled": throttled(),
        "cpu_percent": cpu_percent(),
        "cpu_freq_mhz": cpu_freq_mhz(),
        "load": os.getloadavg()[0],
        "memory": memory(),
        "storage": storage(),
        "uptime_s": uptime_s(),
        "hostname": socket.gethostname(),
        "os": os_name(),
        "kernel": platform.release(),
        "python": platform.python_version(),
        "app_version": _app_version(),          # her seferinde dosyadan: yalnız arayüz güncellense de doğru sürüm
        "audio_device": audio_device(),
        "bluetooth": bluetooth(),
        "storage_kind": storage_kind(),
        "nvme": nvme_present(),
    }
