"""Bugünkü dinleme özeti (Ses Yolu > Bugün): ne kadar, hangi kaynaktan, hangi kalitede dinlendi.

5 sn'de bir çalan kaynağa bakılır, geçen süre o günün hanesine eklenir. Bir şarkı 30 sn çalınca sayılır. Son 60 gün
data/listening.json içinde tutulur; diske en çok dakikada bir yazılır. Uygulamalar (YouTube vb.) sayılmaz: ne çaldıkları bilinmiyor.
"""
import asyncio
import json
import logging
import os
import time
from pathlib import Path

import music as music_mod

log = logging.getLogger("listening")

FILE = Path(__file__).resolve().parent.parent / "data" / "listening.json"
STEP_S = 5
SAVE_EVERY_S = 60
KEEP_DAYS = 60
TRACK_MIN_S = 30
LOSSLESS = {"FLAC", "WAV", "ALAC", "AIFF", "AIF", "APE", "WV", "DSF", "DFF"}
RANK = {"lossy": 0, "cd": 1, "hires": 2}
HW_PARAMS = Path("/proc/asound/Pro/pcm0p/sub0/hw_params")


def dac_params():
    """DAC'ın şu anki gerçek çalışma biçimi (çalmıyorsa boş)."""
    out = {"rate": None, "format": None, "channels": None}
    try:
        for line in HW_PARAMS.read_text().splitlines():
            key, _, val = line.partition(":")
            if key == "rate":
                out["rate"] = int(val.split()[0])
            elif key == "channels":
                out["channels"] = int(val)
            elif key == "format":
                out["format"] = val.strip()
    except (OSError, ValueError, IndexError):
        pass
    return out


def quality(lossless, rate, bits):
    if not lossless:
        return "lossy"
    return "hires" if (rate or 0) > 48000 or (bits or 0) >= 24 else "cd"


def empty_day():
    return {"seconds": 0, "tracks": 0, "sources": {}, "quality": {"hires": 0, "cd": 0, "lossy": 0}, "best": None}


class Listening:
    def __init__(self, radio, bluetooth, airplay, spconnect):
        self.radio, self.bt, self.airplay, self.spc = radio, bluetooth, airplay, spconnect
        try:
            raw = json.loads(FILE.read_text(encoding="utf-8"))
            self.days = {k: {**empty_day(), **v} for k, v in raw.items() if isinstance(v, dict)}
        except (OSError, ValueError, AttributeError):
            self.days = {}
        self._key, self._key_s = None, 0.0
        self._dirty, self._saved_at = False, 0.0

    def current(self):
        """Çalan şey: {src, title, artist, fmt, rate, bits, kbps, q} ya da None."""
        def item(src, title, artist, fmt, lossless, rate, bits, kbps=None):
            return {"src": src, "title": title or "", "artist": artist or "", "fmt": fmt, "rate": rate, "bits": bits,
                    "kbps": kbps, "q": quality(lossless, rate, bits)}
        if self.spc.playing:
            s = self.spc.snapshot()
            return item("spotify", s["title"], s["artist"], "OGG", False, 44100, 16, s.get("bitrate"))
        if self.airplay.playing:
            s = self.airplay.snapshot()
            return item("airplay", s["title"], s["artist"], "ALAC", True, 44100, 16)
        st, song = self.radio.last_status or {}, self.radio.last_song or {}
        if st.get("state") == "play":
            rate, bits = (st.get("audio", "") + ":").split(":")[:2]
            rate = int(rate) if rate.isdigit() else None
            bits = int(bits) if bits.isdigit() else None
            kbps = int(st["bitrate"]) if st.get("bitrate", "").isdigit() and st["bitrate"] != "0" else None
            if music_mod._local(song):
                f = song.get("file", "")
                fmt = "CD" if music_mod._is_cd(f) else os.path.splitext(f)[1].lstrip(".").upper()
                s = music_mod._song(song)
                return item("music", s["title"], s["artist"], fmt, fmt == "CD" or fmt in LOSSLESS, rate, bits, kbps)
            rs = getattr(self.radio, "last_state", None) or {}
            if rs.get("desired"):
                codec = (rs.get("codec") or "").upper()
                # şarkı adı yollamayan yayınlarda sanatçı boştur: süre sayılır, şarkı sayılmaz
                return item("radio", rs.get("title") if rs.get("artist") else "", rs.get("artist"), codec, "FLAC" in codec,
                            rate, bits, kbps)
        if self.bt.aplay:
            now = self.bt.state().get("now") or {}
            if now.get("status") == "playing":
                return item("bt", now.get("title"), now.get("artist"), now.get("codec") or "SBC / AAC", False, 44100, 16)
        return None

    def add(self, cur, dt, day=None):
        d = self.days.setdefault(day or time.strftime("%Y-%m-%d"), empty_day())
        d["seconds"] += dt
        d["sources"][cur["src"]] = d["sources"].get(cur["src"], 0) + dt
        d["quality"][cur["q"]] += dt
        key = (cur["src"], cur["title"], cur["artist"])
        if key != self._key:
            self._key, self._key_s = key, 0.0
        before, self._key_s = self._key_s, self._key_s + dt
        if cur["title"] and before < TRACK_MIN_S <= self._key_s:
            d["tracks"] += 1
        score = [RANK[cur["q"]], (cur["rate"] or 0) * (cur["bits"] or 16) if cur["q"] != "lossy" else (cur["kbps"] or 0)]
        if before < TRACK_MIN_S <= self._key_s and (not d["best"] or score > d["best"]["score"]):
            d["best"] = {"score": score, **{k: cur[k] for k in ("src", "title", "artist", "fmt", "rate", "bits", "kbps", "q")}}
        self._dirty = True

    def save(self):
        if not self._dirty:
            return
        for k in sorted(self.days)[:-KEEP_DAYS]:
            del self.days[k]
        try:
            tmp = FILE.with_name(FILE.name + ".tmp")
            tmp.write_text(json.dumps(self.days, ensure_ascii=False), encoding="utf-8")
            tmp.replace(FILE)
            self._dirty = False
        except OSError as e:
            log.warning("dinleme özeti kaydedilemedi: %s", e)
        self._saved_at = time.monotonic()

    def today(self):
        return {"date": time.strftime("%Y-%m-%d"), **(self.days.get(time.strftime("%Y-%m-%d")) or empty_day())}

    async def run(self):
        last = time.monotonic()
        try:
            while True:
                await asyncio.sleep(STEP_S)
                now = time.monotonic()
                dt, last = min(now - last, STEP_S * 3), now
                try:
                    cur = self.current()
                    if cur:
                        self.add(cur, dt)
                except Exception as e:  # noqa: BLE001 — özet, çalmayı etkilemesin
                    log.debug("dinleme ölçülemedi: %s", e)
                if now - self._saved_at > SAVE_EVERY_S:
                    self.save()
        finally:
            self.save()


def track_info(radio):
    """Çalan dosyanın etiketleri (MPD'nin okuduğu): yalnız dolu olanlar."""
    song = radio.last_song or {}
    if not music_mod._local(song):
        return {"file": None}

    def one(k):
        v = song.get(k)
        return ", ".join(v) if isinstance(v, list) else (v or None)
    return {"file": song.get("file"), "album_artist": one("albumartist"), "genre": one("genre"), "composer": one("composer"),
            "year": (one("originaldate") or one("date") or "")[:4] or None, "track": one("track"), "disc": one("disc")}
