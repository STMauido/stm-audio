"""Şarkı sözleri ve sanatçı bilgisi (Müzik Çalar'daki "Sözler" kartı).

Sözler sırayla aranır:
  1. Şarkının yanındaki .lrc dosyası (aynı ad; zaman damgalı satırlar şarkıyla birlikte ilerler)
  2. Dosyanın içine gömülü söz etiketi (ID3 USLT / SYLT, FLAC / MP4 "lyrics") — mutagen ile
  3. İnternet: LRCLIB (lrclib.net, ücretsiz, anahtarsız) — şarkı adı + sanatçı + süreyle; zaman damgalısı tercih edilir
Sanatçı bilgisi: Vikipedi (önce Türkçe, yoksa İngilizce) giriş bölümü + fotoğraf.
İnternetten bulunanlar data/lyrics ve data/artists altında saklanır; aynı şarkı / sanatçı için bir daha sorulmaz.
"""
import asyncio
import hashlib
import json
import logging
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import services

log = logging.getLogger("lyrics")

ROOT = Path(__file__).resolve().parent.parent
LYR_DIR, ART_DIR = ROOT / "data" / "lyrics", ROOT / "data" / "artists"
MUSIC_DIR = Path.home() / "Music"
UA = "STM.audio (https://github.com/STMauido/stm-audio)"
MISS_TTL = 7 * 86400            # bulunamayanlar bir hafta sonra yeniden denenir
LRC_LINE = re.compile(r"\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]")


class Busy(Exception):
    """Servis geçici olarak cevap vermiyor (5xx / 429): internet var, biraz sonra yeniden denenmeli."""


def _get(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code not in (429, 500, 502, 503, 504):
                raise
            if attempt == 2:
                raise Busy("HTTP %s" % e.code)
            time.sleep(0.8 * (attempt + 1))               # servis meşgul: kısa bekleyip yeniden dene


def parse_lrc(text):
    """LRC metni -> [{"t": saniye, "text": satır}] (zaman damgası yoksa boş liste)."""
    out = []
    for line in text.splitlines():
        stamps = LRC_LINE.findall(line)
        if not stamps:
            continue
        body = LRC_LINE.sub("", line).strip()
        for m, s in stamps:
            out.append({"t": int(m) * 60 + float(s.replace(":", ".")), "text": body})
    out.sort(key=lambda x: x["t"])
    return out


def clean(text):
    """Arama için sadeleştir: köşeli / normal parantez içleri (site adı, 'Official Video'...), baştaki sıra numarası."""
    text = re.sub(r"\[[^\]]*\]|\([^)]*\)|\{[^}]*\}", " ", text or "")
    text = re.sub(r"^\s*\d{1,3}\s*[-.)]\s*", "", text)
    text = re.sub(r"(?i)\b(official|video|audio|lyrics?|klip|hd|4k|remastered)\b", " ", text)
    return re.sub(r"\s+", " ", text).strip(" -_.")


def guess(title, artist, file):
    """Etiketler eksikse dosya adından 'Sanatçı - Şarkı' çıkar."""
    title, artist = clean(title), clean(artist)
    if not artist or not title:
        stem = clean(Path(file).stem.replace("_", " "))
        parts = [p.strip() for p in re.split(r"\s+-\s+", stem) if p.strip()]
        if len(parts) >= 2:
            artist, title = artist or parts[0], title if title and artist else parts[-1]
        elif not title:
            title = stem
    return title, artist


def _cache_path(folder, *key):
    h = hashlib.sha1("|".join(k.casefold() for k in key).encode()).hexdigest()[:20]
    return folder / (h + ".json")


def _read_cache(path):
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if d.get("miss") and time.time() - d.get("at", 0) > MISS_TTL:
        return None
    return d


def _write_cache(path, data):
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(dict(data, at=time.time()), ensure_ascii=False), encoding="utf-8")
    except OSError as e:
        log.warning("önbellek yazılamadı: %s", e)


def _local(file):
    """.lrc dosyası ya da gömülü etiket. (synced, plain, kaynak) ya da None."""
    path = MUSIC_DIR / file
    for cand in (path.with_suffix(".lrc"), path.with_suffix(".LRC"), path.with_suffix(".txt")):
        try:
            text = cand.read_text(encoding="utf-8-sig", errors="replace")
        except OSError:
            continue
        synced = parse_lrc(text)
        if synced or cand.suffix.lower() == ".lrc":
            return synced, LRC_LINE.sub("", text).strip(), "lrc"
    try:
        import mutagen
        tags = mutagen.File(str(path))
    except Exception:  # noqa: BLE001 - mutagen yok / dosya okunamadı
        tags = None
    if tags is not None and tags.tags:
        t = tags.tags
        for key in list(t.keys()):
            k = str(key)
            val = t[key]
            if k.startswith("USLT"):
                text = str(getattr(val, "text", "") or "")
            elif k.upper() in ("LYRICS", "UNSYNCEDLYRICS", "\xa9LYR"):
                text = "\n".join(map(str, val)) if isinstance(val, (list, tuple)) else str(val)
            else:
                continue
            if text.strip():
                return parse_lrc(text), LRC_LINE.sub("", text).strip(), "tag"
    return None


def _fold(text):
    import unicodedata
    text = (text or "").replace("İ", "i").replace("I", "i").replace("ı", "i").casefold()
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _first_artist(artist):
    return re.split(r"\s*(?:,|&| feat\.?| ft\.?| x | ve )\s*", artist, maxsplit=1, flags=re.I)[0].strip()


def _online(title, artist, duration):
    """LRCLIB'de ara. Etiketler sık sık hatalı (şarkı adı ile sanatçı yer değiştirmiş, sanatçı şarkı adının içinde...):
    birkaç biçimde denenir; yalnız adı şarkı adıyla örtüşen sonuçlar kabul edilir (yanlış şarkının sözü gelmesin)."""
    search = services.get("lyrics").rstrip("?") + "?"
    tries = []
    if artist:
        tries.append(({"track_name": title, "artist_name": _first_artist(artist)}, title, artist))
        tries.append(({"track_name": artist, "artist_name": _first_artist(title)}, artist, title))   # etiketler ters
        tries.append(({"q": _first_artist(artist) + " " + title}, title, artist))
    tries.append(({"q": title}, title, artist))
    for params, want_title, want_artist in tries:
        hits = _get(search + urllib.parse.urlencode(params)) or []
        ft, fa = _fold(want_title), _fold(_first_artist(want_artist or ""))
        good = []
        for h in hits:
            if h.get("instrumental") or not (h.get("syncedLyrics") or h.get("plainLyrics")):
                continue
            ht, ha = _fold(h.get("trackName")), _fold(h.get("artistName"))
            if not ht:
                continue
            if fa:
                if not (ht in ft or ft in ht) or not (fa in ha or ha in fa or any(w in ha for w in fa.split() if len(w) > 3)):
                    continue
            elif not (ht in ft and ha and ha in ft):          # sanatçı bilinmiyor: ikisi de aranan metinde geçmeli
                continue
            good.append(h)
        if not good:
            continue

        def score(h):
            d = abs((h.get("duration") or 0) - duration) if duration else 0
            return (0 if h.get("syncedLyrics") and d <= 6 else 1, d)      # süresi tutan zaman damgalı sürüm önce
        best = min(good, key=score)
        synced = parse_lrc(best["syncedLyrics"]) if best.get("syncedLyrics") else []
        if synced and duration and abs((best.get("duration") or 0) - duration) > 12:
            synced = []                                   # başka bir sürümün zamanlaması: kaymış olur, düz metin göster
        return {"synced": synced, "plain": best.get("plainLyrics") or "", "source": "lrclib",
                "match": {"title": best.get("trackName"), "artist": best.get("artistName"), "album": best.get("albumName")}}
    return None


async def lyrics(file, title="", artist="", duration=0):
    title, artist = guess(title, artist, file)
    base = {"title": title, "artist": artist}
    local = await asyncio.to_thread(_local, file)
    if local:
        return dict(base, synced=local[0], plain=local[1], source=local[2])
    if not title:
        return dict(base, synced=[], plain="", source=None)
    # anahtar: şarkı adı + sanatçı (sırasız: etiketler bazen ters gelir); süre anahtara girmez
    path = _cache_path(LYR_DIR, *sorted([_fold(artist), _fold(title)]))
    cached = _read_cache(path)
    if cached is None:
        try:
            found = await asyncio.to_thread(_online, title, artist, duration)
        except Busy as e:
            log.info("söz servisi meşgul (%s - %s): %s", artist, title, e)
            return dict(base, synced=[], plain="", source=None, error="busy")
        except Exception as e:  # noqa: BLE001 - internet yok: önbelleğe yazma, sonra yeniden denensin
            log.info("söz aranamadı (%s - %s): %s", artist, title, e)
            return dict(base, synced=[], plain="", source=None, error="offline")
        cached = found or {"miss": True}
        _write_cache(path, cached)
    if cached.get("miss"):
        return dict(base, synced=[], plain="", source=None)
    out = dict(base, synced=cached.get("synced") or [], plain=cached.get("plain") or "", source=cached.get("source"),
               match=cached.get("match"))
    if (cached.get("match") or {}).get("artist"):
        out["artist"] = cached["match"]["artist"]          # söz servisindeki ad: etiketler hatalıysa doğrusu
        out["alt"] = artist
    return out


MUSIC_WORDS = ("şarkıcı", "müzisyen", "rapçi", "rap ", "sanatçı", "besteci", "söz yazarı", "müzik grubu", "grubu", "grup", "dj",
               "singer", "musician", "rapper", "songwriter", "band", "duo", "composer", "vocalist")


def _wiki(lang, name):
    """Vikipedi'de sanatçı sayfası. Yalnız adı birebir tutan (parantezli ek hariç) ve müzikle ilgili sayfa kabul edilir:
    şarkı adı ya da "… diskografisi" gibi sayfalar sanatçı diye gösterilmesin."""
    api = services.get("wiki").replace("{lang}", lang).rstrip("?") + "?"
    hint = {"tr": " şarkıcı", "en": " singer"}[lang]
    want = _fold(name)
    ids = []
    # Radyo yayınları adı çoğu zaman BÜYÜK HARFLE ve Türkçe karaktersiz yollar ("FERDI TAYFUR"): Türkçe Vikipedi araması
    # büyük I'yı "ı" sayıp hiçbir şey bulamıyor. Böyle adlar baş harfi büyük biçimde aranır ("Ferdi Tayfur").
    ask = " ".join(w.capitalize() for w in name.lower().split()) if name.isupper() else name
    for q in (ask + hint, ask):
        res = _get(api + urllib.parse.urlencode({"action": "query", "list": "search", "srsearch": q, "srlimit": 5, "format": "json"}))
        for h in ((res or {}).get("query") or {}).get("search", []):
            if _fold(re.sub(r"\([^)]*\)", "", h["title"])) == want and h["pageid"] not in ids:
                ids.append(h["pageid"])
        if ids:
            break
    if not ids:
        return None
    res = _get(api + urllib.parse.urlencode({"action": "query", "prop": "extracts|pageimages|description", "exchars": 1600,
                                             "explaintext": 1, "exsectionformat": "plain", "exlimit": len(ids),
                                             "piprop": "thumbnail", "pithumbsize": 480,
                                             "pageids": "|".join(map(str, ids)), "format": "json"}))
    pages = ((res or {}).get("query") or {}).get("pages", {})
    for pid in ids:
        page = pages.get(str(pid)) or {}
        text = (page.get("extract") or "").strip()
        desc = (page.get("description") or "").casefold()
        probe = (desc + " " + text[:400]).casefold()
        if len(text) < 40 or not any(w in probe for w in MUSIC_WORDS):
            continue
        if re.search(r"albüm|album|single|tekli|şarkısı|song\b|anlam ayrım|disambiguation|referred to by|film|dizisi", desc):
            continue                                       # sanatçı değil: albüm / şarkı / anlam ayrımı sayfası
        return {"name": re.sub(r"\s*\([^)]*\)", "", page.get("title") or name), "description": page.get("description"),
                "text": text, "lang": lang, "image": (page.get("thumbnail") or {}).get("source"),
                "url": "https://%s.wikipedia.org/?curid=%s" % (lang, pid)}
    return None


def _artist_online(name):
    for lang in ("tr", "en"):
        info = _wiki(lang, name)
        if info:
            return info
    return None


async def _artist_one(name):
    name = _first_artist(clean(name))
    if len(name) < 2:
        return None
    path = _cache_path(ART_DIR, _fold(name))
    cached = _read_cache(path)
    if cached is None:
        found = await asyncio.to_thread(_artist_online, name)
        cached = found or {"miss": True}
        _write_cache(path, cached)
    return None if cached.get("miss") else cached


async def artist(name, alt=""):
    """Sanatçı bilgisi. alt: etiketler ters yazılmışsa (sanatçı adı "şarkı adı" alanında) denenecek ikinci ad."""
    shown = _first_artist(clean(name)) or _first_artist(clean(alt))
    try:
        for cand in (name, alt):
            info = await _artist_one(cand) if cand else None
            if info:
                return dict(info, found=True)
    except Busy as e:
        log.info("sanatçı servisi meşgul (%s): %s", shown, e)
        return {"name": shown, "text": "", "found": False, "error": "busy"}
    except Exception as e:  # noqa: BLE001
        log.info("sanatçı bilgisi alınamadı (%s): %s", shown, e)
        return {"name": shown, "text": "", "found": False, "error": "offline"}
    return {"name": shown, "text": "", "found": False}
