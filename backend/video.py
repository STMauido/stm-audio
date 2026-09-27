"""Video kütüphanesi: dahili hafıza (~/Videos) + takılan USB / SD / SSD birimlerindeki video dosyaları.

- Oynatma ekrandaki tarayıcıda (<video>) olur; dosyalar /api/video/file/<id> ile (ileri-geri sarma
  için HTTP Range destekli) sunulur.
- ffprobe (varsa): süre, çözünürlük, video/ses biçimi — tarayıcının oynatamayacağı biçimler işaretlenir.
- ffmpeg (varsa): listedeki önizleme resmi (data/video_thumbs, bir kez üretilir).
- Kaldığı yer: data/video_state.json (her video için konum + son izlenen).
- Video oynarken radyo / müzik / telefon sesi durur (DAC tek programa ses verir), ekran kısılmaz.
"""
import asyncio
import hashlib
import json
import logging
import os
import shutil
import time
from pathlib import Path

import hub

log = logging.getLogger("video")

DATA = Path(__file__).resolve().parent.parent / "data"
STATE_FILE = DATA / "video_state.json"
META_FILE = DATA / "video_meta.json"
THUMB_DIR = DATA / "video_thumbs"
INTERNAL_DIR = Path.home() / "Videos"
VIDEO_EXT = {".mp4", ".m4v", ".mkv", ".webm", ".mov", ".avi", ".ts", ".m2ts", ".mpg", ".mpeg", ".wmv", ".flv", ".3gp"}
SKIP_DIRS = {"System Volume Information", "LOST.DIR", "$RECYCLE.BIN", ".Trashes", ".Spotlight-V100", ".fseventsd"}
SCAN_TTL = 30                  # sn: bu süre içinde tekrar istenirse önceki tarama kullanılır
# tarayıcının (Chromium) çözebildiği biçimler
OK_VIDEO = {"h264", "vp8", "vp9", "av1", "theora"}
OK_AUDIO = {"aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le", "mp2"}
OK_CONTAINER = {".mp4", ".m4v", ".mkv", ".webm", ".mov"}
CODEC_NAMES = {"hevc": "H.265 (HEVC)", "ac3": "Dolby Digital (AC3)", "eac3": "Dolby Digital Plus",
               "dts": "DTS", "truehd": "Dolby TrueHD", "mpeg4": "MPEG-4 (DivX/Xvid)", "mpeg2video": "MPEG-2",
               "msmpeg4v3": "DivX 3", "wmv3": "WMV", "vc1": "VC-1"}


def _read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def _nice_title(name):
    base = os.path.splitext(name)[0].replace("_", " ").replace(".", " ")
    return " ".join(base.split())


class VideoLibrary:
    def __init__(self, radio, storage):
        self.radio = radio
        self.storage = storage
        self.bt = None
        self.webapps = None
        self.playing = False                        # ekranda video oynuyor mu (ekran kısılmasın)
        self._scan = None                           # (zaman, liste)
        self._meta = _read_json(META_FILE, {})      # anahtar -> ffprobe bilgisi
        state = _read_json(STATE_FILE, {})
        self.positions = state.get("positions", {})  # id -> {"pos", "dur", "at"}
        self.last = state.get("last")
        self._probe_lock = asyncio.Semaphore(2)
        self._thumb_lock = asyncio.Semaphore(1)
        storage.on_change.append(self._storage_changed)

    # ---------------------------------------------------------------- kökler / kimlikler
    def roots(self):
        """{kök anahtarı: (yol, kaynak adı)}"""
        roots = {}
        INTERNAL_DIR.mkdir(parents=True, exist_ok=True)
        roots["internal"] = (str(INTERNAL_DIR), "Dahili Hafıza")
        for name, v in self.storage.volumes.items():
            kind = {"usb": "USB", "sd": "SD Kart", "ssd": "SSD"}.get(v["kind"], "Disk")
            roots[name] = (v["path"], kind + " · " + name)
        return roots

    def path_of(self, vid):
        """Video kimliğinden ('<kök>/<göreli yol>') gerçek dosya yolu; kök dışına çıkılamaz."""
        root_key, _, rel = vid.partition("/")
        roots = self.roots()
        if root_key not in roots or not rel:
            return None
        base = os.path.realpath(roots[root_key][0])
        full = os.path.realpath(os.path.join(base, rel))
        if not full.startswith(base + os.sep) or not os.path.isfile(full):
            return None
        return full

    async def _storage_changed(self):
        self._scan = None
        hub.publish("video_library", {"t": time.time()})

    # ---------------------------------------------------------------- tarama
    def _walk(self):
        items = []
        for key, (base, source) in self.roots().items():
            for dirpath, dirnames, filenames in os.walk(base):
                dirnames[:] = sorted(d for d in dirnames if not d.startswith(".") and d not in SKIP_DIRS)
                for fn in sorted(filenames):
                    if fn.startswith(".") or os.path.splitext(fn)[1].lower() not in VIDEO_EXT:
                        continue
                    full = os.path.join(dirpath, fn)
                    try:
                        st = os.stat(full)
                    except OSError:
                        continue
                    rel = os.path.relpath(full, base)
                    folder = os.path.dirname(rel).replace("_", " ")
                    items.append({"id": key + "/" + rel, "title": _nice_title(fn), "folder": folder,
                                  "source": source, "size": st.st_size, "mtime": int(st.st_mtime),
                                  "ext": os.path.splitext(fn)[1].lower()})
        return items

    async def list(self):
        if not self._scan or time.time() - self._scan[0] > SCAN_TTL:
            self._scan = (time.time(), await asyncio.to_thread(self._walk))
        items = []
        missing = []
        for v in self._scan[1]:
            meta = self._meta.get(self._meta_key(v))
            if meta is None:
                missing.append(v)
            items.append(self._public(v, meta))
        if missing and shutil.which("ffprobe"):
            asyncio.get_running_loop().create_task(self._probe_all(missing))
        return {"items": items, "last": self.last, "ffmpeg": bool(shutil.which("ffmpeg"))}

    def _meta_key(self, v):
        return f'{v["id"]}|{v["size"]}|{v["mtime"]}'

    def _public(self, v, meta):
        pos = self.positions.get(v["id"], {})
        dur = (meta or {}).get("duration") or pos.get("dur")
        out = {k: v[k] for k in ("id", "title", "folder", "source", "size")}
        out.update({
            "duration": dur,
            "position": pos.get("pos", 0),
            "resume": round(pos["pos"] / dur * 100) if dur and pos.get("pos") else 0,
            "width": (meta or {}).get("width"), "height": (meta or {}).get("height"),
            "vcodec": (meta or {}).get("vcodec"), "acodec": (meta or {}).get("acodec"),
            "problem": self._problem(v, meta),
        })
        return out

    @staticmethod
    def _problem(v, meta):
        """Tarayıcının oynatamayacağı biçim varsa kullanıcıya gösterilecek açıklama."""
        if not meta:
            return None if v["ext"] in OK_CONTAINER else "Bu dosya türü desteklenmiyor olabilir"
        vc, ac = meta.get("vcodec"), meta.get("acodec")
        if vc and vc not in OK_VIDEO:
            return "Görüntü biçimi desteklenmiyor: " + CODEC_NAMES.get(vc, vc)
        if ac and ac not in OK_AUDIO:
            return "Ses biçimi desteklenmiyor: " + CODEC_NAMES.get(ac, ac) + " (görüntü oynar, ses çıkmaz)"
        if v["ext"] not in OK_CONTAINER:
            return "Dosya türü (" + v["ext"].lstrip(".").upper() + ") desteklenmiyor olabilir"
        return None

    async def _probe_all(self, videos):
        changed = False
        for v in videos:
            key = self._meta_key(v)
            if key in self._meta:
                continue
            path = self.path_of(v["id"])
            if not path:
                continue
            meta = await self._probe(path)
            self._meta[key] = meta or {}
            changed = True
        if changed:
            try:
                _write_json(META_FILE, self._meta)
            except OSError:
                pass
            hub.publish("video_library", {"t": time.time()})

    async def _probe(self, path):
        async with self._probe_lock:
            try:
                proc = await asyncio.create_subprocess_exec(
                    "ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path,
                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
                out, _ = await asyncio.wait_for(proc.communicate(), 20)
                info = json.loads(out or b"{}")
            except (OSError, asyncio.TimeoutError, ValueError) as e:
                log.info("ffprobe başarısız (%s): %s", path, e)
                return None
        streams = info.get("streams", [])
        vs = next((s for s in streams if s.get("codec_type") == "video"
                   and not s.get("disposition", {}).get("attached_pic")), {})
        au = next((s for s in streams if s.get("codec_type") == "audio"), {})
        try:
            duration = float(info.get("format", {}).get("duration") or 0) or None
        except ValueError:
            duration = None
        return {"duration": duration, "vcodec": vs.get("codec_name"), "acodec": au.get("codec_name"),
                "width": vs.get("width"), "height": vs.get("height")}

    # ---------------------------------------------------------------- önizleme resmi
    async def thumb(self, vid):
        path = self.path_of(vid)
        if not path:
            return None
        st = os.stat(path)
        key = hashlib.sha1(f"{vid}|{st.st_size}|{int(st.st_mtime)}".encode()).hexdigest()
        jpg, none = THUMB_DIR / (key + ".jpg"), THUMB_DIR / (key + ".none")
        if jpg.exists():
            return jpg
        if none.exists() or not shutil.which("ffmpeg"):
            return None
        THUMB_DIR.mkdir(parents=True, exist_ok=True)
        async with self._thumb_lock:
            if jpg.exists():
                return jpg
            meta = next((m for k, m in self._meta.items() if k.startswith(vid + "|")), {}) or {}
            dur = meta.get("duration") or 0
            at = min(max(dur * 0.1, 2), 120) if dur else 5      # başlık/siyah ekrandan sonrası
            try:
                proc = await asyncio.create_subprocess_exec(
                    "ffmpeg", "-v", "error", "-ss", f"{at:.1f}", "-i", path, "-frames:v", "1",
                    "-vf", "scale=480:-2", "-q:v", "4", "-y", str(jpg),
                    stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
                await asyncio.wait_for(proc.wait(), 30)
            except (OSError, asyncio.TimeoutError):
                pass
            if not jpg.exists() or jpg.stat().st_size == 0:
                jpg.unlink(missing_ok=True)
                none.touch()
                return None
            return jpg

    # ---------------------------------------------------------------- oynatma durumu
    async def start(self, vid):
        """Video oynamaya başladı: DAC'ı boşalt (radyo / müzik / telefon / YouTube)."""
        self.playing = True
        self.last = vid
        self._save()
        if self.webapps and self.webapps.current:
            try:
                await self.webapps.close()
            except Exception as e:  # noqa: BLE001
                log.warning("uygulama kapatılamadı: %s", e)
        if self.bt:
            try:
                await self.bt.release_dac(pause_phone=True)
            except Exception as e:  # noqa: BLE001
                log.warning("Bluetooth bırakılamadı: %s", e)
        try:
            await self.radio.stop_any()
        except Exception as e:  # noqa: BLE001
            log.warning("radyo/müzik durdurulamadı: %s", e)
        hub.publish("video", self.state())
        return self.state()

    def stop(self):
        self.playing = False
        hub.publish("video", self.state())
        return self.state()

    def set_position(self, vid, pos, dur):
        if dur and pos >= dur - 15:
            self.positions.pop(vid, None)          # sonuna kadar izlendi: baştan başlasın
        else:
            self.positions[vid] = {"pos": round(pos, 1), "dur": dur, "at": int(time.time())}
        self.last = vid
        if len(self.positions) > 500:              # eski kayıtları at
            for k in sorted(self.positions, key=lambda k: self.positions[k]["at"])[:100]:
                self.positions.pop(k, None)
        self._save()
        return {"id": vid, "position": self.positions.get(vid, {}).get("pos", 0)}

    def _save(self):
        try:
            _write_json(STATE_FILE, {"positions": self.positions, "last": self.last})
        except OSError as e:
            log.warning("video durumu kaydedilemedi: %s", e)

    def state(self):
        return {"playing": self.playing, "last": self.last}
