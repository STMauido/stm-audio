"""Ana ekran arka plan resimleri: yazılımla gelenler (frontend/wallpapers/*.jpg) + kullanıcının kendi resimleri.

Kullanıcı resimleri dahili hafızada ~/Pictures/Arka Planlar klasöründe durur; üç yoldan gelir:
  - cihaz ekranı: Depolama > Göz at ile USB / SSD'den bu klasöre kopyala (sonra USB çıkarılabilir),
  - web kumanda (telefon / bilgisayar): "Resim yükle" (POST /api/wallpapers/upload),
  - klasöre başka herhangi bir yoldan konan dosya.
Ekranda asıl dosya değil, ondan üretilen 1280x720 (ve 320x180 küçük) JPEG kopyası kullanılır: büyük fotoğraf ekranı
yavaşlatmaz. Kopyalar data/wallpaper-cache/ altında; dosya değişince (ad, boyut, değişme zamanı) yeniden üretilir.
"""
import hashlib
import logging
import os
import re
import threading
import time
from pathlib import Path
from urllib.parse import quote

log = logging.getLogger("wallpapers")

ROOT = Path(__file__).resolve().parent.parent
BUILTIN = ROOT / "frontend" / "wallpapers"
USER_DIR = Path.home() / "Pictures" / "Arka Planlar"
CACHE = ROOT / "data" / "wallpaper-cache"
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
SIZES = {"full": (1280, 720), "thumb": (320, 180)}
MAX_UPLOAD = 40 * 1024 * 1024
PREFIX = "u:"
_lock = threading.Lock()


class WallpaperError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


def ensure_dir():
    try:
        USER_DIR.mkdir(parents=True, exist_ok=True)
    except OSError as e:
        log.warning("arka plan klasörü oluşturulamadı: %s", e)


def _user_files():
    try:
        files = [p for p in USER_DIR.iterdir() if p.is_file() and p.suffix.lower() in EXTS and not p.name.startswith(".")]
    except OSError:
        return []
    return sorted(files, key=lambda p: p.name.lower())


def _key(p):
    st = p.stat()
    return hashlib.sha1(("%s|%d|%d" % (p.name, st.st_mtime_ns, st.st_size)).encode()).hexdigest()[:16]


def items():
    """Seçicide gösterilecek resimler: önce yazılımla gelenler, sonra kullanıcınınkiler."""
    out = []
    if BUILTIN.is_dir():
        for f in sorted(BUILTIN.glob("*.jpg")):
            thumb = BUILTIN / "thumbs" / f.name
            out.append({"id": f.stem, "url": "wallpapers/" + f.name,
                        "thumb": "wallpapers/thumbs/" + f.name if thumb.exists() else "wallpapers/" + f.name, "user": False})
    keep = set()
    for p in _user_files():
        try:
            k = _key(p)
        except OSError:
            continue
        keep.add(k)
        u = "/api/wallpapers/u/" + quote(p.name)
        out.append({"id": PREFIX + p.name, "name": p.stem, "url": u + "?v=" + k, "thumb": u + "?size=thumb&v=" + k, "user": True})
    _prune(keep)
    return out


def _prune(keep):
    """Silinmiş ya da değişmiş dosyaların eski kopyalarını temizle."""
    try:
        for c in CACHE.glob("*.jpg"):
            if c.name.split("-")[0] not in keep:
                c.unlink()
    except OSError:
        pass


def _user_path(name):
    name = os.path.basename(name or "")
    p = USER_DIR / name
    if not name or not p.is_file() or p.suffix.lower() not in EXTS:
        raise WallpaperError("Resim bulunamadı", 404)
    return p


def rendered(name, size="full"):
    """Ekranın kullanacağı JPEG kopyasının yolu (yoksa üretilir)."""
    from PIL import Image, ImageOps
    p = _user_path(name)
    size = size if size in SIZES else "full"
    out = CACHE / ("%s-%s.jpg" % (_key(p), size))
    if out.exists():
        return out
    with _lock:
        if out.exists():
            return out
        CACHE.mkdir(parents=True, exist_ok=True)
        try:
            with Image.open(p) as im:
                im = ImageOps.exif_transpose(im)        # telefon fotoğrafları: dik çekim doğru dursun
                im = ImageOps.fit(im.convert("RGB"), SIZES[size], Image.LANCZOS, centering=(0.5, 0.5))
                tmp = out.with_suffix(".tmp")
                im.save(tmp, "JPEG", quality=86 if size == "full" else 80, optimize=True)
                tmp.replace(out)
        except (OSError, ValueError) as e:
            raise WallpaperError("Resim açılamadı: %s" % e, 415)
    return out


def _safe_name(filename):
    stem, ext = os.path.splitext(os.path.basename(filename or ""))
    stem = re.sub(r"[\\/:*?\"<>|\x00-\x1f]", "", stem).strip(" .")[:60] or "resim"
    return stem, ext.lower()


def save_upload(filename, data):
    """Web kumandadan gelen resmi klasöre kaydet. Biçim PIL ile doğrulanır; uzantı gerçek biçime göre konur."""
    from io import BytesIO
    from PIL import Image
    if not data:
        raise WallpaperError("Dosya boş")
    if len(data) > MAX_UPLOAD:
        raise WallpaperError("Resim en fazla 40 MB olabilir", 413)
    try:
        with Image.open(BytesIO(data)) as im:
            fmt = (im.format or "").upper()
            im.verify()
    except Exception:  # noqa: BLE001
        raise WallpaperError("Bu dosya bir resim değil ya da biçimi desteklenmiyor (JPEG, PNG, WebP)", 415)
    ext = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "BMP": ".bmp", "GIF": ".gif", "MPO": ".jpg"}.get(fmt)
    if not ext:
        raise WallpaperError("Bu resim biçimi desteklenmiyor (JPEG, PNG, WebP)", 415)
    ensure_dir()
    stem, _ = _safe_name(filename)
    dest, n = USER_DIR / (stem + ext), 2
    while dest.exists():
        dest, n = USER_DIR / ("%s (%d)%s" % (stem, n, ext)), n + 1
    tmp = dest.with_name("." + dest.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(dest)
    rendered(dest.name, "thumb")                       # küçük kopya hemen hazır olsun (seçici bekletmesin)
    log.info("arka plan resmi eklendi: %s (%d KB)", dest.name, len(data) // 1024)
    return [x for x in items() if x["id"] == PREFIX + dest.name][0]


def delete(name):
    p = _user_path(name)
    p.unlink()
    _prune({x["url"].rsplit("v=", 1)[-1] for x in items() if x.get("user")})
    return {"ok": True, "id": PREFIX + p.name}
