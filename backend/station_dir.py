"""İstasyon dizini: radio-browser.info (gönüllülerin tuttuğu açık dizin, ~50 bin istasyon) içinde ada / ülkeye / türe göre
arama ve bulunan istasyonu tek dokunuşla listeye ekleme (ad, yayın adresi, tür ve logo birlikte gelir).

Dizin birkaç sunucudan yayınlanır; biri yanıt vermezse sıradaki denenir, çalışan hatırlanır. Aramalar 10 dk bellekte tutulur.
"""
import json
import logging
import time
import urllib.parse
import urllib.request

from radio import RadioError, load_stations

log = logging.getLogger("station_dir")

HOSTS = ["de1.api.radio-browser.info", "de2.api.radio-browser.info", "fi1.api.radio-browser.info",
         "nl1.api.radio-browser.info", "all.api.radio-browser.info"]
AGENT = "STM.audio/1.0 (CM5 Media Hub)"
CACHE_S = 600
MAX_LOGO = 8 * 1024 * 1024
_cache = {}          # (yol, parametreler) -> (an, sonuç)
_seen = {}           # uuid -> istasyon (son aramalarda görülenler: eklerken istemciye güvenmeden buradan alınır)
_good = None         # son çalışan sunucu


def _get(path, params=None, timeout=8):
    """Dizinden JSON getir; sunucular sırayla denenir."""
    global _good
    qs = ("?" + urllib.parse.urlencode(params)) if params else ""
    last = None
    for host in ([_good] if _good else []) + [h for h in HOSTS if h != _good]:
        try:
            req = urllib.request.Request("https://%s/json/%s%s" % (host, path, qs), headers={"User-Agent": AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.loads(r.read(4 * 1024 * 1024))
            _good = host
            return data
        except Exception as e:  # noqa: BLE001
            last = e
            if _good == host:
                _good = None
    log.info("istasyon dizinine ulaşılamadı: %s", last)
    raise RadioError("İstasyon dizinine ulaşılamadı; biraz sonra yeniden dene", 502)


def _norm(url):
    return (url or "").strip().rstrip("/").lower()


def _item(s, have):
    url = (s.get("url_resolved") or s.get("url") or "").strip()
    tags = [t.strip() for t in (s.get("tags") or "").split(",") if t.strip()][:4]
    return {"uuid": s.get("stationuuid"), "name": " ".join((s.get("name") or "").split())[:80], "url": url,
            "favicon": (s.get("favicon") or "").strip() or None, "tags": tags, "country": s.get("countrycode") or "",
            "codec": (s.get("codec") or "").upper(), "bitrate": s.get("bitrate") or 0, "votes": s.get("votes") or 0,
            "added": _norm(url) in have or _norm(s.get("url")) in have}


def search(q="", country="", tag="", offset=0, limit=40):
    """Dizinde ara: en çok dinlenenler önce. {"items": [...], "more": bool}"""
    q, country, tag = (q or "").strip()[:60], (country or "").strip().upper()[:2], (tag or "").strip().lower()[:40]
    limit, offset = max(1, min(int(limit), 60)), max(0, int(offset))
    params = {"order": "clickcount", "reverse": "true", "hidebroken": "true", "limit": limit + 1, "offset": offset}
    if q:
        params["name"] = q
    if country:
        params["countrycode"] = country
    if tag:
        params["tag"] = tag
    key = ("search", tuple(sorted(params.items())))
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_S:
        raw = hit[1]
    else:
        raw = _get("stations/search", params)
        if len(_cache) > 200:
            _cache.clear()
        _cache[key] = (time.monotonic(), raw)
    have = {_norm(s.get("url")) for s in load_stations()}
    items, urls = [], set()
    for s in raw[:limit]:
        it = _item(s, have)
        if not it["uuid"] or not it["name"] or not it["url"].startswith(("http://", "https://")) or _norm(it["url"]) in urls:
            continue
        urls.add(_norm(it["url"]))
        items.append(it)
        _seen[it["uuid"]] = it
    if len(_seen) > 3000:
        for k in list(_seen)[:1000]:
            _seen.pop(k, None)
    return {"items": items, "more": len(raw) > limit, "offset": offset + limit}


def _fetch_logo(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 " + AGENT})
    with urllib.request.urlopen(req, timeout=8) as r:
        data = r.read(MAX_LOGO + 1)
    return data if len(data) <= MAX_LOGO else None


def add(radio, uuid):
    """Dizindeki istasyonu listeye ekle (logo gelirse onunla). Zaten varsa onu döndürür."""
    it = _seen.get(uuid)
    if not it:
        found = _get("stations/byuuid/" + urllib.parse.quote(str(uuid), safe=""))
        if not found:
            raise RadioError("İstasyon dizinde bulunamadı", 404)
        it = _item(found[0], set())
    for s in load_stations():
        if _norm(s.get("url")) == _norm(it["url"]):
            return {"id": s["id"], "name": s["name"], "existing": True}
    genre = it["tags"][0].title() if it["tags"] else ""
    st = radio.add_station(it["name"], it["url"], genre)
    if it["favicon"] and it["favicon"].startswith(("http://", "https://")):
        try:
            data = _fetch_logo(it["favicon"])
            if data:
                st = radio.set_logo(st["id"], data)
        except Exception as e:  # noqa: BLE001  (logo yoksa baş harfli kutucuk kalır)
            log.info("logo alınamadı (%s): %s", it["name"], e)
    try:
        _get("url/" + urllib.parse.quote(str(uuid), safe=""), timeout=4)      # dizine "dinlendi" bildirimi (sıralamayı besler)
    except RadioError:
        pass
    return st
