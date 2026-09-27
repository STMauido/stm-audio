#!/usr/bin/env python3
"""Güncelleme yürütücüsü: arka uçtan BAĞIMSIZ çalışır (systemd-run --user ile ayrı bir birim olarak başlatılır),
böylece güncelleme sırasında arka uç yeniden başlarken yarıda kalmaz.

Arka uç (backend/updater.py) bu dosyayı önce /tmp'ye kopyalar: güncelleme bu dosyanın kendisini de değiştirebilir.
Proje modüllerini içe aktarmaz; yalnız standart kütüphane kullanır.

  --mode install  : yedekle -> indir -> aç -> dosyaları değiştir (data/ ve .venv/ hariç) -> gerekirse pip ->
                    arayüzü derle -> arka ucu yeniden başlat -> yeni sürüm açıldı mı doğrula.
                    Doğrulanamazsa yedekten eski sürüme döner.
  --mode rollback : en son yedeği geri yükler (önceki sürüme dön).

İlerleme data/update_status.json'a yazılır; arka uç bunu ekranlara iletir.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
from pathlib import Path

ROOT = Path("/home/can/mediaplayer")
WORK = Path("/home/can/mediaplayer-update")         # proje dışında: dosya eşitlemesi (rsync --delete) silmesin
BACKUPS = WORK / "backups"
STAGING = WORK / "staging"
STATUS = ROOT / "data" / "update_status.json"
PY = ROOT / ".venv" / "bin" / "python"
PIP = ROOT / ".venv" / "bin" / "pip"
KEEP_BACKUPS = 3
VERIFY_TIMEOUT = 90
# Güncellemede dokunulmayanlar: kullanıcı verisi, Python ortamı, derlenmiş arayüz (yeniden derlenir), geliştirme deposu
EXCLUDES = ["/data/", "/.venv/", "/.git/", "/frontend/index.html", "__pycache__/"]
BACKEND_PATTERN = "^/home/can/mediaplayer/\\.venv/bin/python3? /home/can/mediaplayer/\\.venv/bin/uvicorn"

state = {}


def status(stage, percent, message="", running=True, ok=None, **extra):
    state.update({"running": running, "stage": stage, "percent": percent, "message": message, "ok": ok,
                  "time": time.time(), **extra})
    tmp = STATUS.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(STATUS)
    print(f"[{percent:3d}%] {stage} {message}", flush=True)


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"{cmd[0]} başarısız: {(r.stderr or r.stdout).strip()[-400:]}")
    return r.stdout


def sha(path):
    try:
        return hashlib.sha256(Path(path).read_bytes()).hexdigest()
    except OSError:
        return ""


def current_version():
    try:
        return (ROOT / "VERSION").read_text().strip()
    except OSError:
        return "0.0.0"


# ------------------------------------------------------------------ yedek
def backup():
    BACKUPS.mkdir(parents=True, exist_ok=True)
    name = f"{current_version()}-{time.strftime('%Y%m%d-%H%M%S')}.tar.gz"
    out = BACKUPS / name
    with tarfile.open(out, "w:gz") as tar:
        for item in sorted(ROOT.iterdir()):
            if item.name in ("data", ".venv", ".git") or item.name.startswith("."):
                continue
            tar.add(item, arcname=item.name, filter=lambda t: None if "__pycache__" in t.name else t)
    backups = sorted(BACKUPS.glob("*.tar.gz"), key=lambda p: p.stat().st_mtime)
    for old in backups[:-KEEP_BACKUPS]:
        old.unlink()
    return out


def sync_from(src):
    """src klasörünü projeye eşitle (fazla kod dosyalarını da siler; hariç tutulanlara dokunmaz)."""
    cmd = ["rsync", "-a", "--delete"]
    for e in EXCLUDES:
        cmd += ["--exclude", e]
    run(cmd + [str(src).rstrip("/") + "/", str(ROOT) + "/"])


def extract(tar_path, dest):
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    with tarfile.open(tar_path) as tar:
        tar.extractall(dest, filter="data")
    # GitHub arşivi tek bir üst klasör içerir (sahip-depo-sha/)
    entries = [p for p in dest.iterdir()]
    return entries[0] if len(entries) == 1 and entries[0].is_dir() else dest


# ------------------------------------------------------------------ arka uç
def restart_backend():
    subprocess.run(["pkill", "-f", BACKEND_PATTERN])      # systemd (Restart=always) yeniden başlatır


def wait_version(expected, timeout=VERIFY_TIMEOUT):
    deadline = time.time() + timeout
    time.sleep(3)
    while time.time() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:8000/api/version", timeout=3) as r:
                v = json.loads(r.read()).get("version")
                if v == expected:
                    return True
        except Exception:  # noqa: BLE001 — arka uç henüz açılmadı
            pass
        time.sleep(2)
    return False


def rebuild():
    run([str(PY), str(ROOT / "tools" / "build.py")], cwd=str(ROOT))


def pip_if_changed(before):
    req = ROOT / "backend" / "requirements.txt"
    if sha(req) != before and req.exists():
        status("Python paketleri kuruluyor", 65, "Yeni kütüphaneler indiriliyor…")
        run([str(PIP), "install", "--quiet", "-r", str(req)], timeout=900)


def restore(backup_path, reason):
    """Yedekten eski sürümü geri yükle ve arka ucu yeniden başlat."""
    status("Eski sürüme dönülüyor", 92, reason)
    before = sha(ROOT / "backend" / "requirements.txt")
    src = extract(backup_path, STAGING)
    sync_from(src)
    pip_if_changed(before)
    rebuild()
    old = current_version()
    restart_backend()
    return wait_version(old), old


# ------------------------------------------------------------------ işlemler
def install(url, version, token_file):
    frm = current_version()
    status("Başlıyor", 2, f"v{frm} → v{version}", frm=frm, to=version, mode="install")
    status("Yedekleniyor", 8, "Mevcut sürüm yedekleniyor…")
    bk = backup()
    status("İndiriliyor", 20, f"v{version} indiriliyor…", backup=bk.name)
    req = urllib.request.Request(url, headers={"User-Agent": "STM.audio-updater", "Accept": "application/vnd.github+json"})
    try:
        tok = Path(token_file).read_text().strip() if token_file else ""
    except OSError:
        tok = ""
    if tok:
        req.add_header("Authorization", f"Bearer {tok}")
    WORK.mkdir(parents=True, exist_ok=True)
    tar_path = WORK / "download.tar.gz"
    with urllib.request.urlopen(req, timeout=60) as r, open(tar_path, "wb") as f:
        shutil.copyfileobj(r, f)
    status("Açılıyor", 38, "Arşiv açılıyor…")
    src = extract(tar_path, STAGING)
    if not (src / "backend" / "main.py").exists() or not (src / "VERSION").exists():
        raise RuntimeError("İndirilen arşiv beklenen uygulama değil (backend/main.py ya da VERSION yok)")
    new_version = (src / "VERSION").read_text().strip()
    status("Kuruluyor", 50, "Dosyalar değiştiriliyor…")
    before = sha(ROOT / "backend" / "requirements.txt")
    try:
        # buradan sonra bir adım hata verirse sistem yarı güncel kalmasın: yedekten geri dön
        sync_from(src)
        pip_if_changed(before)
        status("Arayüz derleniyor", 75, "Ekran arayüzü hazırlanıyor…")
        rebuild()
        status("Yeniden başlatılıyor", 85, "Arka uç yeniden başlatılıyor…")
        restart_backend()
        status("Doğrulanıyor", 90, "Yeni sürümün açılması bekleniyor…")
        if wait_version(new_version):
            status("Tamamlandı", 100, f"v{new_version} kuruldu", running=False, ok=True, to=new_version)
            return
        reason = f"v{new_version} açılamadı"
    except Exception as e:  # noqa: BLE001
        reason = f"Kurulum hatası: {e}"
    ok, old = restore(bk, reason + "; eski sürüme dönülüyor…")
    status("Başarısız", 100, f"{reason}. v{old} sürümüne geri dönüldü" + ("" if ok else " (doğrulanamadı)"),
           running=False, ok=False)


def rollback():
    backups = sorted(BACKUPS.glob("*.tar.gz"), key=lambda p: p.stat().st_mtime)
    if not backups:
        raise RuntimeError("Geri dönülecek yedek yok")
    frm = current_version()
    status("Başlıyor", 5, f"v{frm} bırakılıyor", frm=frm, mode="rollback")
    ok, old = restore(backups[-1], f"{backups[-1].name} geri yükleniyor…")
    if ok:
        backups[-1].unlink()                             # kullanılan yedek: bir sonraki geri dönüş daha eskisine
    status("Tamamlandı" if ok else "Başarısız", 100, f"v{old} sürümüne dönüldü" if ok else "Geri dönüş doğrulanamadı",
           running=False, ok=ok, to=old)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=("install", "rollback"), required=True)
    ap.add_argument("--url")
    ap.add_argument("--version")
    ap.add_argument("--token-file")
    a = ap.parse_args()
    try:
        if a.mode == "install":
            install(a.url, a.version, a.token_file)
        else:
            rollback()
    except Exception as e:  # noqa: BLE001
        status("Başarısız", 100, str(e), running=False, ok=False)
        sys.exit(1)
    finally:
        shutil.rmtree(STAGING, ignore_errors=True)
        (WORK / "download.tar.gz").unlink(missing_ok=True)


if __name__ == "__main__":
    main()
