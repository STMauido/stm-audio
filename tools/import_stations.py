#!/usr/bin/env python3
"""Eski cihazın istasyon listesini (runtime_stations.json) data/stations.json'a aktarır
ve logoları data/logos/ altına indirir. Var olan istasyonlar (aynı URL) tekrar eklenmez.

Kullanım: python3 tools/import_stations.py [eski_liste.json]
"""
import json
import mimetypes
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
LOGOS = DATA / "logos"
STATIONS = DATA / "stations.json"
DEFAULT_SRC = Path.home() / "reference/raspberry_smart_clock/runtime_stations.json"


def download_logo(url, station_id):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (CM5 Media Hub)"})
        with urllib.request.urlopen(req, timeout=15) as r:
            data = r.read()
            ctype = r.headers.get_content_type()
    except Exception as e:  # noqa: BLE001 - logo indirilemezse istasyon yine eklenir
        print(f"   logo indirilemedi: {e}")
        return None
    if not ctype.startswith("image/"):
        print(f"   logo resim değil ({ctype})")
        return None
    ext = mimetypes.guess_extension(ctype) or ".img"
    name = f"{station_id}{'.jpg' if ext == '.jpe' else ext}"
    (LOGOS / name).write_bytes(data)
    return name


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    old = json.loads(src.read_text(encoding="utf-8"))
    LOGOS.mkdir(parents=True, exist_ok=True)
    stations = json.loads(STATIONS.read_text(encoding="utf-8")) if STATIONS.exists() else []
    known = {s["url"] for s in stations}

    added = 0
    for s in old:
        if s["url"] in known:
            continue
        print(f"+ {s['name']}")
        stations.append({
            "id": s["id"],
            "name": s["name"],
            "url": s["url"],
            "logo": download_logo(s["logoUrl"], s["id"]) if s.get("logoUrl") else None,
            "genre": "",
            "favorite": False,
        })
        added += 1

    STATIONS.write_text(json.dumps(stations, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{added} istasyon eklendi, toplam {len(stations)} -> {STATIONS}")


if __name__ == "__main__":
    main()
