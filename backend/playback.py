"""Çalma ayarları (müzik çalar): şarkılar arası yumuşak geçiş (crossfade) ve ses düzeyi eşitleme (ReplayGain).

İkisi de MPD'nin kendi özelliği; burada yalnız ayar (settings "playback") MPD'ye uygulanır:
  crossfade_s  -> MPD "crossfade" (sn; 0 = kapalı). Yalnız kuyruktaki şarkılar arasında; radyo yayınını etkilemez.
  normalize    -> MPD "replay_gain_mode track": her şarkı, dosyasındaki REPLAYGAIN_TRACK_GAIN etiketi kadar kısılır / açılır.

Etiketi olmayan şarkıda eşitleme bir şey yapmaz; bu yüzden "Şarkıları ölç" işi vardır: her dosyanın ses düzeyi ffmpeg
(EBU R128, ebur128 süzgeci) ile ölçülür ve ReplayGain 2 hedefine (-18 LUFS) göre kazanç + tepe değeri dosyanın ETİKETİNE
yazılır (mutagen). Sesin kendisi değişmez; etiketi tanımayan çalarlar yok sayar. clear() etiketleri geri siler.
Ölçülenler data/loudness.json içinde izlenir (yol -> [mtime, boyut, durum]); çalan şarkıya dokunulmaz (sonraki turda).
Kendiliğinden ölçme (auto_measure, varsayılan açık): eşitleme açıkken açılıştan ve kütüphaneye şarkı eklenince 2 dk sonra
ölçülmemiş şarkılar arka planda en düşük öncelikte ölçülür; ölçülemeyen (bozuk) dosyalar kendiliğinden yeniden denenmez.
"""
import asyncio
import json
import logging
import os
import re
import time
from pathlib import Path

import hub
import settings_store
from storage import MUSIC_DIR

log = logging.getLogger("playback")

DATA = Path(__file__).resolve().parent.parent / "data"
INDEX = DATA / "loudness.json"
TARGET = -18.0                              # ReplayGain 2 başvuru düzeyi (LUFS)
EXTS = {".mp3", ".flac", ".ogg", ".m4a"}
KEYS = ("REPLAYGAIN_TRACK_GAIN", "REPLAYGAIN_TRACK_PEAK")
RE_I = re.compile(r"\bI:\s*(-?\d+(?:\.\d+)?) LUFS")
RE_PEAK = re.compile(r"\bPeak:\s*(-?\d+(?:\.\d+)?|-?inf) dBFS")


def _tags(path):
    """(mutagen dosyası, tür) — tür: "id3" | "vorbis" | "mp4" | None"""
    import mutagen
    from mutagen.flac import FLAC
    from mutagen.mp3 import MP3
    from mutagen.mp4 import MP4
    from mutagen.oggvorbis import OggVorbis
    f = mutagen.File(path)
    if isinstance(f, MP3):
        return f, "id3"
    if isinstance(f, (FLAC, OggVorbis)):
        return f, "vorbis"
    if isinstance(f, MP4):
        return f, "mp4"
    return f, None


def has_gain(path):
    try:
        f, kind = _tags(path)
        if f is None or f.tags is None:
            return False
        if kind == "id3":
            return bool(f.tags.getall("TXXX:REPLAYGAIN_TRACK_GAIN") or f.tags.getall("TXXX:replaygain_track_gain"))
        if kind == "vorbis":
            return "replaygain_track_gain" in f.tags
        if kind == "mp4":
            return "----:com.apple.iTunes:replaygain_track_gain" in f.tags
    except Exception:  # noqa: BLE001
        pass
    return False


def write_gain(path, gain, peak):
    """Kazanç (dB) ve tepe (doğrusal) etiketlerini yaz; None ise sil. Dosyanın değişme zamanı korunmaz (MPD yeniden okusun)."""
    from mutagen.id3 import TXXX
    f, kind = _tags(path)
    if kind is None:
        raise ValueError("desteklenmeyen dosya türü")
    vals = None if gain is None else ("%.2f dB" % gain, "%.6f" % peak)
    if kind == "id3":
        if f.tags is None:
            if vals is None:
                return
            f.add_tags()
        for k in KEYS:
            f.tags.delall("TXXX:" + k)
            f.tags.delall("TXXX:" + k.lower())
        if vals:
            for k, v in zip(KEYS, vals):
                f.tags.add(TXXX(encoding=3, desc=k, text=[v]))
        f.save()                                         # ID3 sürümü ve diğer etiketler korunur
    elif kind == "vorbis":
        if f.tags is None:
            if vals is None:
                return
            f.add_tags()
        for k in KEYS:
            if k.lower() in f.tags:
                del f.tags[k.lower()]
        if vals:
            for k, v in zip(KEYS, vals):
                f.tags[k.lower()] = v
        f.save()
    else:
        from mutagen.mp4 import MP4FreeForm
        if f.tags is None:
            if vals is None:
                return
            f.add_tags()
        for k in KEYS:
            if "----:com.apple.iTunes:" + k.lower() in f.tags:
                del f.tags["----:com.apple.iTunes:" + k.lower()]
        if vals:
            for k, v in zip(KEYS, vals):
                f.tags["----:com.apple.iTunes:" + k.lower()] = [MP4FreeForm(v.encode())]
        f.save()


class Playback:
    def __init__(self, music):
        self.music = music
        self.job = None                       # {"mode": "scan"|"clear", "done", "total", "failed", "file"}
        self._task = None
        self._stop = False
        self._counts = None                   # (toplam, ölçülmüş) — son sayım
        self._auto_t = None                   # kendiliğinden ölçme zamanlayıcısı
        try:
            music.storage.on_change.append(self._library_changed)
        except AttributeError:
            pass
        try:
            self.index = json.loads(INDEX.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.index = {}

    # ---------------------------------------------------------------- MPD
    async def apply(self):
        cfg = settings_store.get("playback")
        try:
            await self.music._mpd("crossfade", max(0, min(int(cfg["crossfade_s"]), 12)))
            await self.music._mpd("replay_gain_mode", "track" if cfg["normalize"] else "off")
        except Exception as e:  # noqa: BLE001
            log.warning("çalma ayarları uygulanamadı: %s", e)
        self.publish()
        try:
            self.schedule_auto(60)                # eşitleme / kendiliğinden ölçme açıldıysa ölçülmemişler sıraya
        except RuntimeError:
            pass

    async def run(self):
        """Açılış: MPD hazır olunca ayarları uygula (MPD yeniden başlarsa değerler onun durum dosyasından gelir)."""
        for _ in range(20):
            try:
                await self.music._mpd("status")
                break
            except Exception:  # noqa: BLE001
                await asyncio.sleep(3)
        await self.apply()
        self.schedule_auto(120)

    # ---------------------------------------------------------------- kendiliğinden ölçme
    def schedule_auto(self, delay=120):
        """Eşitleme ve kendiliğinden ölçme açıksa, kısa bir beklemeden sonra ölçülmemiş şarkıları ölç (ard arda değişiklikler
        tek ölçüme toplanır)."""
        cfg = settings_store.get("playback")
        if not (cfg.get("normalize") and cfg.get("auto_measure", True)):
            return
        if self._auto_t and not self._auto_t.done():
            self._auto_t.cancel()
        self._auto_t = asyncio.get_running_loop().create_task(self._auto(delay))

    async def _auto(self, delay):
        try:
            await asyncio.sleep(delay)
        except asyncio.CancelledError:
            return
        if self.job:
            return
        try:
            self.start("scan", auto=True)
            log.info("kendiliğinden ölçme başladı")
        except ValueError:
            pass

    async def _library_changed(self):
        self.schedule_auto(120)

    # ---------------------------------------------------------------- kütüphane
    def _files(self):
        out = []
        for root, _dirs, names in os.walk(MUSIC_DIR, followlinks=True):
            for n in names:
                if os.path.splitext(n)[1].lower() in EXTS and not n.startswith("."):
                    out.append(os.path.join(root, n))
        out.sort()
        return out

    def _key(self, path):
        return os.path.relpath(path, MUSIC_DIR)

    def _known(self, path):
        """Dizindeki kayıt dosyayla hâlâ aynı mı: "ok" | "fail" | None (bilinmiyor / dosya değişmiş)."""
        rec = self.index.get(self._key(path))
        try:
            st = os.stat(path)
        except OSError:
            return None
        return rec[2] if rec and rec[0] == int(st.st_mtime) and rec[1] == st.st_size else None

    def _remember(self, path, state):
        try:
            st = os.stat(path)
            self.index[self._key(path)] = [int(st.st_mtime), st.st_size, state]
        except OSError:
            pass

    def _save_index(self):
        try:
            tmp = INDEX.with_name(INDEX.name + ".tmp")
            tmp.write_text(json.dumps(self.index, ensure_ascii=False), encoding="utf-8")
            tmp.replace(INDEX)
        except OSError as e:
            log.warning("ölçüm dizini kaydedilemedi: %s", e)

    def _count(self):
        """(toplam, ölçülmüş): bilinmeyen dosyaların etiketi bir kez okunur ve dizine yazılır."""
        files = self._files()
        done = changed = 0
        for p in files:
            state = self._known(p)
            if state is None:
                state = "ok" if has_gain(p) else "new"
                self._remember(p, state)
                changed += 1
            done += state == "ok"
        if changed:
            self._save_index()
        self._counts = (len(files), done)
        return self._counts

    async def refresh(self):
        await asyncio.to_thread(self._count)
        self.publish()
        return self.snapshot()

    # ---------------------------------------------------------------- ölçüm işi
    async def _measure(self, path):
        """(kazanç dB, tepe doğrusal) — ffmpeg ebur128; ölçülemezse None."""
        proc = await asyncio.create_subprocess_exec(
            "nice", "-n", "19", "ionice", "-c", "3", "ffmpeg", "-hide_banner", "-nostats", "-nostdin", "-i", path, "-map", "a:0",
            "-af", "ebur128=peak=true", "-f", "null", "-",
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE)
        try:
            _out, err = await asyncio.wait_for(proc.communicate(), 600)
        except asyncio.TimeoutError:
            proc.kill()
            return None
        tail = err.decode(errors="replace")[-1500:]
        i = RE_I.findall(tail)
        pk = RE_PEAK.findall(tail)
        if proc.returncode != 0 or not i:
            return None
        loud = float(i[-1])
        if loud < -60:                         # sessiz / ölçülemeyen parça
            return None
        peak_db = max((float(x) for x in pk if "inf" not in x), default=0.0)
        return TARGET - loud, 10 ** (peak_db / 20)

    def _playing(self):
        song = (self.music.last or {}).get("song") or {}
        return os.path.join(MUSIC_DIR, song["file"]) if (self.music.last or {}).get("active") and song.get("file") else None

    async def _work(self, mode):
        files = await asyncio.to_thread(self._files)
        if mode == "scan":
            auto = bool(self.job and self.job.get("auto"))      # kendiliğinden: bozuk dosyalar yeniden denenmez
            todo = [p for p in files if self._known(p) not in (("ok", "fail") if auto else ("ok",))
                    and not await asyncio.to_thread(has_gain, p)]
        else:
            todo = [p for p in files if self._known(p) == "ok" or await asyncio.to_thread(has_gain, p)]
        self.job.update(total=len(todo))
        self.publish()
        last_pub = 0.0
        for p in todo:
            if self._stop:
                break
            self.job["file"] = os.path.basename(p)
            if p == self._playing():           # çalan dosyanın etiketi yazılmaz (ses takılabilir): sonraki turda
                self.job["skipped"] = self.job.get("skipped", 0) + 1
                continue
            try:
                if mode == "scan":
                    res = await self._measure(p)
                    if res is None:
                        raise ValueError("ölçülemedi")
                    await asyncio.to_thread(write_gain, p, res[0], res[1])
                    self._remember(p, "ok")
                else:
                    await asyncio.to_thread(write_gain, p, None, None)
                    self._remember(p, "new")
            except Exception as e:  # noqa: BLE001  (salt okunur disk, bozuk dosya...)
                self.job["failed"] += 1
                self._remember(p, "fail" if mode == "scan" else "ok")
                log.info("%s: %s (%s)", "ölçülemedi" if mode == "scan" else "etiket silinemedi", os.path.basename(p), e)
            self.job["done"] += 1
            if time.monotonic() - last_pub > 1.0:
                last_pub = time.monotonic()
                self.publish()
                if self.job["done"] % 20 == 0:
                    await asyncio.to_thread(self._save_index)
        await asyncio.to_thread(self._save_index)
        try:
            await self.music._mpd("update")    # MPD yeni etiketleri okusun
        except Exception:  # noqa: BLE001
            pass
        result = dict(self.job, stopped=self._stop)
        self.job, self._task, self._stop = None, None, False
        await asyncio.to_thread(self._count)
        self.last_result = result
        self.publish()

    def start(self, mode, auto=False):
        if self.job:
            raise ValueError("Bir işlem zaten sürüyor")
        if mode not in ("scan", "clear"):
            raise ValueError("Bilinmeyen işlem")
        self.job = {"mode": mode, "done": 0, "total": 0, "failed": 0, "file": "", "auto": auto}
        self._stop = False
        self.last_result = None
        self._task = asyncio.create_task(self._work(mode))
        self.publish()

    def stop(self):
        if self.job:
            self._stop = True

    # ---------------------------------------------------------------- durum
    def snapshot(self):
        cfg = settings_store.get("playback")
        total, done = self._counts or (None, None)
        return {"crossfade_s": cfg["crossfade_s"], "normalize": bool(cfg["normalize"]), "auto_measure": bool(cfg.get("auto_measure", True)),
                "total": total, "measured": done,
                "job": self.job, "result": getattr(self, "last_result", None)}

    def publish(self):
        hub.publish("playback", self.snapshot())
