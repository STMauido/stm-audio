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
FILES = ["settings.json", "stations.json", "music_favorites.json", "playlists.json", "radio_history.json", "listening.json", "music_state.json", "radio_state.json", "remote.json", "remote_layouts.json",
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
                            "created": info["created"] or st.st_mtime, "version": info["version"],
                            "auto": f.name.startswith(AUTO_PREFIX)})
    out.sort(key=lambda b: b["created"], reverse=True)
    return out


def save_to(target, prefix=""):
    ok = {t["id"]: t for t in targets()}
    if target not in ok:
        raise ValueError("Disk bulunamadı")
    data, name = make()
    name = prefix + name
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


# ---------------------------------------------------------------- otomatik yedek (haftada bir)
# Ayar: settings "backup".auto. Takılı diske (SSD öncelikli, yoksa USB) <disk>/STM.audio-yedek/otomatik-...zip; son
# AUTO_KEEP otomatik yedek kalır, elle alınanlara dokunulmaz. Disk takılı değilse sonraki denemede (6 saatte bir) alınır.
AUTO_PREFIX = "otomatik-"
AUTO_KEEP = 4
AUTO_EVERY = 7 * 24 * 3600
AUTO_STATE = DATA / "backup_auto.json"


def auto_state():
    try:
        return json.loads(AUTO_STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def auto_save():
    """Otomatik yedeği al ve eskileri temizle. Döndürür: kayıt bilgisi ya da None (uygun disk yok)."""
    disks = sorted(targets(), key=lambda t: ({"ssd": 0, "usb": 1}.get(t["kind"], 2), t["name"]))
    disks = [t for t in disks if t["free"] > 50 * 1024 * 1024]
    if not disks:
        return None
    res = save_to(disks[0]["id"], AUTO_PREFIX)
    base = Path(disks[0]["id"]) / FOLDER
    autos = sorted(base.glob(AUTO_PREFIX + "*.zip"), key=lambda f: f.stat().st_mtime, reverse=True)
    for old in autos[AUTO_KEEP:]:
        try:
            old.unlink()
        except OSError:
            pass
    st = {"last": time.time(), "disk": res["disk"], "name": res["name"]}
    tmp = AUTO_STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(st, ensure_ascii=False), encoding="utf-8")
    tmp.replace(AUTO_STATE)
    log.info("otomatik yedek alındı: %s / %s", res["disk"], res["name"])
    return st


async def auto_loop():
    import asyncio
    import settings_store
    await asyncio.sleep(300)                          # açılıştan 5 dk sonra (diskler bağlanmış olsun)
    while True:
        try:
            if settings_store.get("backup").get("auto", True) and time.time() - auto_state().get("last", 0) > AUTO_EVERY:
                await asyncio.to_thread(auto_save)
        except Exception as e:  # noqa: BLE001
            log.warning("otomatik yedek alınamadı: %s", e)
        await asyncio.sleep(6 * 3600)
