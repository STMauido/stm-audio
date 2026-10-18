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
from recorder import FOLDER, targets

log = logging.getLogger("rec_editor")

PEAKS_DIR = Path(__file__).resolve().parent.parent / "data" / "rec_peaks"
PEAKS_PER_S = 20
DECODE_RATE = 4000                     # tepe değerleri için yeterli; çözme hızlı olsun
AUDIO_EXT = {".mp3", ".aac", ".m4a", ".ogg", ".opus", ".flac", ".mka"}
FMT = {".mp3": "mp3", ".aac": "adts", ".flac": "flac", ".ogg": "ogg", ".opus": "ogg", ".mka": "matroska", ".m4a": "ipod"}
LOW = ["nice", "-n", "19", "ionice", "-c", "3"]
ID3_EXT = {".aac", ".mp3"}            # etiketler (ve kapak) dosyanın başındaki ID3'e yazılır; MPD / ffmpeg okur
COVER_HOSTS = ("mzstatic.com", "dzcdn.net")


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
    def _resolve(self, disk, name):
        """Yalnız kayıt klasöründeki bir dosya (yol dışına çıkılamaz)."""
        for d in targets():
            if d["id"] == disk:
                folder = Path(d["path"]) / FOLDER
                p = folder / name
                if "/" in name or name.startswith(".") or p.parent != folder or not p.is_file():
                    break
                return p
        raise EditorError("Kayıt bulunamadı", 404)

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
        p.unlink()
        await self.storage._update_db(f"{disk}/{FOLDER}")
        return await self.list()

    async def tags(self, disk, name):
        """Dosyadaki sanatçı / şarkı adı etiketleri (yoksa boş) ve gömülü kapak var mı."""
        p = self._resolve(disk, name)
        if p.suffix.lower() in ID3_EXT:
            t = await asyncio.to_thread(_id3_read, p)
            return {"artist": t[0], "title": t[1], "cover": bool(t[2])}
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
        if p.suffix.lower() not in ID3_EXT:
            return None
        return (await asyncio.to_thread(_id3_read, p))[2]

    async def cover_search(self, artist, title):
        """Sanatçı + şarkı adıyla kapak adayları: önce iTunes, sonra Deezer (ikisi de ücretsiz, anahtarsız).
        [{url (büyük), thumb, artist, title, album, src}]"""
        q = " ".join(x.strip() for x in (artist or "", title or "") if x and x.strip())
        if not q:
            return []

        def fetch(url):
            req = urllib.request.Request(url, headers={"User-Agent": "STM.audio"})
            with urllib.request.urlopen(req, timeout=6) as r:
                return json.loads(r.read().decode())
        out, seen = [], set()
        try:
            d = await asyncio.to_thread(fetch, "https://itunes.apple.com/search?" + urllib.parse.urlencode(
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
            d = await asyncio.to_thread(fetch, "https://api.deezer.com/search?" + urllib.parse.urlencode({"q": q, "limit": 10}))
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
        id3 = p.suffix.lower() in ID3_EXT
        if id3 and (tagged or pic or cover_remove):
            try:
                await asyncio.to_thread(_id3_write, p, artist if tagged else None, title if tagged else None, pic, cover_remove)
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
        for f in (f"{disk}/{FOLDER}/{name}", f"{disk}/{FOLDER}/{out.name}"):      # müzik çaların kapak önbelleği
            getattr(self.music, "_covers", {}).pop(f, None)
        await self.storage._update_db(f"{disk}/{FOLDER}")
        return await self.list()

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
        rel = f"{disk}/{FOLDER}/{p.name}"
        await self.music._take_over()                     # radyo / telefon susar (müzik çaların klasörü değişmez)

        async def run(c):
            await c.clear()
            await c.add(rel)
        try:
            await self.radio._locked(run)
        except Exception:  # noqa: BLE001 — MPD henüz taramadıysa
            await self.storage._update_db(f"{disk}/{FOLDER}")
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
            await self.storage._update_db(f"{disk}/{FOLDER}")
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
