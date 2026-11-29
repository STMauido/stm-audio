"""Android uygulaması (APK) bilgisi: GitHub'daki herkese açık depodan son sürümün adı ve doğrudan indirme adresi.

Cihaz APK'yı indirmez, saklamaz: yalnız GitHub'a "son sürüm hangisi" diye sorar. Ekrandaki / web sayfasındaki karekod
bu doğrudan indirme adresini taşır; telefonla okutulunca APK telefona iner. Depo adı Dış servisler'den değiştirilebilir.
"""
import json
import logging
import time
import urllib.error
import urllib.request

import services

log = logging.getLogger("android_app")

TTL_S = 24 * 3600                # GitHub'a kendiliğinden günde bir sorulur; "Sürümü denetle" düğmesi hemen sorar (refresh)
FAIL_TTL_S = 2 * 60              # yanıt alınamadıysa kısa süre sonra yeniden denenir

_cache = {"repo": None, "at": 0.0, "ok": False, "info": None}


def _fetch(repo):
    req = urllib.request.Request("https://api.github.com/repos/%s/releases/latest" % repo,
                                 headers={"User-Agent": services.AGENT, "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        rel = json.load(r)
    apks = [a for a in rel.get("assets") or [] if a.get("name", "").lower().endswith(".apk")]
    if not apks:
        raise RuntimeError("Son sürümde APK dosyası yok")
    a = apks[0]
    return {"version": (rel.get("tag_name") or "").lstrip("vV"), "name": a["name"], "size": a.get("size") or 0,
            "url": a["browser_download_url"], "page": rel.get("html_url") or "https://github.com/%s/releases/latest" % repo,
            "date": (rel.get("published_at") or "")[:10]}


def info(force=False):
    """{"ok", "repo", "version", "name", "size", "url", "page", "date", "error"?}. url = karekoddaki indirme adresi."""
    repo = services.get("android_app").strip().strip("/")
    now = time.monotonic()
    c = _cache
    fresh = c["repo"] == repo and now - c["at"] < (TTL_S if c["ok"] else FAIL_TTL_S)
    if fresh and not force:
        return c["info"]
    try:
        out = {"ok": True, "repo": repo, **_fetch(repo)}
        c.update(repo=repo, at=now, ok=True, info=out)
    except Exception as e:  # noqa: BLE001
        err = "HTTP %d" % e.code if isinstance(e, urllib.error.HTTPError) else str(getattr(e, "reason", e))[:120]
        log.info("Android uygulaması bilgisi alınamadı (%s): %s", repo, err)
        prev = c["info"] if c["repo"] == repo and c["info"] and c["info"].get("url") else None
        if prev:                 # son bilinen adres kullanılmaya devam eder
            out = {**prev, "stale": True, "error": err}
        else:                    # GitHub'a ulaşılamadı: karekod sürüm sayfasını açar
            page = "https://github.com/%s/releases/latest" % repo
            out = {"ok": False, "repo": repo, "version": "", "name": "", "size": 0, "url": page, "page": page, "date": "", "error": err}
        c.update(repo=repo, at=now, ok=False, info=out)
    return out
