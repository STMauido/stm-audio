"""Ekran klavyesi öneri geçmişi (data/kb_history.json): girilen e-posta adresleri (t:"e") ve aramalar (t:"s").

Şifre / doğrulama kodu istemci tarafında hiç gönderilmez (kb-extras.js entry()); burada da yalnız bu iki tür kabul edilir.
Kişisel veri olduğu için yedeğe (backup.py) girmez; Ayarlar > Klavye > "Geçmişi Sil" ile temizlenir.
"""
import json
import logging
import threading
from pathlib import Path

log = logging.getLogger("kb_history")

FILE = Path(__file__).resolve().parent.parent / "data" / "kb_history.json"
MAX = 40
_lock = threading.Lock()
_items = None


def _load():
    global _items
    if _items is None:
        try:
            data = json.loads(FILE.read_text(encoding="utf-8"))
            _items = [e for e in data if isinstance(e, dict) and e.get("t") in ("e", "s") and isinstance(e.get("v"), str)]
        except (OSError, ValueError):
            _items = []
    return _items


def _save():
    tmp = FILE.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps(_items, ensure_ascii=False), encoding="utf-8")
        tmp.replace(FILE)
    except OSError as e:
        log.warning("klavye geçmişi yazılamadı: %s", e)


def items():
    with _lock:
        return list(_load())


def add(entry):
    """{"t": "e"|"s", "v": metin} — en başa eklenir, aynısı (büyük/küçük harf farkı yok) varsa öne taşınır."""
    if not isinstance(entry, dict):
        return False
    t, v = entry.get("t"), str(entry.get("v") or "").strip()
    if t not in ("e", "s") or not 2 <= len(v) <= 120 or "\n" in v or "\r" in v:
        return False
    if t == "e" and ("@" not in v or " " in v):
        return False
    with _lock:
        lst = _load()
        lst[:] = [e for e in lst if not (e["t"] == t and e["v"].casefold() == v.casefold())]
        lst.insert(0, {"t": t, "v": v})
        del lst[MAX:]
        _save()
    return True


def clear():
    with _lock:
        _load().clear()
        try:
            FILE.unlink()
        except OSError:
            pass
