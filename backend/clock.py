"""Tarih & saat: internetten otomatik güncelleme (NTP), elle ayar, zaman dilimi (timedatectl, systemd-timedated).

Değişiklik izni: /etc/polkit-1/rules.d/53-mediahub-time.rules (kullanıcı kurar).
Saat / tarih biçimi (12-24 saat, GG.AA.YYYY ...) ekranla ilgili: data/settings.json "clock".
"""
import asyncio
import datetime
import re
from zoneinfo import ZoneInfo

# Ayarlar > Saat'teki zaman dilimleri (tasarımdakiler + yakın bölgeler)
ZONES = [
    ("Europe/Istanbul", "İstanbul"), ("Europe/London", "Londra"), ("Europe/Berlin", "Berlin"),
    ("Europe/Amsterdam", "Amsterdam"), ("Europe/Athens", "Atina"), ("Europe/Moscow", "Moskova"),
    ("Asia/Dubai", "Dubai"), ("America/New_York", "New York"),
]


class ClockError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


async def _timedatectl(*args):
    proc = await asyncio.create_subprocess_exec(
        "timedatectl", "--no-ask-password", *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    out, err = await asyncio.wait_for(proc.communicate(), 10)
    if proc.returncode != 0:
        msg = err.decode().strip()
        if "authentication" in msg.lower() or "access denied" in msg.lower():
            raise ClockError("Saat ayarlama izni yok (polkit kuralı kurulmalı)", 403)
        raise ClockError(msg or "timedatectl hatası", 500)
    return out.decode()


def _parse(text):
    return dict(line.split("=", 1) for line in text.splitlines() if "=" in line)


def _offset(tz):
    off = datetime.datetime.now(ZoneInfo(tz)).utcoffset()
    minutes = int(off.total_seconds() // 60)
    sign = "+" if minutes >= 0 else "-"
    h, m = divmod(abs(minutes), 60)
    return f"UTC{sign}{h}" + (f":{m:02d}" if m else "")


async def state():
    show = _parse(await _timedatectl("show"))
    try:
        sync = _parse(await _timedatectl("show-timesync"))
    except ClockError:
        sync = {}
    tz = show.get("Timezone", "")
    zones = [{"tz": z, "name": n, "offset": _offset(z)} for z, n in ZONES]
    if tz and tz not in [z for z, _ in ZONES]:
        zones.insert(0, {"tz": tz, "name": tz.split("/")[-1].replace("_", " "), "offset": _offset(tz)})
    return {
        "ntp": show.get("NTP") == "yes",
        "synced": show.get("NTPSynchronized") == "yes",
        "server": sync.get("ServerName") or None,
        "timezone": tz,
        "zones": zones,
        "rtc": bool(show.get("RTCTimeUSec")),
    }


async def set_ntp(on):
    await _timedatectl("set-ntp", "true" if on else "false")
    return await state()


async def set_timezone(tz):
    if tz not in [z for z, _ in ZONES]:
        raise ClockError("Bilinmeyen zaman dilimi")
    await _timedatectl("set-timezone", tz)
    return await state()


async def set_time(date, time):
    """Elle ayar (otomatik güncelleme kapalıyken): date 'YYYY-AA-GG', time 'SS:DD[:ss]'."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date or "") or not re.fullmatch(r"\d{2}:\d{2}(:\d{2})?", time or ""):
        raise ClockError("Geçersiz tarih / saat")
    if len(time) == 5:
        time += ":00"
    st = await state()
    if st["ntp"]:
        await _timedatectl("set-ntp", "false")      # otomatik güncelleme açıkken elle ayar yapılamaz
    await _timedatectl("set-time", f"{date} {time}")
    return await state()
