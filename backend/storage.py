"""Depolama birimleri: takılan USB bellek / SD kart / SSD müzik kütüphanesine eklenir.

Bağlama işini sistem yapar (config/automount: udev -> mediahub-mount@.service -> /media/mediahub/<ad>).
Burada bağlı birimler izlenir (/proc/mounts), her biri için MPD müzik klasöründe (~/Music) bir
kısayol (symlink) oluşturulur ve MPD o klasörü tarar. Birim çıkarılınca kısayol silinir.
~/Music içindeki gerçek dosya ve klasörler "Dahili Hafıza" sayılır.
"""
import asyncio
import json
import logging
import os
import shutil
import time
import unicodedata
from pathlib import Path

import hub

log = logging.getLogger("storage")

MOUNT_BASE = "/media/mediahub"
MUSIC_DIR = Path.home() / "Music"
POLL_S = 2

KIND_NAMES = {"usb": "USB Bellek", "sd": "SD Kart", "ssd": "SSD", "disk": "Disk"}


def _unescape(path):
    return path.replace("\\040", " ").replace("\\011", "\t").replace("\\012", "\n").replace("\\134", "\\")


def _kind(dev):
    """Aygıtın türü: /sys yolundan (USB mi, SD kart mı, NVMe mi)."""
    name = os.path.basename(dev)
    if name.startswith("nvme"):
        return "ssd"
    if name.startswith("mmcblk"):
        return "sd"
    try:
        real = os.path.realpath(f"/sys/class/block/{name}")
    except OSError:
        return "disk"
    if "/usb" in real:
        return "usb"
    if "/ata" in real:
        return "ssd"            # SATA (M.2 -> SATA çevirici): kalıcı takılı iç disk, NVMe SSD gibi davranır
    return "disk"


def mounted():
    """{bağlama noktası adı: {"dev", "path", "kind", "readonly"}} — /media/mediahub altındakiler."""
    found = {}
    try:
        with open("/proc/mounts") as f:
            for line in f:
                dev, mp, _fs, opts = line.split()[:4]
                mp = _unescape(mp)
                if os.path.dirname(mp) != MOUNT_BASE:
                    continue
                found[os.path.basename(mp)] = {"dev": dev, "path": mp, "kind": _kind(dev),
                                               "readonly": "ro" in opts.split(",")}
    except OSError:
        pass
    return found


# ---------------------------------------------------------------- dosya gezgini (Depolama sayfası: "Göz at")
BROWSE_INTERNAL = Path.home()                       # dahili hafızada gezilebilen yer: kullanıcı klasörü
BROWSE_LIMIT = 2000
FILE_TYPES = {
    "audio": {"mp3", "flac", "wav", "m4a", "aac", "ogg", "opus", "wma", "alac", "aiff", "aif", "dsf", "dff", "ape", "wv"},
    "video": {"mp4", "mkv", "avi", "mov", "webm", "m4v", "wmv", "flv", "mpg", "mpeg", "ts", "3gp", "vob"},
    "image": {"jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "svg", "tif", "tiff"},
    "text": {"txt", "md", "pdf", "doc", "docx", "odt", "rtf", "csv", "json", "xml", "log", "nfo", "cue", "m3u", "m3u8", "pls"},
    "archive": {"zip", "rar", "7z", "tar", "gz", "xz", "bz2", "deb", "iso", "img"},
}
EXT_TYPE = {e: t for t, exts in FILE_TYPES.items() for e in exts}


def browse_roots():
    """Gezilebilen kökler: dahili hafıza (kullanıcı klasörü) + takılı diskler."""
    roots = {"internal": str(BROWSE_INTERNAL)}
    for v in mounted().values():
        roots[v["path"]] = v["path"]
    return roots


def browse(root, rel=""):
    """Bir klasörün içeriği. root: "internal" ya da takılı bir diskin bağlama noktası; rel: kökten göreli yol.
    Kökün dışına çıkılamaz (.. ve bağlantılar denetlenir); gizli dosyalar gösterilmez."""
    roots = browse_roots()
    if root not in roots:
        raise StorageError("Bu disk takılı değil", 404)
    base = os.path.realpath(roots[root])
    target = os.path.realpath(os.path.join(base, rel.strip("/")))
    if target != base and not target.startswith(base + os.sep):
        raise StorageError("Geçersiz klasör", 400)
    if not os.path.isdir(target):
        raise StorageError("Klasör bulunamadı", 404)
    entries, total_size, n_dirs, n_files = [], 0, 0, 0
    try:
        with os.scandir(target) as it:
            items = [e for e in it if not e.name.startswith(".")]
    except PermissionError:
        raise StorageError("Bu klasörü açma izni yok", 403)
    except OSError as e:
        raise StorageError("Klasör okunamadı: " + (e.strerror or str(e)), 500)
    for e in items:
        try:
            is_dir = e.is_dir()
            st = e.stat()
        except OSError:
            continue
        if is_dir:
            n_dirs += 1
            try:
                with os.scandir(e.path) as sub:
                    count = sum(1 for x in sub if not x.name.startswith("."))
            except OSError:
                count = None
            entries.append({"name": e.name, "type": "dir", "count": count, "mtime": st.st_mtime})
        else:
            n_files += 1
            total_size += st.st_size
            ext = e.name.rsplit(".", 1)[-1].lower() if "." in e.name else ""
            entries.append({"name": e.name, "type": EXT_TYPE.get(ext, "other"), "ext": ext, "size": st.st_size,
                            "mtime": st.st_mtime})
    entries.sort(key=lambda x: (x["type"] != "dir", x["name"].casefold()))
    rel_out = os.path.relpath(target, base)
    return {"root": root, "path": "" if rel_out == "." else rel_out, "dirs": n_dirs, "files": n_files,
            "size": total_size, "truncated": len(entries) > BROWSE_LIMIT, "entries": entries[:BROWSE_LIMIT]}


def _fold(text):
    """Arama için sadeleştir: küçük harf, Türkçe ı/İ -> i, aksanlar atılır ("sarki" -> "Şarkı"yı bulur)."""
    text = text.replace("İ", "i").replace("I", "i").replace("ı", "i").casefold()
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))


SEARCH_LIMIT = 300          # en çok bu kadar sonuç
SEARCH_SECONDS = 4.0        # büyük disklerde arama bu süreyi aşarsa bulduklarıyla döner


def search(root, rel, query):
    """Bir klasörün altındaki tüm klasörlerde ada göre arama (büyük/küçük harf ve Türkçe karakter duyarsız;
    birden çok sözcük yazılırsa hepsi adın içinde geçmeli). Sonuçta "dir": öğenin bulunduğu klasör (kökten göreli)."""
    roots = browse_roots()
    if root not in roots:
        raise StorageError("Bu disk takılı değil", 404)
    base = os.path.realpath(roots[root])
    target = os.path.realpath(os.path.join(base, (rel or "").strip("/")))
    if target != base and not target.startswith(base + os.sep):
        raise StorageError("Geçersiz klasör", 400)
    words = [w for w in _fold(query or "").split() if w]
    if not words or len("".join(words)) < 2:
        raise StorageError("En az 2 harf yazın", 400)
    results, deadline, truncated = [], time.monotonic() + SEARCH_SECONDS, False
    for cur, dirs, files in os.walk(target):
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        rel_dir = os.path.relpath(cur, base)
        rel_dir = "" if rel_dir == "." else rel_dir
        for name, is_dir in [(d, True) for d in dirs] + [(f, False) for f in sorted(files) if not f.startswith(".")]:
            folded = _fold(name)
            if not all(w in folded for w in words):
                continue
            try:
                st = os.stat(os.path.join(cur, name))
            except OSError:
                continue
            if is_dir:
                results.append({"name": name, "type": "dir", "count": None, "mtime": st.st_mtime, "dir": rel_dir})
            else:
                ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
                results.append({"name": name, "type": EXT_TYPE.get(ext, "other"), "ext": ext, "size": st.st_size,
                                "mtime": st.st_mtime, "dir": rel_dir})
            if len(results) >= SEARCH_LIMIT:
                truncated = True
                break
        if truncated or time.monotonic() > deadline:
            truncated = truncated or time.monotonic() > deadline
            break
    results.sort(key=lambda x: (x["type"] != "dir", x["name"].casefold()))
    return {"query": query, "results": results, "truncated": truncated}


FS_NAMES = {"vfat": "FAT32", "exfat": "exFAT", "ntfs": "NTFS", "ext4": "ext4", "ext3": "ext3", "btrfs": "Btrfs",
            "xfs": "XFS", "f2fs": "F2FS", "hfsplus": "HFS+", "iso9660": "ISO 9660"}


async def _run(*args, timeout=15):
    proc = await asyncio.create_subprocess_exec(*args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    out, err = await asyncio.wait_for(proc.communicate(), timeout)
    return proc.returncode, out.decode(errors="replace"), err.decode(errors="replace").strip()


def _usage(path):
    try:
        st = os.statvfs(path)
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        used = total - st.f_bfree * st.f_frsize
        return total, used, free
    except OSError:
        return None, None, None


# ---------------------------------------------------------------- disk sağlığı (SMART / eMMC ömür tahmini)
SMART_HELPER = "/usr/local/sbin/mediahub-smart"
HEALTH_TTL_S = 600                  # okumalar önbellekte: sayfa her açıldığında diske sorulmaz


def _attr(attrs, *ids):
    return next((a for a in attrs if a.get("id") in ids), None)


def parse_smart(j):
    """smartctl JSON çıktısından sayfada gösterilecek özet. Bulunamayan alanlar None."""
    if j.get("error"):
        return {"error": j["error"]}
    attrs = (j.get("ata_smart_attributes") or {}).get("table") or []
    nvme = j.get("nvme_smart_health_information_log") or {}
    h = {"passed": (j.get("smart_status") or {}).get("passed"),
         "hours": (j.get("power_on_time") or {}).get("hours"),
         "temp": (j.get("temperature") or {}).get("current"),
         "health": None, "written": None, "realloc": None, "pending": None, "crc": None}
    if nvme:
        if nvme.get("percentage_used") is not None:
            h["health"] = max(0, 100 - int(nvme["percentage_used"]))
        if nvme.get("data_units_written") is not None:
            h["written"] = int(nvme["data_units_written"]) * 512000
        h["realloc"] = nvme.get("media_errors")
        return h
    # kalan ömür: üreticiye göre farklı öznitelikler (normalleştirilmiş değer 100 -> 0 iner)
    #   233 Intel Media_Wearout_Indicator, 231 SSD_Life_Left, 169 / 202 Percent_Lifetime_Remain, 177 Samsung Wear_Leveling_Count
    a = _attr(attrs, 233, 231, 169, 202, 177)
    if a and a.get("value") is not None:
        h["health"] = max(0, min(100, int(a["value"])))
    for a in attrs:                                   # yazılan veri: birimi öznitelik adında
        name = a.get("name") or ""
        raw = (a.get("raw") or {}).get("value")
        if raw is None or a.get("id") not in (225, 241, 246):
            continue
        if "32MiB" in name:
            h["written"] = int(raw) * 32 * 1024 * 1024
        elif "GiB" in name:
            h["written"] = int(raw) * 1024 ** 3
        elif "LBA" in name:
            h["written"] = int(raw) * int(j.get("logical_block_size") or 512)
        if h["written"]:
            break
    for key, ids in (("realloc", (5,)), ("pending", (197,)), ("crc", (199,))):
        a = _attr(attrs, *ids)
        if a:
            h[key] = (a.get("raw") or {}).get("value")
    return h


def parse_emmc(j):
    """eMMC ömür tahmini: 1 = %0-10 kullanıldı ... 10 = %90-100, 11 = ömrü aştı. Sağlık aralığın alt ucu."""
    if j.get("error"):
        return {"error": j["error"]}
    life = max(j.get("life_a") or 0, j.get("life_b") or 0)
    return {"health": max(0, 100 - life * 10) if 0 < life <= 11 else None,
            "pre_eol": {1: "normal", 2: "warning", 3: "urgent"}.get(j.get("pre_eol"))}


class StorageError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


class Storage:
    def __init__(self, radio):
        self.radio = radio
        self.volumes = {}           # ad -> bilgi (bağlı birimler)
        self.on_change = []         # music.py bağlar: kütüphane değişti
        self._health = {}           # disk -> (okuma zamanı, özet)

    def state(self):
        vols = []
        for name, v in sorted(self.volumes.items()):
            try:
                st = os.statvfs(v["path"])
                total, free = st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize
            except OSError:
                total = free = None
            vols.append({"name": name, "kind": v["kind"], "kind_name": KIND_NAMES.get(v["kind"], "Disk"),
                         "readonly": v["readonly"], "total": total, "free": free})
        return {"volumes": vols}

    # ---------------------------------------------------------------- ayrıntılı bilgi (Depolama sayfası)
    async def info(self):
        """Takılı diskler (USB, NVMe SSD) bölümleriyle + dahili hafıza (sistem diski)."""
        code, out, err = await _run("lsblk", "-J", "-b", "-o",
                                    "NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT,MODEL,VENDOR,TRAN,TYPE,RM,RO")
        disks = json.loads(out).get("blockdevices", []) if code == 0 else []
        devices = []
        for d in disks:
            name = d["name"]
            if d.get("type") != "disk" or name.startswith(("loop", "zram", "mmcblk", "ram")):
                continue
            tran = d.get("tran") or ""
            kind = "ssd" if name.startswith("nvme") or tran in ("sata", "ata") else "usb" if tran == "usb" else "disk"
            try:
                rotational = Path(f"/sys/block/{name}/queue/rotational").read_text().strip() == "1"
            except OSError:
                rotational = False
            bus = "nvme" if name.startswith("nvme") else "sata" if tran in ("sata", "ata") else tran or None
            model = " ".join(x for x in ((d.get("vendor") or "").strip(), (d.get("model") or "").strip()) if x)
            parts = d.get("children") or ([d] if d.get("fstype") else [])
            for p in parts:
                mp = p.get("mountpoint")
                total, used, free = _usage(mp) if mp else (None, None, None)
                vol = os.path.basename(mp) if mp and os.path.dirname(mp) == MOUNT_BASE else None
                devices.append({
                    "kind": kind, "bus": bus, "hdd": rotational, "disk": name, "dev": "/dev/" + p["name"], "part": p["name"],
                    "model": model or None, "label": p.get("label"), "disk_size": d.get("size"),
                    "size": p.get("size"), "fstype": p.get("fstype"),
                    "fs_name": FS_NAMES.get(p.get("fstype") or "", (p.get("fstype") or "").upper() or None),
                    "mountpoint": mp, "volume": vol, "mounted": bool(mp), "managed": vol is not None,
                    "readonly": bool(p.get("ro")) or (self.volumes.get(vol, {}).get("readonly") if vol else False),
                    "total": total, "used": used, "free": free,
                })
        total, used, free = _usage("/")
        emmc = None
        try:
            emmc = int(Path("/sys/block/mmcblk0/size").read_text()) * 512
        except (OSError, ValueError):
            pass
        internal = {"kind": "internal", "dev": "/dev/mmcblk0", "model": "eMMC", "disk_size": emmc,
                    "mountpoint": "/", "total": total, "used": used, "free": free, "fs_name": "ext4",
                    "music_dir": str(MUSIC_DIR)}
        return {"devices": devices, "internal": internal,
                "ssd_present": any(x["kind"] == "ssd" for x in devices)}

    def health_ready(self):
        """Yardımcı betik kurulu mu (config/automount/install-smart.sh)."""
        return os.path.exists(SMART_HELPER) and os.path.exists("/etc/sudoers.d/mediahub-smart")

    async def _disk_health(self, disk):
        hit = self._health.get(disk)
        if hit and time.monotonic() - hit[0] < HEALTH_TTL_S:
            return hit[1]
        try:
            code, out, err = await _run("sudo", "-n", SMART_HELPER, disk, timeout=20)
            j = json.loads(out) if out.strip() else {"error": err or "okunamadı"}
            h = parse_emmc(j) if disk.startswith("mmcblk") else parse_smart(j)
        except (OSError, asyncio.TimeoutError, ValueError) as e:
            h = {"error": str(e)}
        self._health[disk] = (time.monotonic(), h)
        return h

    async def health(self):
        """Takılı SSD / disklerin ve dahili eMMC'nin sağlık özeti: {"ready": bool, "disks": {ad: özet}}."""
        if not self.health_ready():
            return {"ready": False, "disks": {}}
        code, out, _ = await _run("lsblk", "-J", "-d", "-o", "NAME,TYPE")
        names = [d["name"] for d in (json.loads(out).get("blockdevices", []) if code == 0 else [])
                 if d.get("type") == "disk" and d["name"].startswith(("sd", "nvme", "mmcblk0"))
                 and not d["name"].startswith("mmcblk0boot")]
        return {"ready": True, "disks": {n: await self._disk_health(n) for n in names}}

    async def eject(self, part, before=None):
        """Güvenle çıkar: çalma durur, yazılmamış veri diske yazılır, birim ayrılır."""
        if not part or "/" in part:
            raise StorageError("Geçersiz aygıt")
        vol = next((n for n, v in self.volumes.items() if os.path.basename(v["dev"]) == part), None)
        if before and vol:
            await before(vol)                         # ör. o birimden çalan müzik / video durur
        await _run("sync", timeout=60)
        code, _out, err = await _run("systemctl", "stop", "--no-ask-password", f"mediahub-mount@{part}.service", timeout=60)
        if code != 0:
            if "interactive authentication" in err.lower() or "access denied" in err.lower():
                raise StorageError("Çıkarma izni yok (polkit kuralı kurulmalı)", 403)
            raise StorageError("Çıkarılamadı: " + (err or "bilinmeyen hata"), 500)
        await self._sync()
        return await self.info()

    # ---------------------------------------------------------------- biçimlendirme
    FORMAT_HELPER = "/usr/local/sbin/mediahub-format"
    FORMATS = {"exfat": "exFAT", "ntfs": "NTFS", "ext4": "ext4", "vfat": "FAT32"}

    def format_ready(self):
        """Yardımcı betik kurulu mu (config/automount/install-format.sh)."""
        return os.path.exists(self.FORMAT_HELPER) and os.path.exists("/etc/sudoers.d/mediahub-format")

    async def format_disk(self, disk, fs, label="", before=None):
        """Diski baştan tek bölüm olarak biçimlendirir (her şey silinir). İş arka planda sürer; ilerleme "storage_format"
        olayıyla yayınlanır. before(birim): o diskten çalan müzik / video durdurulsun diye her bağlı bölüm için çağrılır."""
        if getattr(self, "_fmt", None) and self._fmt.get("running"):
            raise StorageError("Bir biçimlendirme zaten sürüyor", 409)
        if fs not in self.FORMATS:
            raise StorageError("Bilinmeyen dosya sistemi", 400)
        if not self.format_ready():
            raise StorageError("Biçimlendirme kurulu değil: sudo bash ~/mediaplayer/config/automount/install-format.sh", 412)
        info = await self.info()
        parts = [d for d in info["devices"] if d["disk"] == disk]
        if not parts:
            raise StorageError("Disk bulunamadı", 404)
        self._fmt = {"running": True, "disk": disk, "fs": fs, "fs_name": self.FORMATS[fs], "label": label, "step": "unmount",
                     "error": None, "model": parts[0].get("model"), "size": parts[0].get("disk_size")}
        hub.publish("storage_format", self._fmt)

        async def run():
            try:
                for d in parts:
                    if d.get("volume") and before:
                        await before(d["volume"])
                proc = await asyncio.create_subprocess_exec(
                    "sudo", "-n", self.FORMAT_HELPER, disk, fs, label or "",
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
                async for line in proc.stdout:
                    t = line.decode(errors="replace").strip()
                    if t.startswith("STEP "):
                        self._fmt["step"] = t[5:]
                        hub.publish("storage_format", self._fmt)
                err = (await proc.stderr.read()).decode(errors="replace").strip()
                code = await asyncio.wait_for(proc.wait(), 900)
                if code != 0:
                    msg = next((x[6:] for x in err.splitlines() if x.startswith("ERROR ")), None)
                    raise StorageError(msg or ("Biçimlendirilemedi: " + (err.splitlines()[-1] if err else "bilinmeyen hata")))
                self._fmt["step"] = "done"
                log.info("disk biçimlendirildi: %s (%s)", disk, fs)
            except Exception as e:  # noqa: BLE001
                log.warning("biçimlendirme başarısız (%s): %s", disk, e)
                self._fmt["error"] = str(e)
            finally:
                self._fmt["running"] = False
                for _ in range(20):                       # yeni bölüm bağlanana kadar bekle
                    await self._sync()
                    if self._fmt.get("error") or any(v["dev"].startswith("/dev/" + disk) for v in self.volumes.values()):
                        break
                    await asyncio.sleep(0.5)
                hub.publish("storage_format", self._fmt)
                hub.publish("storage", self.state())
        asyncio.get_running_loop().create_task(run())
        return self._fmt

    async def mount(self, part):
        """Güvenle çıkarılmış ama hâlâ takılı birimi yeniden bağla."""
        if not part or "/" in part:
            raise StorageError("Geçersiz aygıt")
        code, _out, err = await _run("systemctl", "start", "--no-ask-password", f"mediahub-mount@{part}.service", timeout=60)
        if code != 0:
            raise StorageError("Bağlanamadı: " + (err or "bilinmeyen hata"), 403 if "auth" in err.lower() else 500)
        for _ in range(20):
            await self._sync()
            if any(os.path.basename(v["dev"]) == part for v in self.volumes.values()):
                break
            await asyncio.sleep(0.25)
        return await self.info()

    def kind_of(self, top):
        """~/Music altındaki üst klasörün kaynağı: bağlı birim kısayolu mu, dahili mi."""
        v = self.volumes.get(top)
        return v["kind"] if v else "internal"

    async def _update_db(self, path=""):
        try:
            await self.radio._mpd("update", path) if path else await self.radio._mpd("update")
        except Exception as e:  # noqa: BLE001
            log.warning("MPD kütüphane taraması başlatılamadı: %s", e)

    def _link(self, name, target):
        link = MUSIC_DIR / name
        try:
            if link.is_symlink():
                if os.readlink(link) == target:
                    return False
                link.unlink()
            elif link.exists():
                log.warning("%s zaten var (kısayol değil), atlandı", link)
                return False
            link.symlink_to(target)
            return True
        except OSError as e:
            log.warning("kısayol oluşturulamadı: %s", e)
            return False

    def _cleanup_links(self, keep):
        """Artık bağlı olmayan birimlerin kısayollarını sil."""
        removed = []
        for link in MUSIC_DIR.iterdir():
            if link.is_symlink() and os.readlink(link).startswith(MOUNT_BASE + "/") and link.name not in keep:
                try:
                    link.unlink()
                    removed.append(link.name)
                except OSError:
                    pass
        return removed

    async def _sync(self):
        now = mounted()
        added = [n for n in now if n not in self.volumes]
        gone = [n for n in self.volumes if n not in now]
        self.volumes = now
        changed = False
        for name in added:
            log.info("birim takıldı: %s (%s)", name, now[name]["kind"])
            if self._link(name, now[name]["path"]):
                await self._update_db(name)
            changed = True
        removed = self._cleanup_links(set(now))
        for name in set(gone) | set(removed):
            log.info("birim çıkarıldı: %s", name)
            await self._update_db(name)                 # kütüphaneden düşsün
            changed = True
        if changed:
            hub.publish("storage", self.state())
            for fn in self.on_change:
                await fn()

    async def run(self):
        MUSIC_DIR.mkdir(parents=True, exist_ok=True)
        # açılışta: önceki oturumdan kalan kısayolları temizle, bağlı olanları ekle
        self._cleanup_links(set(mounted()))
        while True:
            try:
                await self._sync()
            except Exception as e:  # noqa: BLE001
                log.warning("depolama izlenemedi: %s", e)
            await asyncio.sleep(POLL_S)
