#!/usr/bin/env python3
"""PeppyMeter / Volumio "genişletilmiş" (1280x720) tema paketini ekler.

Paket klasöründeki meters.txt okunur; resimleri tam olan temalar frontend/meters/<hedef>/ klasörüne kopyalanır
ve meters.json'a "<önek><ad>" adıyla yazılır. Bu temalarda koordinatlar ölçeklenmez ("native": true):
  - ibre merkezi / çubuk konumu göstergenin (meter.x, meter.y) köşesine göredir
  - screen.bgr tam ekran arka plandır; albüm kapağı, şarkı / sanatçı, süre, ses biçimi yazıları onun üstüne çizilir

Kullanım:  python3 tools/import_meters.py ~/reference/1280x720_custom_3 [hedef=amp] [önek=amp-]
"""
import configparser
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
METERS = ROOT / "frontend" / "meters"


def value(v):
    v = v.split("#")[0].strip()
    if v.lower() in ("true", "false"):
        return v.lower() == "true"
    parts = [p.strip() for p in v.split(",")]
    conv = []
    for p in parts:
        try:
            conv.append(int(p))
        except ValueError:
            try:
                conv.append(float(p))
            except ValueError:
                conv.append(p)
    return conv[0] if len(conv) == 1 else conv


def main(src, sub="amp", prefix="amp-"):
    src = Path(src).expanduser()
    cp = configparser.RawConfigParser(inline_comment_prefixes=None, strict=False)
    cp.optionxform = str
    cp.read(src / "meters.txt", encoding="utf-8")
    out_dir = METERS / sub
    out_dir.mkdir(exist_ok=True)
    db = json.load(open(METERS / "meters.json"))
    added, skipped = [], []
    for name in cp.sections():
        c = {k: value(v) for k, v in cp.items(name) if v.strip()}
        files = [c.get(k) for k in ("bgr.filename", "fgr.filename", "indicator.filename", "screen.bgr") if c.get(k)]
        missing = [f for f in files if not (src / f).exists()]
        if missing or "_dummy.png" in files:
            skipped.append((name, missing or ["yalnız spektrum ekranı"]))
            continue
        for f in files:
            shutil.copy2(src / f, out_dir / f)
        c["dir"] = sub + "/"
        c["native"] = True
        db[prefix + name] = c
        added.append(prefix + name)
    json.dump(db, open(METERS / "meters.json", "w"), indent=1, ensure_ascii=False)
    print("eklendi:", ", ".join(added))
    for n, why in skipped:
        print("atlandı:", n, "-", ", ".join(why))


if __name__ == "__main__":
    main(*sys.argv[1:])
