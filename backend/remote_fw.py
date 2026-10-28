"""ESP32 kumandanın yazılım güncellemesi (OTA): kumanda yeni sürümü buradan indirir.

Yazılım dosyaları ağ paylaşımındaki Kumanda klasöründe durur (\\\\cm5Player\\Kumanda = ~/Kumanda): bilgisayarda
derlenen firmware.bin oraya kopyalanır ya da web kumandasından (Ayarlar > Yazılım) yüklenir. Klasördeki en yüksek
sürüm yayındadır. Sürüm dosya adından değil içinden okunur: kumanda yazılımı "STMFW:<sürüm>" işaretini taşır
(config.h REMOTE_FW_VERSION).
"""
import hashlib
import re
from pathlib import Path

DIR = Path.home() / "Kumanda"
MARK_RE = re.compile(rb"STMFW:([0-9A-Za-z.\-_]{1,24})\x00")
MAX_SIZE = 6 * 1024 * 1024          # OTA bölümü 6.25 MB (default_16MB.csv)

_cache = {}                         # dosya adı -> ((boyut, mtime), bilgi | hata)


class FirmwareError(Exception):
    pass


def _parse(data: bytes):
    if len(data) < 1024 or data[0] != 0xE9:              # ESP32 uygulama dosyası 0xE9 ile başlar
        raise FirmwareError("ESP32 yazılım dosyası değil")
    if len(data) > MAX_SIZE:
        raise FirmwareError("Dosya çok büyük")
    m = MARK_RE.search(data)
    if not m:
        raise FirmwareError("Kumanda sürümü bulunamadı (STM.audio kumanda yazılımı değil)")
    return m.group(1).decode()


def _key(version):
    return tuple(int(x) for x in re.findall(r"\d+", version))


def _scan():
    """Klasördeki .bin dosyaları: (geçerliler, hatalılar). Değişmeyen dosya yeniden okunmaz."""
    good, bad = [], []
    for p in sorted(DIR.glob("*.bin")) if DIR.is_dir() else []:
        try:
            st = p.stat()
        except OSError:
            continue
        sig = (st.st_size, st.st_mtime)
        hit = _cache.get(p.name)
        if not hit or hit[0] != sig:
            try:
                data = p.read_bytes()
                res = {"version": _parse(data), "size": len(data), "md5": hashlib.md5(data).hexdigest(),
                       "date": int(st.st_mtime), "file": p.name}
            except (OSError, FirmwareError) as e:
                res = {"file": p.name, "error": str(e)}
            hit = _cache[p.name] = (sig, res)
        (bad if "error" in hit[1] else good).append(hit[1])
    return good, bad


def info():
    """Yayındaki (en yüksek) sürüm {version, size, md5, date, file}; yoksa version None. bad: kullanılamayan dosyalar."""
    good, bad = _scan()
    best = max(good, key=lambda x: (_key(x["version"]), x["date"]), default=None)
    out = dict(best) if best else {"version": None}
    out["bad"] = bad
    return out


def path():
    v = info()
    return DIR / v["file"] if v.get("version") else None


def save(data: bytes):
    """Web'den yüklenen dosya: doğrulanır, klasöre kumanda-v<sürüm>.bin adıyla yazılır."""
    version = _parse(data)
    DIR.mkdir(parents=True, exist_ok=True)
    dst = DIR / f"kumanda-v{version}.bin"
    tmp = dst.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(dst)
    return {**info(), "uploaded": version}
