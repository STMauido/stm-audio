"""Bildirim paneli: ana sayfadaki zil simgesi ve telefon sayfası (data/notifications.json).

Şimdilik güncelleme bildirimleri: "yeni sürüm hazır", "v… kuruldu" (sürüm notlarıyla), "güncelleme başarısız".
Aynı "key" ile gelen bildirim yenisiyle değiştirilir (ör. her denetimde yeni bir "yeni sürüm" bildirimi birikmesin).
"""
import json
import threading
import time
import uuid
from pathlib import Path

import hub

FILE = Path(__file__).resolve().parent.parent / "data" / "notifications.json"
MAX_ITEMS = 30
_lock = threading.Lock()


def _load():
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def _save(items):
    with _lock:
        FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(FILE)
    hub.publish("notifications", state())


def state():
    items = _load()
    return {"items": items, "unread": sum(1 for n in items if not n.get("read"))}


def add(kind, title, body="", key=None, action=None, extra=None):
    """kind: update | installed | error | info | warning (donanım sağlığı, backend/health.py). action: ekranda dokununca açılacak yer (ör. "update")."""
    items = [n for n in _load() if not (key and n.get("key") == key)]
    item = {"id": uuid.uuid4().hex[:10], "kind": kind, "title": title, "body": body, "key": key,
            "action": action, "time": time.time(), "read": False, **(extra or {})}
    items.insert(0, item)
    _save(items[:MAX_ITEMS])
    return item


def remove_key(key):
    items = _load()
    left = [n for n in items if n.get("key") != key]
    if len(left) != len(items):
        _save(left)


def mark_read(ids=None):
    items = _load()
    for n in items:
        if ids is None or n["id"] in ids:
            n["read"] = True
    _save(items)
    return state()


def delete(nid=None):
    items = [] if nid is None else [n for n in _load() if n["id"] != nid]
    _save(items)
    return state()
