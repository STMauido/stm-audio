"""Ağdan (telefon / bilgisayar) erişim: eşleştirme kodu ile yetkilendirme.

Cihazın kendisi (127.0.0.1: kiosk ekranı, uygulama pencereleri) her zaman serbesttir.
Ağdaki bir cihaz /api ve /ws'e ancak eşleştikten sonra erişir:
  1. telefon  POST /api/pair/request {name}  -> cihaz ekranında 4 haneli kod belirir (2 dk geçerli)
  2. telefon  POST /api/pair/confirm {code}  -> "mh_token" çerezi (1 yıl) — cihaz hatırlanır
Eşleşmiş cihazlar data/clients.json'da; Ayarlar'dan kaldırılabilir (unpair).
"""
import json
import secrets
import threading
import time
from pathlib import Path

import hub

DATA = Path(__file__).resolve().parent.parent / "data"
CLIENTS_FILE = DATA / "clients.json"
COOKIE = "mh_token"
CODE_TTL = 120
LOCAL = {"127.0.0.1", "::1", "localhost"}
MAX_TRIES = 5

_lock = threading.Lock()


class Pairing:
    def __init__(self):
        self.pending = None          # {"code", "name", "until", "tries"}
        self.clients = self._read()  # bellekte: canlı bağlantı her mesajda ucuza denetlenebilsin

    # ---- kayıt ----
    @staticmethod
    def _read():
        try:
            return json.loads(CLIENTS_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def _load(self):
        return self.clients

    def _save(self, clients):
        self.clients = clients
        with _lock:
            DATA.mkdir(parents=True, exist_ok=True)
            tmp = CLIENTS_FILE.with_suffix(".tmp")
            tmp.write_text(json.dumps(clients, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(CLIENTS_FILE)

    # ---- yetki ----
    @staticmethod
    def is_local(host):
        return host in LOCAL

    def allowed(self, host, token):
        if self.is_local(host):
            return True
        if not token:
            return False
        c = self.clients.get(token)
        if not c:
            return False
        if time.time() - c.get("seen", 0) > 60:        # son görülme (sık yazmamak için dakikada bir)
            c["seen"] = time.time()
            self._save(self.clients)
        return True

    def name(self, token):
        c = self.clients.get(token) if token else None
        return c["name"] if c else None

    def valid(self, token):
        """Canlı bağlantı için hızlı denetim (dosyaya yazmaz)."""
        return bool(token) and token in self.clients

    # ---- eşleştirme ----
    def request(self, name):
        code = f"{secrets.randbelow(10000):04d}"
        self.pending = {"code": code, "name": (name or "Cihaz")[:40], "until": time.time() + CODE_TTL, "tries": 0}
        hub.publish("pair", {"active": True, "code": code, "name": self.pending["name"], "ttl": CODE_TTL, "t": time.time()})
        return {"ttl": CODE_TTL}

    def confirm(self, code):
        p = self.pending
        if not p or time.time() > p["until"]:
            self.pending = None
            hub.publish("pair", {"active": False, "t": time.time()})
            return None, "Kodun süresi doldu, yeniden isteyin"
        p["tries"] += 1
        if str(code).strip() != p["code"]:
            if p["tries"] >= MAX_TRIES:
                self.pending = None
                hub.publish("pair", {"active": False, "t": time.time()})
                return None, "Çok fazla hatalı deneme, yeniden kod isteyin"
            return None, "Kod yanlış"
        token = secrets.token_urlsafe(32)
        clients = dict(self.clients)
        clients[token] = {"name": p["name"], "since": time.time(), "seen": time.time()}
        self._save(clients)
        self.pending = None
        hub.publish("pair", {"active": False, "paired": p["name"], "t": time.time()})
        hub.publish("clients", {"count": len(clients), "t": time.time()})
        return token, None

    def cancel(self):
        self.pending = None
        hub.publish("pair", {"active": False, "t": time.time()})

    def list(self, current=None):
        """Eşleşmiş cihazlar; "me": isteği yapan cihaz (telefon sayfasında "bu cihaz" yazar)."""
        items = [{"id": t[:8], "name": c["name"], "since": c.get("since"), "seen": c.get("seen"), "me": t == current}
                 for t, c in self.clients.items()]
        return sorted(items, key=lambda x: -(x["seen"] or 0))

    def unpair(self, short_id):
        if len(short_id) < 6:
            return 0
        left = {t: c for t, c in self.clients.items() if not t.startswith(short_id)}
        removed = len(self.clients) - len(left)
        if removed:
            self._save(left)
            hub.publish("clients", {"count": len(left), "t": time.time()})   # açık bağlantılar da denetlensin
        return removed


pairing = Pairing()
