"""Radyo kaydı düzenleyici (cihaz ekranı: views/rec-editor.html).

Kayıtlar takılı disklerdeki "Radyo Kayıtları" klasöründedir (backend/recorder.py). Burada:
  - liste: dosyalar, süreleri (ffprobe, bellekte önbellekli)
  - ses dalgası: dosya bir kez en düşük öncelikte çözülür, saniyede 20 tepe değeri (0-255) çıkarılır ve
    data/rec_peaks/ altında saklanır (1 saatlik kayıt ~70 KB). Ekran yalnız bu özeti çizer; ses tarayıcıda çözülmez.
  - dinleme: radyo / müzik ile aynı oynatıcıdan (MPD): ses seviyesi ve çıkış (DAC / Bluetooth) kendiliğinden doğru.
    Müzik çaların kayıtlı klasörüne dokunulmaz; dinleme bitince sıra temizlenir.
  - kaydet: tutulacak bölümler yeniden kodlanmadan (-c copy) kesilip birleştirilir, yeni dosya olarak yazılır.
Ağır işler (çözme, kesme) nice 19 + ionice idle ile ayrı süreçte çalışır: çalmayı ve ekranı etkilemez.
"""
import asyncio
import hashlib
import json
import logging
import os
import re
import shutil
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

import hub
import services
from recorder import FOLDER, targets
from storage import MUSIC_DIR

log = logging.getLogger("rec_editor")

PEAKS_DIR = Path(__file__).resolve().parent.parent / "data" / "rec_peaks"
PEAKS_PER_S = 20
DECODE_RATE = 4000                     # tepe değerleri için yeterli; çözme hızlı olsun
AUDIO_EXT = {".mp3", ".aac", ".m4a", ".ogg", ".opus", ".flac", ".mka"}
FMT = {".mp3": "mp3", ".aac": "adts", ".flac": "flac", ".ogg": "ogg", ".opus": "ogg", ".mka": "matroska", ".m4a": "ipod"}
LOW = ["nice", "-n", "19", "ionice", "-c", "3"]
ID3_EXT = {".aac", ".mp3"}            # etiketler (ve kapak) dosyanın başındaki ID3'e yazılır; MPD / ffmpeg okur
COVER_HOSTS = ("mzstatic.com", "dzcdn.net")


TAG_EXT = {".aac", ".mp3", ".flac", ".m4a"}   # sanatçı / şarkı adı / kapak dosyanın içine yazılabilen biçimler


def _tags_read(p):
    """(sanatçı, şarkı adı, (mime, kapak) | None, albüm) — biçime göre."""
    ext = p.suffix.lower()
    if ext in ID3_EXT:
        a, t, pic = _id3_read(p)
        album = ""
        try:
            from mutagen.id3 import ID3
            album = str(ID3(str(p)).get("TALB") or "")
        except Exception:  # noqa: BLE001
            pass
        return a, t, pic, album
    try:
        if ext == ".flac":
            from mutagen.flac import FLAC
            f = FLAC(str(p))
            g = lambda k: (f.get(k) or [""])[0]
            pic = (f.pictures[0].mime or "image/jpeg", f.pictures[0].data) if f.pictures else None
            return g("artist"), g("title"), pic, g("album")
        if ext == ".m4a":
            from mutagen.mp4 import MP4
            f = MP4(str(p))
            g = lambda k: str((f.tags or {}).get(k, [""])[0] or "")
            cov = (f.tags or {}).get("covr")
            pic = (("image/png" if cov[0].imageformat == 14 else "image/jpeg"), bytes(cov[0])) if cov else None
            return g("\xa9ART"), g("\xa9nam"), pic, g("\xa9alb")
    except Exception:  # noqa: BLE001
        pass
    return "", "", None, ""


def _tags_write(p, artist, title, pic, remove_pic):
    """Sanatçı / şarkı adı (None = dokunma) ve kapak; ses yeniden yazılmaz."""
    ext = p.suffix.lower()
    if ext in ID3_EXT:
        return _id3_write(p, artist, title, pic, remove_pic)
    if ext == ".flac":
        from mutagen.flac import FLAC, Picture
        f = FLAC(str(p))
        if artist is not None:
            f["artist"] = [artist] if artist else []
        if title is not None:
            f["title"] = [title] if title else []
        if pic or remove_pic:
            f.clear_pictures()
        if pic:
            pc = Picture()
            pc.type, pc.mime, pc.desc, pc.data = 3, pic[0], "Cover", pic[1]
            f.add_picture(pc)
        f.save()
        return
    if ext == ".m4a":
        from mutagen.mp4 import MP4, MP4Cover
        f = MP4(str(p))
        if f.tags is None:
            f.add_tags()
        if artist is not None:
            f.tags["\xa9ART"] = [artist] if artist else []
        if title is not None:
            f.tags["\xa9nam"] = [title] if title else []
        if pic or remove_pic:
            f.tags.pop("covr", None)
        if pic:
            f.tags["covr"] = [MP4Cover(pic[1], MP4Cover.FORMAT_PNG if pic[0] == "image/png" else MP4Cover.FORMAT_JPEG)]
        f.save()
        return
    raise EditorError("Bu biçime etiket yazılamıyor")


def _id3_read(p):
    """(sanatçı, şarkı adı, (mime, kapak) | None)"""
    from mutagen.id3 import ID3, ID3NoHeaderError
    try:
        t = ID3(str(p))
    except ID3NoHeaderError:
        return "", "", None
    pics = t.getall("APIC")
    return (str(t.get("TPE1") or ""), str(t.get("TIT2") or ""), (pics[0].mime or "image/jpeg", pics[0].data) if pics else None)


def _id3_write(p, artist, title, pic, remove_pic):
    from mutagen.id3 import APIC, ID3, ID3NoHeaderError, TIT2, TPE1
    try:
        t = ID3(str(p))
    except ID3NoHeaderError:
        t = ID3()
    if artist is not None:
        t.delall("TPE1")
        if artist:
            t.add(TPE1(encoding=3, text=artist))
    if title is not None:
        t.delall("TIT2")
        if title:
            t.add(TIT2(encoding=3, text=title))
    if pic or remove_pic:
        t.delall("APIC")
    if pic:
        t.add(APIC(encoding=3, mime=pic[0], type=3, desc="Cover", data=pic[1]))
    t.save(str(p), v2_version=3)


class EditorError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _safe_name(name):
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", name or "")
    return re.sub(r"\s+", " ", name).strip(" .")[:80]


class RecEditor:
    def __init__(self, radio, music, storage):
        self.radio, self.music, self.storage = radio, music, storage
        self._dur = {}                 # (yol, mtime) -> süre
        self._peak_jobs = {}           # yol -> asyncio.Task
        self.job = None                # kaydetme işi: {name, done, error}
        self.preview = None            # {file, start, end, task}

    # ---------------------------------------------------------------- dosyalar
    @staticmethod
    def _root(disk):
        """Diskin kökü: takılı yazılabilir disk (SSD / USB) ya da "internal" (dahili hafıza ~/Music)."""
        if disk == "internal":
            return MUSIC_DIR
        for d in targets():
            if d["id"] == disk:
                return Path(d["path"])
        raise EditorError("Disk takılı değil", 404)

    def _resolve(self, disk, name):
        """name: kayıt adı ("Radyo Kayıtları" içinde) ya da diskin köküne göre yol ("Albüm/01 - Şarkı.flac").
        Diskin dışına çıkılamaz; yalnız ses dosyası."""
        root = self._root(disk)
        p = (root / FOLDER / name) if "/" not in name else (root / name)
        try:
            rp, rroot = p.resolve(), root.resolve()
        except OSError:
            raise EditorError("Kayıt bulunamadı", 404)
        if (rroot not in rp.parents or any(x.startswith(".") for x in Path(name).parts) or ".." in Path(name).parts
                or p.suffix.lower() not in AUDIO_EXT or not p.is_file()):
            raise EditorError("Kayıt bulunamadı", 404)
        return p

    def _api_name(self, disk, p):
        """Arayüze verilen ad: kayıt klasöründeyse yalnız dosya adı, değilse diskin köküne göre yol."""
        root = self._root(disk)
        return p.name if p.parent == root / FOLDER else str(p.relative_to(root))

    def _mpd_rel(self, disk, p):
        """MPD'deki yol (müzik kütüphanesi ~/Music; diskler orada kendi adlarıyla)."""
        root = self._root(disk)
        rel = p.relative_to(root)
        return str(rel) if disk == "internal" else f"{disk}/{rel}"

    async def _duration(self, p):
        st = p.stat()
        key = (str(p), st.st_mtime)
        if key not in self._dur:
            proc = await asyncio.create_subprocess_exec(
                *LOW, "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p),
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            out, _ = await proc.communicate()
            try:
                self._dur[key] = float(out.decode().strip())
            except ValueError:
                self._dur[key] = 0.0
        return self._dur[key]

    async def list(self):
        out = []
        for d in targets():
            folder = Path(d["path"]) / FOLDER
            try:
                files = [p for p in folder.iterdir() if p.suffix.lower() in AUDIO_EXT and p.is_file() and not p.name.startswith(".")]
            except OSError:
                continue
            for p in files:
                try:
                    st = p.stat()
                    cover = p.suffix.lower() in ID3_EXT and bool((await asyncio.to_thread(_id3_read, p))[2])
                    out.append({"disk": d["id"], "name": p.name, "size": st.st_size, "mtime": st.st_mtime,
                                "duration": await self._duration(p), "cover": cover})
                except OSError:
                    pass
        out.sort(key=lambda x: x["mtime"], reverse=True)
        return {"items": out, "job": self.job}

    async def delete(self, disk, name):
        p = self._resolve(disk, name)
        await self.stop_preview()
        lib = self._mpd_rel(disk, p.parent)
        p.unlink()
        await self.storage._update_db(lib)
        return await self.list()

    async def tags(self, disk, name):
        """Dosyadaki sanatçı / şarkı adı etiketleri (yoksa boş) ve gömülü kapak var mı."""
        p = self._resolve(disk, name)
        if p.suffix.lower() in TAG_EXT:
            t = await asyncio.to_thread(_tags_read, p)
            return {"artist": t[0], "title": t[1], "cover": bool(t[2]), "album": t[3]}
        proc = await asyncio.create_subprocess_exec(
            *LOW, "ffprobe", "-v", "error", "-show_entries", "format_tags=artist,title", "-of", "json", str(p),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        out, _ = await proc.communicate()
        try:
            t = {k.lower(): v for k, v in (json.loads(out.decode() or "{}").get("format", {}).get("tags") or {}).items()}
        except ValueError:
            t = {}
        return {"artist": t.get("artist", ""), "title": t.get("title", ""), "cover": False}

    async def cover(self, disk, name):
        """Gömülü kapak (mime, bytes) ya da None."""
        p = self._resolve(disk, name)
        if p.suffix.lower() not in TAG_EXT:
            return None
        return (await asyncio.to_thread(_tags_read, p))[2]

    async def cover_search(self, artist, title, kind="song"):
        """Sanatçı + şarkı adıyla kapak adayları: önce iTunes, sonra Deezer (ikisi de ücretsiz, anahtarsız).
        [{url (büyük), thumb, artist, title, album, src}]"""
        # derleme sanatçı adları ("Various Artists", "Çeşitli Sanatçılar") aramayı bozar: albüm adıyla aranır
        if (artist or "").strip().casefold() in ("various artists", "various", "va", "çeşitli sanatçılar", "karışık"):
            artist = ""
        q = " ".join(x.strip() for x in (artist or "", title or "") if x and x.strip())
        if not q:
            return []
        if kind == "album":
            return await self._album_cover_search(q)

        def fetch(url):
            req = urllib.request.Request(url, headers={"User-Agent": "STM.audio"})
            with urllib.request.urlopen(req, timeout=6) as r:
                return json.loads(r.read().decode())
        out, seen = [], set()
        try:
            d = await asyncio.to_thread(fetch, services.get("itunes").rstrip("?") + "?" + urllib.parse.urlencode(
                {"term": q, "entity": "song", "limit": 10, "country": "TR"}))
            for r in d.get("results", []):
                a = r.get("artworkUrl100") or ""
                if a and a not in seen:
                    seen.add(a)
                    out.append({"url": a.replace("100x100bb", "600x600bb"), "thumb": a.replace("100x100bb", "200x200bb"),
                                "artist": r.get("artistName", ""), "title": r.get("trackName", ""),
                                "album": r.get("collectionName", ""), "src": "iTunes"})
        except Exception as e:  # noqa: BLE001
            log.info("iTunes kapak araması: %s", e)
        try:
            d = await asyncio.to_thread(fetch, services.get("deezer").rstrip("/") + "/search?" + urllib.parse.urlencode({"q": q, "limit": 10}))
            for r in d.get("data", []):
                al = r.get("album") or {}
                a = al.get("cover_big") or ""
                if a and a not in seen:
                    seen.add(a)
                    out.append({"url": a, "thumb": al.get("cover_medium") or a, "artist": (r.get("artist") or {}).get("name", ""),
                                "title": r.get("title", ""), "album": al.get("title", ""), "src": "Deezer"})
        except Exception as e:  # noqa: BLE001
            log.info("Deezer kapak araması: %s", e)
        # aynı albüm iki kaynaktan da gelir: albüm başına bir kapak
        uniq, albums = [], set()
        for c in out:
            k = (c["album"] or c["url"]).casefold().strip()
            if k not in albums:
                albums.add(k)
                uniq.append(c)
        return uniq[:16]

    async def _album_cover_search(self, q):
        """Klasöre kapak: albüm araması (iTunes entity=album, Deezer /search/album)."""
        def fetch(url):
            req = urllib.request.Request(url, headers={"User-Agent": "STM.audio"})
            with urllib.request.urlopen(req, timeout=6) as r:
                return json.loads(r.read().decode())
        out, seen = [], set()
        try:
            d = await asyncio.to_thread(fetch, services.get("itunes").rstrip("?") + "?" + urllib.parse.urlencode(
                {"term": q, "entity": "album", "limit": 12, "country": "TR"}))
            for r in d.get("results", []):
                a = r.get("artworkUrl100") or ""
                if a and a not in seen:
                    seen.add(a)
                    out.append({"url": a.replace("100x100bb", "600x600bb"), "thumb": a.replace("100x100bb", "200x200bb"),
                                "artist": r.get("artistName", ""), "title": "", "album": r.get("collectionName", ""), "src": "iTunes"})
        except Exception as e:  # noqa: BLE001
            log.info("iTunes albüm araması: %s", e)
        try:
            d = await asyncio.to_thread(fetch, services.get("deezer").rstrip("/") + "/search/album?" + urllib.parse.urlencode({"q": q, "limit": 12}))
            for r in d.get("data", []):
                a = r.get("cover_big") or ""
                if a and a not in seen:
                    seen.add(a)
                    out.append({"url": a, "thumb": r.get("cover_medium") or a, "artist": (r.get("artist") or {}).get("name", ""),
                                "title": "", "album": r.get("title", ""), "src": "Deezer"})
        except Exception as e:  # noqa: BLE001
            log.info("Deezer albüm araması: %s", e)
        return out[:16]

    @staticmethod
    def _download_cover(url):
        host = urllib.parse.urlparse(url).hostname or ""
        if not url.startswith("https://") or not any(host.endswith(h) for h in COVER_HOSTS):
            raise EditorError("Kapak adresi kabul edilmedi")
        req = urllib.request.Request(url, headers={"User-Agent": "STM.audio"})
        with urllib.request.urlopen(req, timeout=10) as r:
            data = r.read(3_000_001)
        if len(data) > 3_000_000:
            raise EditorError("Kapak çok büyük")
        if data[:3] == b"\xff\xd8\xff":
            return "image/jpeg", data
        if data[:8] == b"\x89PNG\r\n\x1a\n":
            return "image/png", data
        raise EditorError("Kapak indirilemedi")

    async def rename(self, disk, name, new_name=None, artist=None, title=None, cover_url=None, cover_remove=False):
        """Kaydı yeniden adlandır (uzantı korunur). Sanatçı / şarkı adı verilirse ad "Sanatçı - Şarkı" olur ve ikisi dosyanın
        içine etiket olarak yazılır; cover_url verilirse kapak indirilip gömülür (müzik çalarda da görünür). .aac / .mp3'te
        etiketler yerinde güncellenir (ses yeniden yazılmaz). Ses dalgası özeti yeni dosyaya taşınır, kayıt tarihi korunur."""
        p = self._resolve(disk, name)
        artist, title = (artist or "").strip()[:80], (title or "").strip()[:80]
        tagged = bool(artist or title)
        base = _safe_name(" - ".join(x for x in (artist, title) if x) if tagged else new_name)
        if not base:
            raise EditorError("Geçerli bir ad yazın")
        out = p.with_name(base + p.suffix)
        if out != p and out.exists() and out.name.lower() != p.name.lower():
            raise EditorError("Bu adda bir kayıt zaten var", 409)
        pic = None
        if cover_url:
            try:
                pic = await asyncio.to_thread(self._download_cover, cover_url)
            except EditorError:
                raise
            except Exception as e:  # noqa: BLE001
                log.info("kapak indirilemedi: %s", e)
                raise EditorError("Kapak indirilemedi (internet?)")
        if self.preview and self.preview["disk"] == disk and self.preview["name"] == name:
            await self.stop_preview()
        old_peaks = self._peaks_file(p)
        st = p.stat()
        id3 = p.suffix.lower() in TAG_EXT
        if id3 and (tagged or pic or cover_remove):
            try:
                await asyncio.to_thread(_tags_write, p, artist if tagged else None, title if tagged else None, pic, cover_remove)
            except Exception as e:  # noqa: BLE001
                log.warning("etiket yazılamadı: %s", e)
                raise EditorError("Etiket yazılamadı")
            os.utime(p, (st.st_atime, st.st_mtime))           # listedeki sırası (tarih) değişmesin
        elif tagged:                                            # diğer biçimler: kopyalayarak (yeniden kodlamadan)
            fmt = FMT.get(p.suffix.lower())
            tmp = p.with_name(".etiket-" + p.name)
            args = ["-i", str(p), "-map", "0:a", "-c", "copy", "-map_metadata", "0",
                    "-metadata", f"artist={artist}", "-metadata", f"title={title}"] + (["-f", fmt] if fmt else []) + [str(tmp)]
            try:
                await self._ff(args)
                ok = tmp.exists() and tmp.stat().st_size >= st.st_size * 0.9
            except (RuntimeError, OSError) as e:
                log.warning("etiket yazılamadı: %s", e)
                ok = False
            if not ok:
                tmp.unlink(missing_ok=True)
                raise EditorError("Etiket yazılamadı")
            os.utime(tmp, (st.st_atime, st.st_mtime))
            tmp.replace(p)
        if out != p:
            p.rename(out)
        try:
            if old_peaks.exists():
                old_peaks.rename(self._peaks_file(out))
        except OSError:
            pass
        for f in (self._mpd_rel(disk, p), self._mpd_rel(disk, out)):              # müzik çaların kapak önbelleği
            getattr(self.music, "_covers", {}).pop(f, None)
        await self.storage._update_db(self._mpd_rel(disk, out.parent))
        return {**await self.list(), "renamed": self._api_name(disk, out)}

    # ---------------------------------------------------------------- Gözat: disklerdeki her klasör
    def roots(self):
        out = [{"id": d["id"], "label": d["id"], "kind": d.get("kind", "disk"), "free": d.get("free")} for d in targets()]
        if MUSIC_DIR.is_dir():
            out.append({"id": "internal", "label": "Dahili Hafıza", "kind": "internal", "free": None})
        return out

    def _dir(self, disk, path):
        root = self._root(disk)
        d = root / path if path else root
        try:
            rd, rroot = d.resolve(), root.resolve()
        except OSError:
            raise EditorError("Klasör bulunamadı", 404)
        if (rd != rroot and rroot not in rd.parents) or ".." in Path(path or ".").parts or not d.is_dir():
            raise EditorError("Klasör bulunamadı", 404)
        return root, d

    async def browse(self, disk=None, path=""):
        """Diskler (disk yoksa) ya da bir klasörün alt klasörleri ve ses dosyaları."""
        if not disk:
            return {"roots": self.roots()}
        root, d = self._dir(disk, path)

        def scan():
            dirs, files = [], []
            try:
                entries = sorted(os.scandir(d), key=lambda e: e.name.casefold())
            except OSError as e:
                raise EditorError(f"Klasör okunamadı: {e}")
            for e in entries:
                if e.name.startswith("."):
                    continue
                try:
                    if disk == "internal" and d == root and e.is_symlink():
                        continue                          # dahili hafızadaki disk kısayolları (diskler ayrı listelenir)
                    if e.is_dir():
                        dirs.append({"name": e.name})
                    elif e.is_file() and os.path.splitext(e.name)[1].lower() in AUDIO_EXT:
                        st = e.stat()
                        files.append({"name": e.name, "path": str(Path(e.path).relative_to(root)), "size": st.st_size, "mtime": st.st_mtime})
                except OSError:
                    continue
            return dirs, files
        dirs, files = await asyncio.to_thread(scan)
        return {"disk": disk, "path": path or "", "dirs": dirs, "files": files[:1000]}

    async def info(self, disk, name):
        """Düzenleyicide açmak için: süre, boyut, tarih."""
        p = self._resolve(disk, name)
        st = p.stat()
        return {"disk": disk, "name": self._api_name(disk, p), "size": st.st_size, "mtime": st.st_mtime,
                "duration": await self._duration(p), "taggable": p.suffix.lower() in TAG_EXT}

    async def folder_info(self, disk, path):
        """Klasöre kapak: kaç şarkı, kaçında kapak var, en sık geçen sanatçı / albüm (kapak aramasına hazır)."""
        _root, d = self._dir(disk, path)

        def scan():
            from collections import Counter
            arts, albs, n, cov = Counter(), Counter(), 0, 0
            for f in sorted(d.iterdir()):
                if f.is_file() and f.suffix.lower() in TAG_EXT and not f.name.startswith("."):
                    a, _t, pic, al = _tags_read(f)
                    n += 1
                    cov += bool(pic)
                    if a:
                        arts[a] += 1
                    if al:
                        albs[al] += 1
            return {"count": n, "covered": cov, "artist": arts.most_common(1)[0][0] if arts else "",
                    "album": albs.most_common(1)[0][0] if albs else d.name}
        return await asyncio.to_thread(scan)

    async def folder_cover(self, disk, path, cover_url):
        """Klasördeki bütün şarkılara (MP3, AAC, FLAC, M4A) aynı kapağı göm. Kayıt tarihleri korunur."""
        _root, d = self._dir(disk, path)
        try:
            pic = await asyncio.to_thread(self._download_cover, cover_url)
        except EditorError:
            raise
        except Exception as e:  # noqa: BLE001
            log.info("kapak indirilemedi: %s", e)
            raise EditorError("Kapak indirilemedi (internet?)")
        playing = (self.radio.last_song or {}).get("file", "")

        def work():
            done, failed, skipped = 0, 0, 0
            for f in sorted(d.iterdir()):
                if not (f.is_file() and f.suffix.lower() in TAG_EXT and not f.name.startswith(".")):
                    continue
                if playing and playing == self._mpd_rel(disk, f):
                    skipped += 1                          # çalan dosyaya yazılmaz (ses takılabilir)
                    continue
                try:
                    st = f.stat()
                    _tags_write(f, None, None, pic, False)
                    os.utime(f, (st.st_atime, st.st_mtime))
                    getattr(self.music, "_covers", {}).pop(self._mpd_rel(disk, f), None)
                    done += 1
                except Exception as e:  # noqa: BLE001
                    log.info("kapak yazılamadı: %s (%s)", f.name, e)
                    failed += 1
            return {"done": done, "failed": failed, "skipped": skipped}
        res = await asyncio.to_thread(work)
        await self.storage._update_db(self._mpd_rel(disk, d) if d != self._root(disk) else (disk if disk != "internal" else ""))
        log.info("klasöre kapak: %s (%s)", d, res)
        return res

    # ---------------------------------------------------------------- ses dalgası
    def _peaks_file(self, p):
        st = p.stat()
        h = hashlib.sha1(f"{p}|{st.st_size}|{st.st_mtime}".encode()).hexdigest()[:20]
        return PEAKS_DIR / f"{h}.bin"

    async def peaks(self, disk, name):
        """Hazırsa tepe değerleri (bytes), değilse None (hesaplama başlar; bitince 'rec_peaks' yayınlanır)."""
        p = self._resolve(disk, name)
        f = self._peaks_file(p)
        if f.exists():
            return f.read_bytes()
        key = str(p)
        if key not in self._peak_jobs or self._peak_jobs[key].done():
            self._peak_jobs[key] = asyncio.get_running_loop().create_task(self._make_peaks(p, f, disk, name))
        return None

    async def _make_peaks(self, p, f, disk, name):
        dur = await self._duration(p)
        step = DECODE_RATE // PEAKS_PER_S
        out = bytearray()
        rest = np.zeros(0, dtype=np.int16)
        proc = await asyncio.create_subprocess_exec(
            *LOW, "ffmpeg", "-v", "error", "-i", str(p), "-vn", "-ac", "1", "-ar", str(DECODE_RATE), "-f", "s16le", "-",
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
        last_pub = 0.0
        try:
            while True:
                chunk = await proc.stdout.read(DECODE_RATE * 2 * 10)          # ~10 sn ses
                if not chunk:
                    break
                a = np.concatenate([rest, np.frombuffer(chunk[:len(chunk) // 2 * 2], dtype=np.int16)])
                n = len(a) // step
                if n:
                    blk = np.abs(a[:n * step].astype(np.int32)).reshape(n, step).max(axis=1)
                    out += np.minimum(255, blk * 255 // 32768).astype(np.uint8).tobytes()
                rest = a[n * step:]
                now = time.monotonic()
                if dur and now - last_pub > 0.5:
                    last_pub = now
                    hub.publish("rec_peaks", {"disk": disk, "name": name, "progress": min(0.99, len(out) / (dur * PEAKS_PER_S))})
            await proc.wait()
        except asyncio.CancelledError:
            proc.kill()
            raise
        if proc.returncode != 0 or not out:
            hub.publish("rec_peaks", {"disk": disk, "name": name, "error": "Kayıt okunamadı"})
            return
        PEAKS_DIR.mkdir(parents=True, exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_bytes(bytes(out))
        tmp.replace(f)
        self._prune()
        hub.publish("rec_peaks", {"disk": disk, "name": name, "progress": 1})

    def _prune(self, keep=60):
        """Eski ses dalgası özetlerini sil (en yeni 60 kalır)."""
        try:
            files = sorted(PEAKS_DIR.glob("*.bin"), key=lambda x: x.stat().st_mtime, reverse=True)
            for x in files[keep:]:
                x.unlink()
        except OSError:
            pass

    # ---------------------------------------------------------------- dinleme (MPD)
    async def play(self, disk, name, start, end=None):
        p = self._resolve(disk, name)
        pv = self.preview
        if pv and pv["disk"] == disk and pv["name"] == name and pv.get("task") and not pv["task"].done():
            # aynı kayıt zaten çalıyor: yalnız sar (kesintisiz; durdurup yeniden yüklemez)
            try:
                await self.radio._mpd("seekcur", str(max(0.0, float(start))))
                pv["start"], pv["end"], pv["pos"] = float(start), (float(end) if end is not None else None), float(start)
                return self.preview_state()
            except Exception:  # noqa: BLE001 — olmadıysa baştan yükle
                pass
        if not self.preview:                               # müzik çaların kaldığı yer: dinleme bitince geri yazılır
            self._resume = (self.music.saved_file, self.music.saved_elapsed)
        await self.stop_preview(clear=False)
        rel = self._mpd_rel(disk, p)
        await self.music._take_over()                     # radyo / telefon susar (müzik çaların klasörü değişmez)

        async def run(c):
            await c.clear()
            await c.add(rel)
        try:
            await self.radio._locked(run)
        except Exception:  # noqa: BLE001 — MPD henüz taramadıysa
            await self.storage._update_db(self._mpd_rel(disk, p.parent))
            await asyncio.sleep(1.5)
            await self.radio._locked(run)
        await self.radio.duck(0)
        await self.radio._mpd("play", 0)
        try:
            await self.radio._mpd("seekcur", str(max(0.0, float(start))))
        except Exception:  # noqa: BLE001
            pass
        self.radio.unduck_when_playing()
        self.preview = {"disk": disk, "name": name, "start": float(start), "end": float(end) if end is not None else None}
        self.preview["task"] = asyncio.get_running_loop().create_task(self._watch_preview(self.preview))
        return self.preview_state()

    async def _watch_preview(self, pv):
        """Seçimin sonuna gelince dur; konum ekrana 4 kez / sn gider."""
        try:
            while self.preview is pv:
                st = await self.radio._mpd("status")
                pos = float(st.get("elapsed") or 0)
                if st.get("state") != "play" or (pv["end"] is not None and pos >= pv["end"]):
                    break
                pv["pos"] = pos
                hub.publish("rec_preview", {"playing": True, "pos": pos, "disk": pv["disk"], "name": pv["name"]})
                await asyncio.sleep(0.25)
        except asyncio.CancelledError:
            return
        if self.preview is pv:
            await self.stop_preview()

    def preview_state(self):
        pv = self.preview
        return {"playing": bool(pv), "pos": pv.get("pos", pv["start"]) if pv else None,
                "disk": pv and pv["disk"], "name": pv and pv["name"]}

    async def stop_preview(self, clear=True):
        pv, self.preview = self.preview, None
        if not pv:
            return self.preview_state()
        if pv.get("task") and pv["task"] is not asyncio.current_task():
            pv["task"].cancel()
        try:
            await self.radio.duck(120)
            await self.radio._mpd("stop")
            if clear:
                await self.radio._locked(lambda c: c.clear())    # müzik çalar sonra kendi klasörüne döner
            await self.radio.unduck_now()
        except Exception as e:  # noqa: BLE001
            log.warning("önizleme durdurulamadı: %s", e)
        if clear and getattr(self, "_resume", None):
            self.music.saved_file, self.music.saved_elapsed = self._resume
            self._resume = None
            self.music._save()
        hub.publish("rec_preview", {"playing": False})
        return self.preview_state()

    # ---------------------------------------------------------------- kaydet
    async def save(self, disk, name, keep, new_name=None):
        """keep: [[başlangıç, bitiş], ...] (sn) — yeni dosya olarak yazılır, orijinal kalır."""
        if self.job and not self.job.get("finished"):
            raise EditorError("Bir kayıt zaten kaydediliyor")
        p = self._resolve(disk, name)
        dur = await self._duration(p)
        segs = []
        for s, e in sorted((max(0.0, float(a)), min(dur, float(b))) for a, b in keep):
            if e - s >= 0.2:
                segs.append((s, e))
        if not segs:
            raise EditorError("Kaydedilecek bölüm kalmadı")
        # "(düzenlendi)" eki birikmesin: düzenlenmiş bir kayıt yeniden kaydedilince "Ad (düzenlendi) (2)" olur
        stem = re.sub(r"( \(düzenlendi\))+( \(\d+\))?$", "", p.stem)
        base = _safe_name(new_name) or (stem + " (düzenlendi)")
        out = p.with_name(base + p.suffix)
        n = 2
        while out.exists():
            out = p.with_name(f"{base} ({n}){p.suffix}")
            n += 1
        await self.stop_preview()
        self.job = {"name": out.name, "disk": disk, "done": 0, "total": len(segs), "finished": False, "error": None}
        hub.publish("rec_edit", self.job)
        asyncio.get_running_loop().create_task(self._save(p, out, segs, disk))
        return self.job

    async def _save(self, p, out, segs, disk):
        fmt = FMT.get(p.suffix.lower(), "matroska")
        work = p.parent / f".duzenle-{os.getpid()}-{int(time.time())}"
        try:
            work.mkdir()
            parts = []
            for i, (s, e) in enumerate(segs):
                part = work / f"p{i}{p.suffix}"
                await self._ff(["-ss", f"{s:.3f}", "-to", f"{e:.3f}", "-i", str(p), "-vn", "-c", "copy", "-f", fmt, str(part)])
                parts.append(part)
                self.job["done"] = i + 1
                hub.publish("rec_edit", self.job)
            tmp = out.with_name(out.name + ".part")
            if len(parts) == 1:
                shutil.move(str(parts[0]), str(tmp))
            else:
                lst = work / "liste.txt"
                lst.write_text("".join(f"file '{x.name}'\n" for x in parts), encoding="utf-8")
                await self._ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-vn", "-c", "copy", "-f", fmt, str(tmp)])
            tmp.rename(out)
            log.info("düzenlenmiş kayıt yazıldı: %s (%d bölüm)", out, len(segs))
            await self.storage._update_db(self._mpd_rel(disk, out.parent))
        except Exception as e:  # noqa: BLE001
            log.warning("düzenleme kaydedilemedi: %s", e)
            self.job["error"] = "Kaydedilemedi" if not isinstance(e, EditorError) else str(e)
        finally:
            shutil.rmtree(work, ignore_errors=True)
            self.job["finished"] = True
            hub.publish("rec_edit", self.job)

    async def _ff(self, args):
        proc = await asyncio.create_subprocess_exec(*LOW, "ffmpeg", "-nostdin", "-v", "error", "-y", *args,
                                                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        _, err = await proc.communicate()
        if proc.returncode != 0:
            raise RuntimeError(err.decode(errors="replace").strip()[-200:] or "ffmpeg hatası")
