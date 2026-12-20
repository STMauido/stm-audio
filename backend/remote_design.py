"""Kumanda Tasarımı: ekrandan çizilen IR kumanda sayfaları (data/remote_layouts.json).

Sistemin geri kalanından bağımsızdır: arka planda iş çalıştırmaz, yalnız istek gelince dosyayı okur / yazar.
Ölçüler kumandanın ekranına göre (320 x 480). Üstte TOP kadar yer durum çubuğu ve kumanda adına ayrılır.
Her tuşun kimliği (id) sabittir: öğretilen IR kodu bu kimlikle eşleşecek, tuş taşınsa da kodu kaybolmaz.
"""
import base64
import hashlib
import json
import logging
import re
import secrets
import threading
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import JSONResponse

import hub

log = logging.getLogger("remote_design")

FILE = Path(__file__).resolve().parent.parent / "data" / "remote_layouts.json"
W, H, TOP, FOOT = 320, 480, 64, 14             # kullanılabilir alan: y TOP .. sayfa boyu - FOOT (altta sayfa noktaları)
MAX_H = 1440                                   # sayfa ekrandan uzun olabilir (3 ekran): kumandada dikey kaydırılır
MIN_SIZE, MAX_KEYS, MAX_REMOTES = 28, 48, 12
# tür (kind): "key" düğme; "dpad" yön tuşları (tek parça daire: 4 yön + OK, kodlar id + u/d/l/r/o ile saklanır);
# "panel" yalnız zemin (kod göndermez, hep en altta çizilir)
KINDS, DPAD_MIN, MAX_DPADS = ("key", "dpad", "panel"), 110, 4
FONTS = (10, 12, 15, 20, 28)                   # kumandadaki yazı tipi boyları
NOT_IN_FONT = re.compile(r"[^ -~öÖçÇşŞıİğĞüÜ]")  # kumandanın yazı tipinde olmayan karakterler
COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
ID = re.compile(r"^[a-z0-9]{4,12}$")
ICON = re.compile(r"^[a-z0-9-]{1,24}$")

# Kumandaya gönderilen tasarım (tek sayfa): kumanda bağlanınca / haber gelince buradan alır, sonra kendi hafızasından çalışır.
# İkonlar ekranda hazır resme çevrilip tasarımla gider (ICON_PX x ICON_PX, piksel başına 1 bayt saydamlık).
SENT = FILE.with_name("remote_sent.json")
ICON_PX = 24
_delivered = ""                                # kumandanın bildirdiği sürüm (POST /api/remote/status "design")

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


def dpad_px(w):
    """Yön oklarının boyu (rdesign.js ve kumandadaki design_ui.cpp ile aynı hesap)."""
    return max(20, min(48, w // 5))


DPAD_ARROWS = {"u": "up", "l": "left", "r": "right", "d": "down", "o": ""}     # seçilmemişse: ok; ortada ikon yok


def dpad_icons(k):
    """Yön tuşu parçasının ikonları: [(ad, boy)]. Ortada yazı da varsa ikon küçülür (üstte ikon, altta yazı)."""
    px, out = dpad_px(k["w"]), []
    for part, arrow in DPAD_ARROWS.items():
        name = k["icons"].get(part) or arrow
        if name:
            out.append((name, max(16, px * 2 // 3) if part == "o" and k["text"] else px))
    return out


def clean(r):
    """Gelen tasarımı denetler: sınır dışı ölçüler içeri çekilir, tanınmayan alanlar atılır. Bozuksa ValueError."""
    if not isinstance(r, dict) or not ID.match(str(r.get("id") or "")):
        raise ValueError("Geçersiz tasarım")
    try:
        height = _int(r.get("height", H), H, MAX_H)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("Geçersiz sayfa boyu") from None
    keys, seen, bottom = [], set(), height - FOOT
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
            kind = k.get("kind") if k.get("kind") in KINDS else "key"
            w, h = _int(k["w"], MIN_SIZE, W), _int(k["h"], MIN_SIZE, bottom - TOP)
            if kind == "dpad":
                w = h = _int(k["w"], DPAD_MIN, W)
            x, y = _int(k["x"], 0, W - w), _int(k["y"], TOP, bottom - h)
            font = int(k.get("font", 15))
        except (KeyError, TypeError, ValueError, OverflowError):
            raise ValueError("Geçersiz tuş ölçüsü") from None
        icon = str(k.get("icon") or "") if kind != "dpad" else ""      # panelde: ortasında duran ikon
        if kind == "dpad" and (len(kid) > 11 or sum(x["kind"] == "dpad" for x in keys) >= MAX_DPADS):
            raise ValueError("En çok 4 yön tuşu eklenebilir")
        given = k.get("icons") if kind == "dpad" and isinstance(k.get("icons"), dict) else {}
        icons = {p: given[p] for p in DPAD_ARROWS if isinstance(given.get(p), str) and ICON.match(given[p])}
        keys.append({"id": kid, "kind": kind, "line": k.get("line") is not False, "lc": _color(k.get("lc"), "#ffffff"),
                     "x": x, "y": y, "w": w, "h": h, "shape": "round" if k.get("shape") == "round" else "rect",
                     "icon": icon if ICON.match(icon) else "", "text": "" if kind == "panel" else _text(k.get("text"), 6 if kind == "dpad" else 16),
                     "font": font if font in FONTS else 15, "fg": _color(k.get("fg"), "#ffffff"), "bg": _color(k.get("bg"), ""),
                     "repeat": bool(k.get("repeat")), **({"icons": icons} if kind == "dpad" else {}),
                     **({"in": str(k["in"])} if kind == "key" and k.get("in") else {})})
    panels = {k["id"] for k in keys if k["kind"] == "panel"}
    for k in keys:                              # "in": butonu kendi dizen panel (yerleşimi sayfa hesaplar)
        if k.get("in") not in panels:
            k.pop("in", None)
    return {"id": r["id"], "name": _text(r.get("name"), 18) or "Kumanda", "bg": _color(r.get("bg"), "#1a2238"), "height": height, "keys": keys}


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
async def design_delete(rid: str):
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
        if _sent().get("id") == rid:            # silinen tasarım kumandadan da kalksın (öğretilen kodlar kumandada kalır)
            _write_sent({"ver": "-", "id": "", "remote": None})
            hub.publish("remote_design", {"ver": "-"})
        return {"ok": True}


# ------------------------------------------------------------------ kumandaya gönderme
def _sent():
    try:
        d = json.loads(SENT.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) and isinstance(d.get("ver"), str) else {}
    except (OSError, ValueError):
        return {}


def _write_sent(d):
    tmp = SENT.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(SENT)


def delivered(ver):
    """Kumanda, üzerindeki tasarımın sürümünü durum bildirimiyle söyler ("" = tasarım yok / eski yazılım)."""
    global _delivered
    _delivered = ver if isinstance(ver, str) else ""


def _state():
    d = _sent()
    ver, rid = d.get("ver", ""), d.get("id", "")
    now = next((r for r in _load() if r["id"] == rid), None)
    try:
        was = clean(d.get("remote"))            # eski sürümde gönderilmişse yeni alanlar eklenip karşılaştırılır
    except ValueError:
        was = None
    return {"id": rid, "ver": ver, "on_remote": bool(rid) and ver == _delivered, "current": bool(now) and now == was}


@router.get("/api/remote-design-sent")
async def design_sent_state():
    with _lock:
        return _state()


@router.get("/api/remote-design-sent/data")
async def design_sent_data(have: str = ""):
    """Kumanda çağırır. Hiç tasarım gönderilmediyse de "same": kumandadaki olduğu gibi kalır."""
    d = _sent()
    if not d or d["ver"] == have or (d["ver"] == "-" and not have):
        return {"ver": have, "same": True}
    return d


@router.post("/api/remote-design-sent")
async def design_send(body: dict):
    with _lock:
        r = next((x for x in _load() if x["id"] == body.get("id")), None)
        if r is None:
            return _err("Kumanda bulunamadı", 404)
        icons, given = {}, body.get("icons")
        for k in r["keys"]:
            # yön tuşu ikonları daireyle büyür: "up@28" = 28 x 28 resim
            for n, size in ([(f"{i}@{px}", px) for i, px in dpad_icons(k)] if k["kind"] == "dpad" else [(k["icon"], ICON_PX)]):
                if not n or n in icons:
                    continue
                try:
                    raw = base64.b64decode(given[n], validate=True)
                except (KeyError, TypeError, ValueError):
                    return _err("İkon resmi eksik")
                if len(raw) != size * size:
                    return _err("İkon resmi geçersiz")
                icons[n] = given[n]
        d = {"id": r["id"], "remote": r, "icon_px": ICON_PX, "icons": icons}
        d["ver"] = hashlib.sha1(json.dumps(d, sort_keys=True).encode()).hexdigest()[:12]
        try:
            _write_sent(d)
        except OSError as e:
            log.warning("gönderilecek tasarım yazılamadı: %s", e)
            return _err("Kaydedilemedi", 500)
        hub.publish("remote_design", {"ver": d["ver"]})
        return _state()


@router.delete("/api/remote-design-sent")
async def design_unsend():
    with _lock:
        _write_sent({"ver": "-", "id": "", "remote": None})
        hub.publish("remote_design", {"ver": "-"})
        return _state()
