"""ESP32 kumandanın yazılım güncellemesi (OTA): yayınlanan firmware.bin burada saklanır, kumanda buradan indirir.

Sürüm dosyanın içinden okunur: kumanda yazılımı "STMFW:<sürüm>" işaretini taşır (config.h REMOTE_FW_VERSION).
Böylece dosya ister bu cihazda derlenip komutla, ister bilgisayarda derlenip web'den yüklensin, sürüm hep doğru olur.
"""
import hashlib
import json
import re
import time
from pathlib import Path

DIR = Path(__file__).resolve().parent.parent / "data" / "remote-fw"
BIN = DIR / "firmware.bin"
INFO = DIR / "info.json"
MARK_RE = re.compile(rb"STMFW:([0-9A-Za-z.\-_]{1,24})\x00")
MAX_SIZE = 6 * 1024 * 1024          # OTA bölümü 6.25 MB (default_16MB.csv)


class FirmwareError(Exception):
    pass


def info():
    """Yayındaki sürüm: {version, size, md5, date} ya da None."""
    try:
        return json.loads(INFO.read_text(encoding="utf-8")) if BIN.is_file() else None
    except (OSError, ValueError):
        return None


def save(data: bytes):
    if len(data) < 1024 or data[0] != 0xE9:              # ESP32 uygulama dosyası 0xE9 ile başlar
        raise FirmwareError("Bu bir ESP32 yazılım dosyası değil (firmware.bin seçin)")
    if len(data) > MAX_SIZE:
        raise FirmwareError("Dosya çok büyük")
    m = MARK_RE.search(data)
    if not m:
        raise FirmwareError("Dosyada kumanda sürümü bulunamadı (STM.audio kumanda yazılımı değil)")
    DIR.mkdir(parents=True, exist_ok=True)
    tmp = BIN.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(BIN)
    out = {"version": m.group(1).decode(), "size": len(data), "md5": hashlib.md5(data).hexdigest(), "date": int(time.time())}
    INFO.write_text(json.dumps(out), encoding="utf-8")
    return out
