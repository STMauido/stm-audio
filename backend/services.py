"""Dış servis adresleri (web sayfası: Ayarlar > Sistem > Dış servisler). Bir servis kapanır ya da adres değişirse kod
değişmeden buradan düzeltilir. Boş bırakılan alan varsayılana döner. "Dene" düğmesi adrese küçük bir istek atıp yanıtı ölçer."""
import time
import urllib.error
import urllib.parse
import urllib.request

import settings_store

# id -> (ad, ne işe yarar, varsayılan)
SERVICES = {
    "saver_photo": ("Ekran koruyucu resimleri", "Rastgele manzara resmi veren adres (1280x720)", "https://picsum.photos/1280/720"),
    "radio_dir": ("İstasyon dizini", "radio-browser sunucusu; virgülle birden çok yazılabilir", "all.api.radio-browser.info"),
    "lyrics": ("Şarkı sözleri", "LRCLIB arama adresi", "https://lrclib.net/api/search"),
    "wiki": ("Sanatçı bilgisi", "Vikipedi; {lang} dil kodu (tr / en) yerine geçer", "https://{lang}.wikipedia.org/w/api.php"),
    "musicbrainz": ("CD bilgileri", "MusicBrainz web servisi", "https://musicbrainz.org/ws/2"),
    "itunes": ("Kapak arama (iTunes)", "Kayıt düzenleyicide kapak ve şarkı bilgisi", "https://itunes.apple.com/search"),
    "deezer": ("Kapak arama (Deezer)", "Kayıt düzenleyicide kapak ve şarkı bilgisi", "https://api.deezer.com"),
    "android_app": ("Android uygulaması", "APK'nın yayınlandığı GitHub deposu (sahip/ad); karekod son sürümü indirir", "STMauido/stm-audio-app"),
}
DEFAULTS = {k: v[2] for k, v in SERVICES.items()}
AGENT = "STM.audio/1.0 (CM5 media player)"


def get(name):
    v = (settings_store.get("services").get(name) or "").strip()
    return v or DEFAULTS[name]


def hosts_from(value):
    """Virgülle ayrılmış adreslerden benzersiz sunucu adları."""
    out = []
    for part in value.split(","):
        p = part.strip()
        h = p and urllib.parse.urlparse(p if "://" in p else "https://" + p).hostname
        if h and h not in out:
            out.append(h)
    return out


def hosts(name="radio_dir"):
    """Adres alanından sunucu adları ("https://x/y" yazılsa da yalnız ad alınır)."""
    return hosts_from(get(name))


def listing():
    return {"items": [{"id": k, "name": v[0], "desc": v[1], "default": v[2], "value": get(k), "custom": get(k) != v[2]}
                      for k, v in SERVICES.items()]}


def _probe_url(name, value):
    v = value.rstrip("/")
    if name == "saver_photo":
        return v + ("&" if "?" in v else "?") + "random=%d" % time.time()
    if name == "radio_dir":
        h = hosts_from(value)
        return "https://%s/json/stats" % (h[0] if h else value)
    if name == "lyrics":
        return v + "?" + urllib.parse.urlencode({"q": "test"})
    if name == "wiki":
        return v.replace("{lang}", "tr") + "?action=query&meta=siteinfo&format=json"
    if name == "musicbrainz":
        return v + "/artist?query=test&limit=1&fmt=json"
    if name == "itunes":
        return v + "?" + urllib.parse.urlencode({"term": "test", "limit": 1})
    if name == "deezer":
        return v + "/search?" + urllib.parse.urlencode({"q": "test", "limit": 1})
    if name == "android_app":
        return "https://api.github.com/repos/%s/releases/latest" % v.strip("/")
    return v


def test(name, value=None):
    """Adrese küçük bir istek: çalışıyor mu, ne kadar sürdü."""
    if name not in SERVICES:
        raise KeyError(name)
    url = _probe_url(name, (value or "").strip() or get(name))
    t0 = time.monotonic()
    try:
        req = urllib.request.Request(url, headers={"User-Agent": AGENT})
        with urllib.request.urlopen(req, timeout=10) as r:
            r.read(2048)
            code = r.status
        return {"ok": 200 <= code < 400, "status": code, "ms": round((time.monotonic() - t0) * 1000), "url": url}
    except urllib.error.HTTPError as e:
        return {"ok": False, "status": e.code, "ms": round((time.monotonic() - t0) * 1000), "url": url, "error": "HTTP %d" % e.code}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "status": None, "ms": round((time.monotonic() - t0) * 1000), "url": url, "error": str(getattr(e, "reason", e))[:120]}
