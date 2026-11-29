"""İstasyon dizini: radio-browser.info (gönüllülerin tuttuğu açık dizin, ~50 bin istasyon) içinde ada / ülkeye / türe göre
arama ve bulunan istasyonu tek dokunuşla listeye ekleme (ad, yayın adresi, tür ve logo birlikte gelir).

Dizin birkaç sunucudan yayınlanır ve sunucular zamanla değişir (2025'te de1 dışındakiler kapandı): dizinin önerdiği gibi
önce resmi liste sorulur (all.api.radio-browser.info'nun DNS kayıtları + ters adları), sonra bilinen adlar denenir.
Biri yanıt vermezse sıradaki denenir, çalışan hatırlanır. Aramalar 10 dk bellekte tutulur.
"""
import json
import logging
import socket
import time
import urllib.parse
import urllib.request

import services
from radio import RadioError, load_stations

log = logging.getLogger("station_dir")

POOL = "all.api.radio-browser.info"                 # DNS kayıtları = o an çalışan sunucular
FALLBACK = ["de1.api.radio-browser.info", "de2.api.radio-browser.info", "fi1.api.radio-browser.info", POOL]
HOSTS_TTL_S = 3600
AGENT = "STM.audio/1.0 (CM5 Media Hub)"
CACHE_S = 600
MAX_LOGO = 8 * 1024 * 1024
_cache = {}          # (yol, parametreler) -> (an, sonuç)
_seen = {}           # uuid -> istasyon (son aramalarda görülenler: eklerken istemciye güvenmeden buradan alınır)
_good = None         # son çalışan sunucu
_hosts = (0.0, [])   # (an, resmi listeden bulunan sunucu adları)


def _servers():
    """Denenecek sunucular: son çalışan, resmi listedekiler, sonra bilinen adlar."""
    global _hosts
    if time.monotonic() - _hosts[0] > HOSTS_TTL_S or not _hosts[1]:
        found = []
        try:
            for ip in sorted({a[4][0] for a in socket.getaddrinfo(POOL, 443, proto=socket.IPPROTO_TCP)}):
                try:
                    name = socket.gethostbyaddr(ip)[0]
                except OSError:
                    continue
                if name.endswith(".radio-browser.info") and name not in found:
                    found.append(name)
        except OSError:
            pass
        _hosts = (time.monotonic(), found)
    out = []
    custom = services.hosts("radio_dir")                # Ayarlar > Dış servisler: elle yazılan sunucu önce denenir
    if custom == [POOL]:
        custom = []
    for h in custom + ([_good] if _good else []) + _hosts[1] + FALLBACK:
        if h and h not in out:
            out.append(h)
    return out


def _get(path, params=None, timeout=8):
    """Dizinden JSON getir; sunucular sırayla denenir."""
    global _good
    qs = ("?" + urllib.parse.urlencode(params)) if params else ""
    last = None
    for attempt in range(2):                         # dizin ara sıra tek isteği düşürüyor: kısa aradan sonra bir tur daha
        if attempt:
            time.sleep(0.8)
        for host in _servers():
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
            "codec": "" if (s.get("codec") or "").upper() == "UNKNOWN" else (s.get("codec") or "").upper(),
            "bitrate": s.get("bitrate") or 0, "votes": s.get("votes") or 0, "clicks": s.get("clickcount") or 0,
            "added": _norm(url) in have or _norm(s.get("url")) in have}


def _query(params):
    key = ("search", tuple(sorted(params.items())))
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < CACHE_S:
        return hit[1]
    raw = _get("stations/search", params)
    if len(_cache) > 200:
        _cache.clear()
    _cache[key] = (time.monotonic(), raw)
    return raw


def search(q="", country="", tag="", offset=0, limit=40):
    """Dizinde ara: en çok dinlenenler önce. {"items": [...], "more": bool}
    tag birden çok etiket olabilir ("folk|türkü|halk"): her biri ayrı sorulur, sonuçlar birleştirilir (Türk
    istasyonlarında tür etiketleri dağınık: aynı tür için İngilizce ve Türkçe adlar kullanılmış)."""
    q, country = (q or "").strip()[:60], (country or "").strip().upper()[:2]
    tags = [t.strip().lower()[:40] for t in (tag or "").split("|") if t.strip()][:5]
    limit, offset = max(1, min(int(limit), 60)), max(0, int(offset))
    base = {"order": "clickcount", "reverse": "true", "hidebroken": "true"}
    if q:
        base["name"] = q
    if country:
        base["countrycode"] = country
    if len(tags) > 1:                                # birleşik arama: sayfalama yok, en çok dinlenen ilk 60
        seen, raw = set(), []
        for t in tags:
            for st in _query(dict(base, tag=t, limit=60, offset=0)):
                if st.get("stationuuid") not in seen:
                    seen.add(st.get("stationuuid"))
                    raw.append(st)
        raw.sort(key=lambda st: st.get("clickcount") or 0, reverse=True)
        raw, more, nxt = raw[:60], False, 0
    else:
        if tags:
            base["tag"] = tags[0]
        raw = _query(dict(base, limit=limit + 1, offset=offset))
        more, nxt = len(raw) > limit, offset + limit
        raw = raw[:limit]
    have = {_norm(s.get("url")) for s in load_stations()}
    items, urls = [], set()
    for s in raw:
        it = _item(s, have)
        if not it["uuid"] or not it["name"] or not it["url"].startswith(("http://", "https://")) or _norm(it["url"]) in urls:
            continue
        urls.add(_norm(it["url"]))
        items.append(it)
        _seen[it["uuid"]] = it
    if len(_seen) > 3000:
        for k in list(_seen)[:1000]:
            _seen.pop(k, None)
    return {"items": items, "more": more, "offset": nxt}


def _fetch_logo(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 " + AGENT})
    with urllib.request.urlopen(req, timeout=8) as r:
        data = r.read(MAX_LOGO + 1)
    return data if len(data) <= MAX_LOGO else None


def _lookup(uuid):
    it = _seen.get(uuid)
    if not it:
        found = _get("stations/byuuid/" + urllib.parse.quote(str(uuid), safe=""))
        if not found:
            raise RadioError("İstasyon dizinde bulunamadı", 404)
        it = _item(found[0], set())
        _seen[uuid] = it
    return it


def _clicked(uuid):
    try:
        _get("url/" + urllib.parse.quote(str(uuid), safe=""), timeout=4)      # dizine "dinlendi" bildirimi (sıralamayı besler)
    except RadioError:
        pass


def lookup_for_play(uuid):
    """Eklemeden çalmak için istasyon bilgisi (+ dizine "dinlendi" bildirimi). Listede zaten varsa {"id": ...} da döner."""
    it = _lookup(uuid)
    _clicked(uuid)
    for s in load_stations():
        if _norm(s.get("url")) == _norm(it["url"]):
            return dict(it, id=s["id"])
    return it


def countries():
    """Ülkeler (istasyon sayısına göre): [{"code", "name", "count"}]. Gün boyu bellekte tutulur."""
    key = ("countries",)
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < 24 * 3600:
        return hit[1]
    raw = _get("countries", {"order": "stationcount", "reverse": "true", "hidebroken": "true"})
    out = [{"code": (c.get("iso_3166_1") or "").upper(), "name": c.get("name") or "", "count": c.get("stationcount") or 0}
           for c in raw if len(c.get("iso_3166_1") or "") == 2 and (c.get("stationcount") or 0) >= 3]
    out = {"items": out}
    _cache[key] = (time.monotonic(), out)
    return out


def add(radio, uuid):
    """Dizindeki istasyonu listeye ekle (logo gelirse onunla). Zaten varsa onu döndürür.
    Eklenen istasyon o an geçici çalınıyorsa çalan kayıt listedekine geçer."""
    it = _lookup(uuid)
    for s in load_stations():
        if _norm(s.get("url")) == _norm(it["url"]):
            radio.adopt_temp(it["url"], s["id"])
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
    radio.adopt_temp(it["url"], st["id"])
    _clicked(uuid)
    return st
