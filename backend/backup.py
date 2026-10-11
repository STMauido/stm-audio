"""Yedekleme ve geri yükleme: kullanıcının cihazda biriktirdiği ayar ve listeler tek bir .zip dosyasında.

Yedeğe girenler (hepsi data/ altında, toplamı birkaç yüz KB): ayarlar (ekolayzır, ekran, LED, spektrum...), radyo istasyonları
ve logoları, müzik favorileri, kaldığı yerler, kumanda (IR) tuşları, oda düzeltme, eşleşmiş cihazlar.
Girmeyenler: önbellekler (kapak küçükleri, sözler, sanatçı bilgisi), tarayıcı profilleri (webapps: YouTube / Spotify
oturumları, yüzlerce MB), GitHub anahtarı ve https sertifikası (gizli; cihazda yeniden üretilir / girilir), güncelleme durumu.

Yedek, takılı bir diske (USB / SSD: <disk>/STM.audio-yedek/) yazılır ya da web kumandadan indirilir.
Geri yükleme dosyaları yerine koyar ve arka ucu yeniden başlatır (ayarlar açılışta okunur).
"""
import io
import json
import logging
import os
import time
import zipfile
from pathlib import Path

from storage import mounted

log = logging.getLogger("backup")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
FOLDER = "STM.audio-yedek"
# data/ altından yedeğe giren dosya ve klasörler
FILES = ["settings.json", "stations.json", "music_favorites.json", "playlists.json", "radio_history.json", "music_state.json", "radio_state.json", "remote.json",
         "clients.json", "video_state.json", "video_meta.json", "mheq.bin", "alsaequal.bin"]
DIRS = ["logos", "room"]
MAX_SIZE = 40 * 1024 * 1024


def _version():
    try:
        return (ROOT / "VERSION").read_text().strip()
    except OSError:
        return "?"


def _entries():
    out = []
    for name in FILES:
        p = DATA / name
        if p.is_file():
            out.append((name, p))
    for d in DIRS:
        base = DATA / d
        if base.is_dir():
            for p in sorted(base.rglob("*")):
                if p.is_file():
                    out.append((str(p.relative_to(DATA)), p))
    return out


def summary():
    """Yedeğe ne girecek: sayılar (arayüzde gösterilir)."""
    def load(name, default):
        try:
            return json.loads((DATA / name).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return default
    stations = load("stations.json", [])
    stations = stations.get("stations", stations) if isinstance(stations, dict) else stations
    favs = load("music_favorites.json", [])
    logos = len(list((DATA / "logos").glob("*"))) if (DATA / "logos").is_dir() else 0
    size = sum(p.stat().st_size for _n, p in _entries())
    return {"stations": len(stations or []), "logos": logos, "favorites": len(favs or []), "size": size, "version": _version()}


def make():
    """Yedek dosyasının içeriği (bytes) ve adı."""
    entries = _entries()
    manifest = {"app": "stm-audio", "format": 1, "version": _version(), "created": time.time(),
                "host": os.uname().nodename, "files": [n for n, _p in entries]}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=1))
        for name, path in entries:
            z.write(path, "data/" + name)
    return buf.getvalue(), "stm-audio-yedek-%s.zip" % time.strftime("%Y%m%d-%H%M")


def _allowed(name):
    """Yedekten yalnız bilinen dosyalar çıkarılır (yol oyunlarına ve yabancı dosyalara karşı)."""
    if not name.startswith("data/") or ".." in name or name.endswith("/"):
        return None
    rel = name[5:]
    if rel in FILES:
        return rel
    top, _, rest = rel.partition("/")
    if top in DIRS and rest and "/" not in rest and not rest.startswith("."):
        return rel
    return None


def inspect(data):
    """Yedek dosyasını doğrula: {"version", "created", "host", "files"}; geçersizse ValueError."""
    if len(data) > MAX_SIZE:
        raise ValueError("Dosya çok büyük; bu bir STM.audio yedeği değil")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            manifest = json.loads(z.read("manifest.json").decode("utf-8"))
            names = [n for n in z.namelist() if _allowed(n)]
    except (zipfile.BadZipFile, KeyError, ValueError):
        raise ValueError("Bu dosya bir STM.audio yedeği değil")
    if manifest.get("app") != "stm-audio" or "data/settings.json" not in names:
        raise ValueError("Bu dosya bir STM.audio yedeği değil")
    return {"version": manifest.get("version"), "created": manifest.get("created"), "host": manifest.get("host"), "files": len(names)}


def restore(data):
    """Yedeği yerine koy. Önce şimdiki dosyalar data/.geri-yukleme-oncesi.zip olarak saklanır (yanlış yedek seçilirse dönüş yolu)."""
    info = inspect(data)
    try:
        before, _name = make()
        (DATA / ".geri-yukleme-oncesi.zip").write_bytes(before)
    except OSError as e:
        log.warning("geri yükleme öncesi kopya alınamadı: %s", e)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        # yedekte logos / room varsa klasör yedekteki haliyle birebir olsun: artık dosyalar kalmasın
        present = {n[5:].split("/")[0] for n in z.namelist() if _allowed(n) and "/" in n[5:]}
        for d in present:
            base = DATA / d
            if base.is_dir():
                for p in base.iterdir():
                    if p.is_file():
                        p.unlink()
        for n in z.namelist():
            rel = _allowed(n)
            if not rel:
                continue
            dest = DATA / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_name(dest.name + ".tmp")
            tmp.write_bytes(z.read(n))
            tmp.replace(dest)
    log.info("yedek geri yüklendi: sürüm %s, %s dosya", info["version"], info["files"])
    return info


# ---------------------------------------------------------------- diskler
def targets():
    """Yedek yazılabilecek takılı diskler."""
    out = []
    for name, v in sorted(mounted().items()):
        if v.get("readonly") or str(v.get("dev", "")).startswith("/dev/sr"):
            continue
        try:
            st = os.statvfs(v["path"])
            free = st.f_bavail * st.f_frsize
        except OSError:
            continue
        out.append({"id": v["path"], "name": name, "kind": v.get("kind", "disk"), "free": free})
    return out


def found():
    """Takılı disklerdeki yedekler (en yeni önce)."""
    out = []
    for t in targets():
        base = Path(t["id"]) / FOLDER
        try:
            files = sorted(base.glob("*.zip"))
        except OSError:
            continue
        for f in files:
            try:
                st = f.stat()
                info = inspect(f.read_bytes()) if st.st_size <= MAX_SIZE else None
            except (OSError, ValueError):
                continue
            if info:
                out.append({"path": str(f), "name": f.name, "disk": t["name"], "size": st.st_size,
                            "created": info["created"] or st.st_mtime, "version": info["version"]})
    out.sort(key=lambda b: b["created"], reverse=True)
    return out


def save_to(target):
    ok = {t["id"]: t for t in targets()}
    if target not in ok:
        raise ValueError("Disk bulunamadı")
    data, name = make()
    base = Path(target) / FOLDER
    try:
        base.mkdir(exist_ok=True)
        tmp = base / (name + ".tmp")
        with open(tmp, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        tmp.replace(base / name)
    except OSError as e:
        raise ValueError("Diske yazılamadı: %s" % (e.strerror or e))
    return {"path": str(base / name), "name": name, "disk": ok[target]["name"], "size": len(data)}


def read_from(path):
    """Diskteki bir yedeği oku (yalnız takılı disklerin yedek klasöründen)."""
    p = Path(path).resolve()
    if not any(p.parent == (Path(t["id"]) / FOLDER).resolve() for t in targets()) or p.suffix != ".zip":
        raise ValueError("Yedek bulunamadı")
    try:
        return p.read_bytes()
    except OSError as e:
        raise ValueError("Yedek okunamadı: %s" % (e.strerror or e))
