"""Radyo geçmişi: web radyoda çalan şarkıların (yayının gönderdiği sanatçı / şarkı adı) saatiyle birlikte listesi.

"Az önce ne çalmıştı?" sorusu için. Radyo durumu her değiştiğinde (radio.listeners) bakılır; şarkı adı değişmişse
kayıt eklenir. Son 500 kayıt data/radio_history.json içinde tutulur (yedeğe girer).
"""
import json
import logging
import time
from pathlib import Path

import hub

log = logging.getLogger("radio_history")

FILE = Path(__file__).resolve().parent.parent / "data" / "radio_history.json"
MAX = 500
ADS = {"reklam", "reklamlar", "advert", "advertisement", "ads", "jingle", "spot"}     # yayının "sanatçı" diye yolladığı reklam etiketleri
SAVE_EVERY_S = 20


class RadioHistory:
    def __init__(self, radio):
        self.radio = radio
        try:
            self.items = [x for x in json.loads(FILE.read_text(encoding="utf-8"))
                          if isinstance(x, dict) and (x.get("artist") or "").casefold() not in ADS][-MAX:]
        except (OSError, ValueError):
            self.items = []
        self._dirty_at = None
        radio.listeners.append(self._on_radio)

    @staticmethod
    def _same(a, b):
        return a.casefold().strip() == b.casefold().strip()

    async def _on_radio(self, _status, _song):
        st = getattr(self.radio, "last_state", None) or {}
        station = st.get("station")
        title, artist = (st.get("title") or "").strip(), (st.get("artist") or "").strip()
        if st.get("state") != "play" or not st.get("desired") or not station or not title:
            return self._flush()
        # istasyonun kendi adını / sloganını şarkı diye yollayan yayınlar: kayıt değil
        if not artist and (self._same(title, station["name"]) or self._same(title, st.get("stream_name") or "")):
            return self._flush()
        if artist.casefold() in ADS:                 # reklam kuşağı: kayıt değil
            return self._flush()
        last = self.items[-1] if self.items else None
        if last and last["sid"] == station["id"] and self._same(last["title"], title) and self._same(last["artist"], artist):
            return self._flush()
        item = {"t": int(time.time()), "sid": station["id"], "station": station["name"], "artist": artist, "title": title}
        self.items.append(item)
        del self.items[:-MAX]
        self._dirty_at = self._dirty_at or time.monotonic()
        hub.publish("radio_history", {"item": item})
        self._flush()

    def _flush(self, force=False):
        """Diske yazmayı seyrelt (her şarkıda değil, en çok 20 sn'de bir)."""
        if self._dirty_at is None or (not force and time.monotonic() - self._dirty_at < SAVE_EVERY_S):
            return
        try:
            tmp = FILE.with_name(FILE.name + ".tmp")
            tmp.write_text(json.dumps(self.items, ensure_ascii=False), encoding="utf-8")
            tmp.replace(FILE)
            self._dirty_at = None
        except OSError as e:
            log.warning("radyo geçmişi kaydedilemedi: %s", e)

    def list(self, limit=200):
        return {"items": list(reversed(self.items[-max(1, min(int(limit), MAX)):])), "total": len(self.items)}

    def clear(self):
        self.items = []
        self._dirty_at = time.monotonic()
        self._flush(force=True)
        hub.publish("radio_history", {"cleared": True})
        return {"ok": True}
