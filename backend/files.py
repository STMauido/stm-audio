"""Dosya yöneticisi (Depolama > Göz at): klasör oluşturma, yeniden adlandırma, silme, diskler arası kopyala / taşı.

Kökler storage.browse() ile aynı: "internal" (kullanıcı klasörü) ve takılı diskler (/media/mediahub/<ad>).
Güvenlik:
  - yol her zaman kökün içinde kalmalı (.. / bağlantılar denetlenir),
  - dahili hafızada yalnız medya klasörlerine yazılır (Music, Videos, Pictures, Downloads): sistem / uygulama dosyalarına
    dokunulmaz; ~/Music altındaki disk bağlantıları (USB, SSD) silinemez ya da adlandırılamaz,
  - salt okunur bağlı disklere (CD / DVD, bozuk NTFS) yazılmaz.
Kopyala / Taşı arka planda tek bir iş olarak yürür ("files_job" olayı): ilerleme, hız, kalan süre, Duraklat / Devam / İptal.
Aynı adda dosya varsa yeni dosyaya "ad (2).uzantı" verilir (üzerine yazılmaz). Bitince MPD kütüphanesi taranır.
"""
import asyncio
import logging
import os
import shutil
import threading
import time
from pathlib import Path

import hub
from storage import MUSIC_DIR, StorageError, browse_roots, mounted

log = logging.getLogger("files")

HOME = Path.home()
INTERNAL_WRITABLE = ["Music", "Videos", "Pictures", "Downloads"]
CHUNK = 1 << 20
BAD_CHARS = set('/\\\0')


def roots():
    """Kök listesi (hedef seçimi için): ad, tür, yazılabilir mi, boş alan."""
    out = []
    for name, v in sorted(mounted().items()):
        try:
            st = os.statvfs(v["path"])
            free = st.f_bavail * st.f_frsize
        except OSError:
            free = None
        out.append({"id": v["path"], "name": name, "kind": v.get("kind", "disk"), "writable": not v.get("readonly"), "free": free})
    try:
        st = os.statvfs(HOME)
        free = st.f_bavail * st.f_frsize
    except OSError:
        free = None
    out.append({"id": "internal", "name": "Dahili Hafıza", "kind": "internal", "writable": True, "free": free})
    out.sort(key=lambda d: {"ssd": 0, "usb": 1, "disk": 2, "internal": 3}.get(d["kind"], 2))
    return out


def _resolve(root, rel=""):
    rs = browse_roots()
    if root not in rs:
        raise StorageError("Bu disk takılı değil", 404)
    base = os.path.realpath(rs[root])
    target = os.path.normpath(os.path.join(base, (rel or "").strip("/")))
    real = os.path.realpath(target)
    if real != base and not real.startswith(base + os.sep):
        raise StorageError("Geçersiz klasör", 400)
    return base, target


def _writable(root, path, base):
    """Bu yola yazılabilir mi (dahili hafızada yalnız medya klasörleri; salt okunur diskler hariç)."""
    if root == "internal":
        rel = os.path.relpath(path, base)
        top = rel.split(os.sep)[0]
        if rel == "." or top not in INTERNAL_WRITABLE:
            raise StorageError("Dahili hafızada yalnız Music, Videos, Pictures ve Downloads klasörlerine yazılabilir", 403)
        # ~/Music/<disk adı> bağlantıları diskin kendisidir: onlara (ve içlerine bu yoldan) dokunulmaz
        parts = rel.split(os.sep)
        if top == "Music" and len(parts) >= 2 and os.path.islink(os.path.join(base, "Music", parts[1])):
            raise StorageError("Bu bir diskin kısayolu; diske Depolama'daki kendi kartından ulaş", 403)
    else:
        v = next((m for m in mounted().values() if m["path"] == root), None)
        if v and v.get("readonly"):
            raise StorageError("Bu disk salt okunur", 403)


def _check_name(name):
    name = (name or "").strip()
    if not name or name in (".", "..") or any(c in BAD_CHARS for c in name) or len(name) > 200:
        raise StorageError("Geçersiz ad", 400)
    return name


def mkdir(root, path, name):
    base, parent = _resolve(root, path)
    name = _check_name(name)
    target = os.path.join(parent, name)
    _writable(root, target, base)
    if os.path.exists(target):
        raise StorageError("Bu adda bir klasör ya da dosya zaten var", 409)
    try:
        os.mkdir(target)
    except OSError as e:
        raise StorageError("Klasör oluşturulamadı: " + (e.strerror or str(e)), 500)
    return {"ok": True, "name": name}


def rename(root, path, name):
    base, src = _resolve(root, path)
    if src == base:
        raise StorageError("Diskin kendisi yeniden adlandırılamaz", 400)
    name = _check_name(name)
    dst = os.path.join(os.path.dirname(src), name)
    _writable(root, src, base)
    _writable(root, dst, base)
    if os.path.exists(dst):
        raise StorageError("Bu adda bir klasör ya da dosya zaten var", 409)
    try:
        os.rename(src, dst)
    except OSError as e:
        raise StorageError("Yeniden adlandırılamadı: " + (e.strerror or str(e)), 500)
    return {"ok": True, "name": name}


def delete(root, paths):
    deleted, errors = 0, []
    for rel in paths or []:
        base, p = _resolve(root, rel)
        if p == base:
            raise StorageError("Diskin kendisi silinemez", 400)
        _writable(root, p, base)
        try:
            if os.path.isdir(p) and not os.path.islink(p):
                shutil.rmtree(p)
            else:
                os.unlink(p)
            deleted += 1
        except OSError as e:
            errors.append(os.path.basename(p) + ": " + (e.strerror or str(e)))
    return {"deleted": deleted, "errors": errors}


def _free_name(path):
    """Hedefte aynı ad varsa: 'ad (2).uzantı', 'ad (3).uzantı' ..."""
    if not os.path.exists(path):
        return path
    d, b = os.path.split(path)
    stem, ext = os.path.splitext(b) if os.path.isfile(path) else (b, "")
    n = 2
    while True:
        cand = os.path.join(d, f"{stem} ({n}){ext}")
        if not os.path.exists(cand):
            return cand
        n += 1


class Cancelled(Exception):
    pass


class FileJobs:
    """Kopyala / Taşı işi (tek seferde bir tane)."""

    def __init__(self, storage):
        self.storage = storage
        self.job = None
        self._resume = threading.Event(); self._resume.set()
        self._cancel = threading.Event()
        self._last_pub = 0

    def _pub(self, force=False):
        now = time.monotonic()
        if force or now - self._last_pub > 0.25:
            self._last_pub = now
            hub.publish("files_job", self.job)

    def _set(self, force=False, **kw):
        j = self.job
        j.update(kw)
        el = max(0.001, time.time() - j["started"] - j.get("paused_total", 0))
        if j["total_bytes"]:
            j["percent"] = round(100 * j["done_bytes"] / j["total_bytes"], 1)
            j["speed"] = j["done_bytes"] / el
            j["eta"] = (j["total_bytes"] - j["done_bytes"]) / j["speed"] if j["speed"] else None
        self._pub(force)

    def _wait(self):
        if not self._resume.is_set():
            t0 = time.time()
            self._resume.wait()
            self.job["paused_total"] = self.job.get("paused_total", 0) + time.time() - t0
        if self._cancel.is_set():
            raise Cancelled()

    async def start(self, op, src_root, paths, dst_root, dst_path):
        if self.job and self.job.get("running"):
            raise StorageError("Bir kopyalama zaten sürüyor", 409)
        if op not in ("copy", "move"):
            raise StorageError("Bilinmeyen işlem", 400)
        if not paths:
            raise StorageError("Seçili öğe yok", 400)
        dbase, dst = _resolve(dst_root, dst_path)
        if not os.path.isdir(dst):
            raise StorageError("Hedef klasör bulunamadı", 404)
        _writable(dst_root, os.path.join(dst, "x"), dbase)
        srcs = []
        for rel in paths:
            sbase, sp = _resolve(src_root, rel)
            if sp == sbase:
                raise StorageError("Diskin tamamı seçilemez; içindeki klasörleri seç", 400)
            if op == "move":
                _writable(src_root, sp, sbase)
            real_dst = os.path.realpath(dst)
            if real_dst == os.path.realpath(sp) or real_dst.startswith(os.path.realpath(sp) + os.sep):
                raise StorageError("Bir klasör kendi içine kopyalanamaz", 400)
            srcs.append(sp)
        dname = os.path.basename(dst) or next((r["name"] for r in roots() if r["id"] == dst_root), "")
        self._resume.set(); self._cancel.clear()
        self.job = {"running": True, "paused": False, "op": op, "phase": "prepare", "dest": dname,
                    "dest_root": dst_root, "dest_path": os.path.relpath(dst, dbase) if dst != dbase else "",
                    "started": time.time(), "paused_total": 0, "done_items": 0, "total_items": 0,
                    "done_bytes": 0, "total_bytes": 0, "percent": 0, "speed": None, "eta": None,
                    "current": None, "errors": [], "finished": None}
        asyncio.get_running_loop().create_task(self._run(op, srcs, dst))
        self._pub(force=True)
        return self.job

    async def _run(self, op, srcs, dst):
        try:
            await asyncio.to_thread(self._transfer, op, srcs, dst)
            self._set(force=True, running=False, paused=False, phase="done", finished=time.time(), current=None, percent=100)
        except Cancelled:
            self._set(force=True, running=False, paused=False, phase="cancelled", finished=time.time(), current=None)
        except StorageError as e:
            self._set(force=True, running=False, paused=False, phase="error", finished=time.time(), current=None,
                      errors=self.job["errors"] + [e.message])
        except Exception as e:  # noqa: BLE001
            log.exception("kopyalama hatası")
            self._set(force=True, running=False, paused=False, phase="error", finished=time.time(), current=None,
                      errors=self.job["errors"] + [str(e)])
        try:
            await self.storage._update_db()            # Müzik Çalar / Video listeleri güncellensin
        except Exception:  # noqa: BLE001
            pass

    def _transfer(self, op, srcs, dst):
        # aynı dosya sisteminde taşıma: anında (yeniden adlandırma)
        if op == "move" and all(os.stat(s).st_dev == os.stat(dst).st_dev for s in srcs):
            self._set(force=True, total_items=len(srcs), phase="move")
            for i, s in enumerate(srcs):
                self._wait()
                target = _free_name(os.path.join(dst, os.path.basename(s)))
                self._set(current=os.path.basename(s))
                os.rename(s, target)
                self._set(force=True, done_items=i + 1)
            return
        # dosya listesi ve toplam boyut
        files = []                                        # (kaynak, hedef)
        dirs = []
        for s in srcs:
            top = _free_name(os.path.join(dst, os.path.basename(s)))
            if os.path.isdir(s) and not os.path.islink(s):
                for root, dnames, fnames in os.walk(s):
                    rel = os.path.relpath(root, s)
                    dirs.append(os.path.normpath(os.path.join(top, rel)))
                    for f in fnames:
                        files.append((os.path.join(root, f), os.path.normpath(os.path.join(top, rel, f))))
            else:
                files.append((s, top))
        total = 0
        for f, _ in files:
            try:
                total += os.path.getsize(f)
            except OSError:
                pass
        free = shutil.disk_usage(dst).free
        if total > free:
            raise StorageError("Hedefte yeterli boş yer yok", 507)
        self._set(force=True, total_items=len(files), total_bytes=total, phase="copy")
        for d in dirs:
            os.makedirs(d, exist_ok=True)
        done = 0
        for i, (src, out) in enumerate(files):
            self._wait()
            self._set(current=os.path.basename(src))
            os.makedirs(os.path.dirname(out), exist_ok=True)
            part = out + ".part"
            try:
                with open(src, "rb") as fi, open(part, "wb") as fo:
                    while True:
                        self._wait()
                        buf = fi.read(CHUNK)
                        if not buf:
                            break
                        fo.write(buf)
                        done += len(buf)
                        self._set(done_bytes=done)
                os.replace(part, out)
                try:
                    shutil.copystat(src, out)
                except OSError:
                    pass
            except Cancelled:
                try:
                    os.unlink(part)
                except OSError:
                    pass
                raise
            except OSError as e:
                try:
                    os.unlink(part)
                except OSError:
                    pass
                self.job["errors"].append(os.path.basename(src) + ": " + (e.strerror or str(e)))
            self._set(force=True, done_items=i + 1, done_bytes=done)
        if op == "move" and not self.job["errors"]:
            self._set(force=True, phase="cleanup")
            for s in srcs:                                # kopyalama hatasız bittiyse kaynakları sil
                try:
                    shutil.rmtree(s) if os.path.isdir(s) and not os.path.islink(s) else os.unlink(s)
                except OSError as e:
                    self.job["errors"].append(os.path.basename(s) + ": " + (e.strerror or str(e)))

    def pause(self):
        if self.job and self.job.get("running") and not self.job.get("paused"):
            self._resume.clear(); self.job["paused"] = True; self._pub(force=True)
        return self.job

    def resume(self):
        if self.job and self.job.get("running") and self.job.get("paused"):
            self.job["paused"] = False; self._resume.set(); self._pub(force=True)
        return self.job

    def cancel(self):
        if self.job and self.job.get("running"):
            self._cancel.set(); self._resume.set()
        return self.job

    def clear(self):
        if self.job and not self.job.get("running"):
            self.job = None
            self._pub(force=True)
        return self.job
