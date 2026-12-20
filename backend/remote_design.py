"""Kumanda Tasarımı: ekrandan çizilen IR kumanda sayfaları (data/remote_layouts.json).

Sistemin geri kalanından bağımsızdır: arka planda iş çalıştırmaz, yalnız istek gelince dosyayı okur / yazar.
Ölçüler kumandanın ekranına göre (320 x 480). Üstte TOP kadar yer durum çubuğu ve kumanda adına ayrılır.
Her tuşun kimliği (id) sabittir: öğretilen IR kodu bu kimlikle eşleşecek, tuş taşınsa da kodu kaybolmaz.
"""
import json
import logging
import re
import secrets
import threading
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import JSONResponse

log = logging.getLogger("remote_design")

FILE = Path(__file__).resolve().parent.parent / "data" / "remote_layouts.json"
W, H, TOP, BOTTOM = 320, 480, 64, 466          # kullanılabilir alan: y TOP..BOTTOM (altta sayfa noktaları)
MIN_SIZE, MAX_KEYS, MAX_REMOTES = 28, 48, 12
FONTS = (10, 12, 15, 20, 28)                   # kumandadaki yazı tipi boyları
NOT_IN_FONT = re.compile(r"[^ -~öÖçÇşŞıİğĞüÜ]")  # kumandanın yazı tipinde olmayan karakterler
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
ID = re.compile(r"^[a-z0-9]{4,12}$")
ICON = re.compile(r"^[a-z0-9-]{1,24}$")

_lock = threading.Lock()
_items = None


def _load():
    global _items
    if _items is None:
        try:
            data = json.loads(FILE.read_text(encoding="utf-8"))
            _items = [clean(r) for r in data["remotes"]]
        except FileNotFoundError:
            _items = []
        except (OSError, ValueError, KeyError, TypeError) as e:
            log.warning("kumanda tasarımları okunamadı, dosya .bozuk olarak saklandı: %s", e)
            try:
                FILE.replace(FILE.with_suffix(".bozuk"))
            except OSError:
                pass
            _items = []
    return _items


def _save(items):
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps({"version": 1, "remotes": items}, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(FILE)


def _text(v, n):
    return NOT_IN_FONT.sub("", str(v or "")).strip()[:n]


def _int(v, lo, hi):
    return max(lo, min(hi, int(v)))


def _color(v, default):
    return v.lower() if isinstance(v, str) and COLOR.match(v) else default


def clean(r):
    """Gelen tasarımı denetler: sınır dışı ölçüler içeri çekilir, tanınmayan alanlar atılır. Bozuksa ValueError."""
    if not isinstance(r, dict) or not ID.match(str(r.get("id") or "")):
        raise ValueError("Geçersiz tasarım")
    keys, seen = [], set()
    raw = r.get("keys")
    if not isinstance(raw, list) or len(raw) > MAX_KEYS:
        raise ValueError("Geçersiz tuş listesi")
    for k in raw:
        if not isinstance(k, dict):
            raise ValueError("Geçersiz tuş")
        kid = str(k.get("id") or "")
        if not ID.match(kid) or kid in seen:
            raise ValueError("Geçersiz tuş kimliği")
        seen.add(kid)
        try:
            w, h = _int(k["w"], MIN_SIZE, W), _int(k["h"], MIN_SIZE, BOTTOM - TOP)
            x, y = _int(k["x"], 0, W - w), _int(k["y"], TOP, BOTTOM - h)
            font = int(k.get("font", 15))
        except (KeyError, TypeError, ValueError, OverflowError):
            raise ValueError("Geçersiz tuş ölçüsü") from None
        icon = str(k.get("icon") or "")
        keys.append({"id": kid, "x": x, "y": y, "w": w, "h": h, "shape": "round" if k.get("shape") == "round" else "rect",
                     "icon": icon if ICON.match(icon) else "", "text": _text(k.get("text"), 16),
                     "font": font if font in FONTS else 15, "fg": _color(k.get("fg"), "#ffffff"), "bg": _color(k.get("bg"), ""),
                     "repeat": bool(k.get("repeat"))})
    return {"id": r["id"], "name": _text(r.get("name"), 18) or "Kumanda", "bg": _color(r.get("bg"), "#1a2238"), "keys": keys}


router = APIRouter()


def _err(msg, code=400):
    return JSONResponse({"error": msg}, status_code=code)


@router.get("/api/remote-designs")
def designs():
    with _lock:
        return {"remotes": list(_load())}


@router.post("/api/remote-designs")
def design_add(body: dict):
    with _lock:
        items = _load()
        if len(items) >= MAX_REMOTES:
            return _err("En çok 12 kumanda eklenebilir", 409)
        try:
            r = clean({**body, "id": secrets.token_hex(4)})
            _save(items + [r])
        except ValueError as e:
            return _err(str(e))
        except OSError as e:
            log.warning("kumanda tasarımı yazılamadı: %s", e)
            return _err("Kaydedilemedi", 500)
        items.append(r)
        return r


@router.put("/api/remote-designs/{rid}")
def design_save(rid: str, body: dict):
    with _lock:
        items = _load()
        i = next((n for n, r in enumerate(items) if r["id"] == rid), None)
        if i is None:
            return _err("Kumanda bulunamadı", 404)
        try:
            r = clean({**body, "id": rid})
            _save(items[:i] + [r] + items[i + 1:])
        except ValueError as e:
            return _err(str(e))
        except OSError as e:
            log.warning("kumanda tasarımı yazılamadı: %s", e)
            return _err("Kaydedilemedi", 500)
        items[i] = r
        return r


@router.delete("/api/remote-designs/{rid}")
def design_delete(rid: str):
    with _lock:
        items = _load()
        left = [r for r in items if r["id"] != rid]
        if len(left) == len(items):
            return _err("Kumanda bulunamadı", 404)
        try:
            _save(left)
        except OSError as e:
            log.warning("kumanda tasarımı silinemedi: %s", e)
            return _err("Kaydedilemedi", 500)
        items[:] = left
        return {"ok": True}
