"""Müzik çalar (MP3 / FLAC / ...): ~/Music kütüphanesinden (dahili + takılan birimler) MPD ile çalar.

- Klasör seçilince o klasördeki tüm şarkılar (alt klasörler dahil) MPD kuyruğuna yüklenir.
- Radyo ile aynı MPD'yi kullanır: kuyrukta yerel dosya varsa müzik, adres (http) varsa radyo çalıyordur.
- Son klasör, şarkı ve konum saklanır (data/music_state.json): sayfa açılınca kaldığı yerden devam edilebilir.
- Favoriler: data/music_favorites.json (dosya yolları).
- Kapak: MPD'den (şarkıya gömülü resim ya da klasördeki cover.jpg), bellekte önbelleklenir.
"""
import asyncio
import hashlib
import io
import json
import logging
import os
import random
import time
import uuid
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("music")

DATA = Path(__file__).resolve().parent.parent / "data"
STATE_FILE = DATA / "music_state.json"
FAV_FILE = DATA / "music_favorites.json"
PL_FILE = DATA / "playlists.json"              # kullanıcının çalma listeleri: [{"id", "name", "files": [...]}]
SAVE_EVERY_S = 10
VIDEO_EXT = {".mp4", ".m4v", ".mkv", ".webm", ".mov", ".avi", ".ts", ".wmv", ".flv", ".3gp", ".mpg", ".mpeg"}
COVER_CACHE = 64
THUMB_DIR = DATA / "thumbs"                     # listedeki küçük kapaklar (diskte önbellek)
THUMB_SIZE = 112


class MusicError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message, self.status = message, status


def _read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def _quote(value):
    """MPD filtre ifadesi içinde tırnaklı değer."""
    return '"' + str(value).replace("\\", "\\\\").replace('"', '\\"') + '"'


def _float(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


CD_PREFIX = "cdda://"            # ses CD'si parçaları (MPD cdio_paranoia): cdda:///<parça>
CD_FOLDER = "cdda:"              # self.folder değeri: çalma listesi ses CD'si


PL_PREFIX = "pl:"                # self.folder değeri: çalma listesi ("pl:<id>"); "pl:favorites" = tüm favoriler
PL_FAV = PL_PREFIX + "favorites"
PL_MAX = 2000                    # bir listedeki en çok şarkı


def _is_pl(folder):
    return isinstance(folder, str) and folder.startswith(PL_PREFIX)


# Sanatçı / albüm görünümü: self.folder "artist:<ad>" ya da "album:<albüm sanatçısı>\x1f<albüm>"
ART_PREFIX, ALB_PREFIX, ALB_SEP = "artist:", "album:", "\x1f"
GEN_PREFIX, YR_PREFIX = "genre:", "year:"          # tür / yıl görünümü: "genre:<tür>", "year:<yyyy>"


def _is_set(folder):
    return isinstance(folder, str) and folder.startswith((ART_PREFIX, ALB_PREFIX, GEN_PREFIX, YR_PREFIX))


def _tag(v):
    """MPD etiketi bazen liste döner (çoklu değer): ilkini al."""
    if isinstance(v, list):
        v = v[0] if v else ""
    return (v or "").strip()


def _num(v):
    try:
        return int(str(_tag(v)).split("/")[0])
    except ValueError:
        return 0


def _is_cd(file):
    return (file or "").startswith(CD_PREFIX)


DLNA_URIS = set()                # DLNA ile gönderilen şarkı adres(ler)i (backend/dlna.py yazar): müzik çalarınmış gibi gösterilir


def _is_dlna(file):
    return bool(file) and file in DLNA_URIS


def _local(song):
    """Müzik çaların kendi çaldığı şey mi: yerel dosya, ses CD'si parçası ya da DLNA ile gönderilen şarkı (radyo akışı değil)."""
    f = (song or {}).get("file", "")
    return bool(f) and ("://" not in f or _is_cd(f) or _is_dlna(f))


def _title_from_file(path):
    base = os.path.splitext(os.path.basename(path))[0]
    return base.replace("_", " ")


HIRES_EXT = {"flac", "wav", "aiff", "aif", "alac", "ape", "wv", "dsf", "dff"}


def _hires(s):
    """Hi-Res: kayıpsız dosya ve CD'den yüksek (48 kHz üstü ya da 24 bit ve üzeri) ya da DSD. MPD kütüphanedeki
    her şarkının biçimini tutar ("Format: 96000:24:2", DSD'de "dsd64:2"). MP3 / AAC hiçbir zaman Hi-Res sayılmaz."""
    if os.path.splitext(s.get("file", ""))[1].lstrip(".").lower() not in HIRES_EXT:
        return False
    fmt = str(s.get("format") or "")
    if fmt.startswith("dsd"):
        return True
    rate, bits = (fmt + "::").split(":")[:2]
    return (rate.isdigit() and int(rate) > 48000) or bits in ("24", "32", "f")


def _song(s):
    f = s.get("file", "")
    title = s.get("title")
    if isinstance(title, list):
        title = title[0]
    artist = s.get("artist")
    if isinstance(artist, list):
        artist = ", ".join(artist)
    return {
        "file": f,
        "pos": int(s["pos"]) if "pos" in s else None,
        "title": title or _title_from_file(f),
        "artist": artist or s.get("albumartist") or "",
        "album": s.get("album") or "",
        "duration": _float(s.get("duration") or s.get("time")),
        "format": os.path.splitext(f)[1].lstrip(".").upper(),
        "hires": _hires(s),
    }


class MusicPlayer:
    def __init__(self, radio, storage):
        self.radio = radio
        self.storage = storage
        self.bt = None
        saved = _read_json(STATE_FILE, {})
        self.folder = saved.get("folder")           # kuyruğa yüklü klasör (~/Music'e göre yol, "" = hepsi)
        self.saved_file = saved.get("file")
        self.saved_elapsed = saved.get("elapsed") or 0
        self.favorites = set(_read_json(FAV_FILE, []))
        self.playlists = [p for p in _read_json(PL_FILE, []) if isinstance(p, dict) and p.get("id")]
        self.cd = None                   # çalan ses CD'sinin bilgisi (play_cd)
        self.dlna = None                 # DLNA alıcısı (backend/dlna.py bağlar): gönderilen şarkının adı / kapağı
        self.cd_device = "/dev/sr0"
        self.last = None
        self._last_save = 0
        self._covers = {}                           # dosya -> (mime, bytes) | None
        self._thumb_lock = asyncio.Semaphore(1)     # küçük kapaklar sırayla: kullanıcı komutları beklemesin
        self._fs_history = []            # klasörleri karışık çal: son çalınan klasörler (hemen yeniden seçilmesin)
        self._fs_busy = False
        radio.listeners.append(self._on_mpd)
        storage.on_change.append(self._library_changed)

    # ---------------------------------------------------------------- yardımcılar
    async def _mpd(self, name, *args):
        return await self.radio._mpd(name, *args)

    def _cd_song(self, s):
        """Ses CD'si parçası: adlar etiketten değil, diskin bilgisinden (MusicBrainz; yoksa "Parça 01") gelir."""
        f = s.get("file", "")
        try:
            n = int(f.rstrip("/").rsplit("/", 1)[-1])
        except ValueError:
            n = 0
        cd = self.cd or {}
        t = (cd.get("tracks") or {}).get(n) or {}
        return {"file": f, "pos": int(s["pos"]) if "pos" in s else None, "title": t.get("title") or "Parça %02d" % n,
                "artist": cd.get("artist") or "", "album": cd.get("album") or "Ses CD'si",
                "duration": _float(s.get("duration") or s.get("time")) or t.get("duration"), "format": "CD", "cd_track": n}

    def _s(self, s):
        f = s.get("file", "")
        if _is_dlna(f) and self.dlna:
            return self.dlna.song(s)
        return self._cd_song(s) if _is_cd(f) else _song(s)

    def _save(self, status=None, song=None):
        # CD (disk çıkabilir) ve DLNA şarkısı (geçici adres) kaldığı yer olarak saklanmaz
        if song and _local(song) and not _is_cd(song.get("file")) and not _is_dlna(song.get("file")):
            self.saved_file = song["file"]
            self.saved_elapsed = _float((status or {}).get("elapsed")) or 0
        try:
            _write_json(STATE_FILE, {"folder": self.folder, "file": self.saved_file, "elapsed": self.saved_elapsed})
        except OSError as e:
            log.warning("durum kaydedilemedi: %s", e)
        self._last_save = time.monotonic()

    def folder_name(self, path):
        if path is None:
            return None
        if path == CD_FOLDER:
            cd = self.cd or {}
            return "Ses CD'si" + (" · " + cd["album"] if cd.get("album") else "")
        if _is_pl(path):
            pl = self._pl(path)
            return "Favoriler" if path == PL_FAV else ("Liste · " + pl[0] if pl else "Çalma listesi")
        if path.startswith(ART_PREFIX):
            return "Sanatçı · " + path[len(ART_PREFIX):]
        if path.startswith(ALB_PREFIX):
            artist, _, album = path[len(ALB_PREFIX):].partition(ALB_SEP)
            return "Albüm · " + album + (" — " + artist if artist else "")
        if path.startswith(GEN_PREFIX):
            return "Tür · " + path[len(GEN_PREFIX):]
        if path.startswith(YR_PREFIX):
            return "Yıl · " + path[len(YR_PREFIX):]
        path = path.replace("_", " ")
        if path == "":
            return "Tüm Müzikler"
        parts = path.split("/")
        top = parts[0]
        kind = self.storage.kind_of(top)
        src = {"usb": "USB", "sd": "SD Kart", "ssd": "SSD", "disk": "Disk"}.get(kind)
        if src:
            head = src if top.upper() == src.upper() else src + " · " + top      # disk adı türüyle aynıysa "SSD · SSD" yazmasın
            return " / ".join([head] + parts[1:])
        return " / ".join(parts)

    def snapshot(self, status=None, song=None):
        status = status if status is not None else self.radio.last_status
        song = song if song is not None else self.radio.last_song
        active = _local(song)
        cur = self._s(song) if active else None
        # müzik çalmıyor: kaldığı şarkıyı göster (dosya silinmiş / disk çıkarılmışsa gösterme: kapağı boşuna istenmesin;
        # kayıt korunur, disk takılınca yine görünür)
        if not cur and self.saved_file and os.path.exists(os.path.join(os.path.expanduser("~/Music"), self.saved_file)):
            cur = {"file": self.saved_file, "pos": None, "title": _title_from_file(self.saved_file), "artist": "",
                   "album": "", "duration": None, "format": os.path.splitext(self.saved_file)[1].lstrip(".").upper()}
        rate, bits, channels = (status.get("audio", "") + "::").split(":")[:3] if active else ("", "", "")
        dlna = bool(active and cur and _is_dlna(cur["file"]))
        return {
            "active": active,
            "state": status.get("state") if active else "stop",
            "folder": None if dlna else self.folder,
            "folder_name": "DLNA" if dlna else self.folder_name(self.folder),
            "cd": bool(active and cur and _is_cd(cur["file"])),          # ses CD'sinden çalıyor (ekranda CD görseli)
            "dlna": dlna,                                                # ağdan (DLNA) gönderilen şarkı çalıyor
            "song": cur,
            "favorite": bool(cur and cur["file"] in self.favorites),
            "elapsed": _float(status.get("elapsed")) if active else self.saved_elapsed,
            "at": time.time(),
            "repeat": status.get("repeat") == "1",
            "random": status.get("random") == "1",
            "folder_shuffle": bool(settings_store.get("music").get("folder_shuffle")),
            "queue_length": int(status.get("playlistlength", 0)) if active else 0,
            "queue_version": status.get("playlist"),
            "bitrate": int(status["bitrate"]) if active and status.get("bitrate", "0").isdigit() else None,
            "samplerate": int(rate) if rate.isdigit() else None,
            "bits": bits or None,
            "channels": int(channels) if channels.isdigit() else None,
            "size": self._file_size(cur["file"]) if cur and not dlna and not _is_cd(cur["file"]) else None,   # Ses Yolu sayfası
        }

    def _file_size(self, f):
        """Çalan dosyanın boyutu (bayt); son dosya önbellekte, her durum güncellemesinde diske gidilmez."""
        cache = getattr(self, "_size_cache", None)
        if cache and cache[0] == f:
            return cache[1]
        try:
            size = os.path.getsize(os.path.join(os.path.expanduser("~/Music"), f))
        except OSError:
            size = None
        self._size_cache = (f, size)
        return size

    async def _audio_path(self, snap):
        """Ses yolu: BitPerfect (ses DAC'a hiç değiştirilmeden gidiyor mu) ve ReplayGain göstergeleri için. MPD çıkışları ~3 sn önbellekte."""
        now = time.monotonic()
        cache = getattr(self, "_path_cache", None)
        if not cache or now - cache[0] > 3:
            out = None
            try:
                outs = {o["outputname"]: o.get("outputenabled") == "1" for o in await self._mpd("outputs")}
                out = next((n for n in ("DAC Pro", "DAC Pro + EQ", "Bluetooth", "Bluetooth + EQ") if outs.get(n)), None)
            except Exception:  # noqa: BLE001
                pass
            rate = None
            try:
                hw = open("/proc/asound/Pro/pcm0p/sub0/hw_params").read()
                if "rate:" in hw:
                    rate = int(hw.split("rate:")[1].split()[0])
            except (OSError, ValueError, IndexError):
                pass
            cache = self._path_cache = (now, out, rate)
        _t, out, rate = cache
        rg = bool(settings_store.get("playback").get("normalize"))
        reason = None
        if not snap.get("active") or not snap.get("song"):
            reason = "Çalmıyor"
        elif snap["song"].get("format") in ("DSF", "DFF"):
            reason = "DSD, PCM'e çevriliyor"
        elif out in ("Bluetooth", "Bluetooth + EQ"):
            reason = "Bluetooth hoparlöre sıkıştırılarak gidiyor"
        elif out == "DAC Pro + EQ":
            reason = "Ekolayzır / oda düzeltmesi açık"
        elif out != "DAC Pro":
            reason = "Ses yolu bilinmiyor"
        elif rate and snap.get("samplerate") and rate != snap["samplerate"]:
            reason = "Örnekleme hızı dönüştürülüyor (%s → %s Hz)" % (snap["samplerate"], rate)
        elif rg:
            reason = "Ses düzeyi eşitleme (ReplayGain) sesi değiştiriyor"
        snap.update({"bitperfect": reason is None, "bitperfect_reason": reason, "replaygain": rg, "output": out, "dac_rate": rate})

    async def _on_mpd(self, status, song):
        snap = self.snapshot(status, song)
        try:
            await self._audio_path(snap)
        except Exception as e:  # noqa: BLE001 — gösterge bilgisi çalmayı engellemesin
            log.debug("ses yolu okunamadı: %s", e)
        prev = self.last
        # klasörleri karışık çal: klasör kendiliğinden bitti (çalarken durdu ve şarkı sonuna gelmişti) -> sıradaki klasör.
        # Kullanıcının durdurması, radyoya / videoya geçme, bekleme şarkının ortasında olduğu için tetiklemez.
        if (prev and prev.get("active") and prev.get("state") == "play" and status.get("state") == "stop"
                and not prev.get("cd") and not prev.get("dlna") and snap.get("folder_shuffle") and not self._fs_busy):
            dur = (prev.get("song") or {}).get("duration") or 0
            played = (prev.get("elapsed") or 0) + (time.time() - (prev.get("at") or time.time()))
            if dur and played >= dur - 4:
                asyncio.get_running_loop().create_task(self._next_folder())
        if snap["active"]:
            changed_song = not self.last or not self.last.get("song") or self.last["song"]["file"] != snap["song"]["file"]
            if changed_song or status.get("state") != "play" or time.monotonic() - self._last_save > SAVE_EVERY_S:
                self._save(status, song)
        self.last = snap
        hub.publish("music", snap)

    async def publish(self):
        """Güncel MPD durumunu oku ve yayınla (komut yanıtı en son durumu göstersin)."""
        status = await self._mpd("status")
        song = await self._mpd("currentsong") if status.get("state") in ("play", "pause") else {}
        await self._on_mpd(status, song)
        return self.last

    async def _library_changed(self):
        hub.publish("music_library", {"t": time.time()})

    # ---------------------------------------------------------------- kütüphane
    async def _count(self, path):
        if _is_set(path):
            return len(await self._set_songs(path))
        if _is_pl(path):
            pl = self._pl(path)
            return self._available(pl[1], await self._tops()) if pl else 0
        try:
            r = await self._mpd("count", f"(base {_quote(path)})")
            return int(r.get("songs", 0))
        except Exception:  # noqa: BLE001
            return 0

    async def folders(self):
        """Kaynaklara göre gruplanmış klasörler: her birim için 'tümü' + alt klasörler (şarkı sayılarıyla)."""
        top = await self._mpd("lsinfo", "")
        groups = {}
        root_files = 0
        for entry in top:
            if "directory" not in entry:
                if "file" in entry:
                    root_files += 1
                continue
            name = entry["directory"]
            kind = self.storage.kind_of(name)
            count = await self._count(name)
            if not count:
                continue
            group_key = name if kind != "internal" else "internal"
            label = {"usb": "USB Bellek", "sd": "SD Kart", "ssd": "SSD", "disk": "Disk"}.get(kind, "Dahili Hafıza")
            g = groups.setdefault(group_key, {"source": label + (" · " + name if kind != "internal" else ""),
                                              "kind": kind, "folders": []})
            if kind != "internal":
                g["folders"].append({"path": name, "name": "Tüm şarkılar", "count": count})
                for sub in await self._mpd("lsinfo", name):
                    if "directory" in sub:
                        n = await self._count(sub["directory"])
                        if n:
                            g["folders"].append({"path": sub["directory"],
                                                 "name": sub["directory"].split("/", 1)[1].replace("_", " "), "count": n})
            else:
                g["folders"].append({"path": name, "name": name.replace("_", " "), "count": count})
        if root_files:
            groups.setdefault("internal", {"source": "Dahili Hafıza", "kind": "internal", "folders": []})
        order = sorted(groups.values(), key=lambda g: (g["kind"] == "internal", g["source"]))
        updating = "updating_db" in (await self._mpd("status"))
        return {"groups": order, "updating": updating, "storage": self.storage.state()}

    async def queue(self):
        if not _local(self.radio.last_song) and not self.radio.last_status.get("state") in (None, "stop"):
            return await self._folder_list()                 # radyo çalıyor: hatırlanan klasörü göster
        items = await self._mpd("playlistinfo")
        if not items or not _local(items[0]):
            return await self._folder_list()                 # çalma listesi boş (ör. USB çıkarılıp takıldı)
        out = []
        for s in items:
            song = self._s(s)
            song["favorite"] = song["file"] in self.favorites
            out.append(song)
        return {"items": out, "version": self.radio.last_status.get("playlist")}

    async def _folder_list(self):
        """MPD'nin çalma listesi müzik değilken son klasörün şarkıları ("virtual"): liste boş görünmesin.
        Bir şarkıya dokunmak klasörü o şarkıdan başlatır (POST /api/music/folder). Çalma listesine dokunulmaz."""
        empty = {"items": [], "version": None}
        if self.folder is None:
            return empty
        try:
            if _is_set(self.folder):
                found = await self._set_songs(self.folder)
            elif _is_pl(self.folder):
                pl = self._pl(self.folder)
                found = await self._pl_songs(pl[1]) if pl else []
            else:
                found = await self._mpd("find", f"(base {_quote(self.folder)})")
        except Exception:  # noqa: BLE001 — birim takılı değil
            return empty
        out = []
        for i, s in enumerate(f for f in found if f.get("file")):
            song = _song(s)
            song["pos"] = i
            song["favorite"] = song["file"] in self.favorites
            out.append(song)
        return {"items": out, "version": None, "virtual": True, "folder": self.folder}

    # ---------------------------------------------------------------- çalma
    async def _take_over(self):
        """MPD'yi müzik için devral: telefon susar, radyo 'çalsın' istemez."""
        if self.radio.before_play:
            await self.radio.before_play()
        self.radio.release_for_music()

    async def _load(self, folder):
        files = None
        if _is_set(folder):                          # sanatçı / albüm: dosyalar dizinden, albüm sırasıyla
            files = [s["file"] for s in await self._set_songs(folder)]
            if not files:
                raise MusicError("Bu sanatçıya / albüme ait şarkı bulunamadı", 404)
        elif _is_pl(folder):                           # çalma listesi: şarkılar tek tek, listedeki sırayla
            pl = self._pl(folder)
            if not pl:
                raise MusicError("Çalma listesi bulunamadı", 404)
            files = [s["file"] for s in await self._pl_songs(pl[1])]
            if not files:
                raise MusicError("Bu listedeki şarkılara ulaşılamıyor; diski takılı mı?", 404)

        async def run(c):
            await c.clear()
            if files is None:
                await c.add(folder)
                return
            for f in files:
                try:
                    await c.add(f)
                except Exception:  # noqa: BLE001 — bu arada silinmiş dosya
                    pass
        await self.radio._locked(run)
        self.folder = folder
        self._save()

    async def play_cd(self, disc, track=None):
        """Ses CD'sini doğrudan çal: parçalar çalma listesine eklenir (kopyalamadan). disc: backend/disc.py info()["disc"]."""
        if not disc or disc.get("kind") != "audio" or disc.get("demo"):
            raise MusicError("Sürücüde ses CD'si yok", 404)
        tracks = disc.get("tracks") or []
        if not tracks:
            raise MusicError("CD'de parça bulunamadı", 404)
        self.cd = {"artist": disc.get("artist"), "album": disc.get("album"),
                   "tracks": {t["n"]: {"title": t.get("title"), "duration": t.get("duration")} for t in tracks}}
        await self._take_over()
        self.radio.slow_until = time.monotonic() + 60     # sürücü dönmeye başlarken MPD uzun süre yanıt vermez

        async def run(c):
            await c.clear()
            for t in tracks:
                # MPD adresi "cdda://[AYGIT]/PARÇA" biçiminde ve ilk "/" işaretinden bölüyor: aygıt yolu yazılırsa
                # ("cdda:///dev/sr0/3") "Bad track number" veriyor. Aygıt boş bırakılır: MPD sürücüyü kendisi bulur.
                await c.add("%s/%d" % (CD_PREFIX, t["n"]))
        await self.radio._locked(run)
        self.folder = CD_FOLDER
        pos = 0
        if track:
            pos = next((i for i, t in enumerate(tracks) if t["n"] == int(track)), 0)
        await self._mpd("play", pos)
        return await self.publish()

    async def release_cd(self):
        """Çalma listesi ses CD'siyse boşalt: MPD sürücüyü (duraklatılmışken bile) açık tutar, kopyalama okuyamaz."""
        if self.folder != CD_FOLDER:
            return False

        async def run(c):
            await c.stop()
            await c.clear()
        await self.radio._locked(run)
        self.folder = None
        await self.publish()
        await asyncio.sleep(2)          # MPD sürücüyü bıraksın
        return True

    async def play_folder(self, folder, file=None):
        if folder is None:
            raise MusicError("Klasör seçilmedi")
        if not await self._count(folder):
            raise MusicError("Bu klasörde çalınabilir şarkı yok", 404)
        await self._take_over()
        await self._load(folder)
        pos = 0
        if file:
            pos = await self._pos_of(file)
        elif (await self._mpd("status")).get("random") == "1":
            pos = None
        await (self._mpd("play", pos) if pos is not None else self._mpd("play"))
        return await self.publish()

    async def _pos_of(self, file):
        try:
            found = await self._mpd("playlistfind", "file", file)
            return int(found[0]["pos"]) if found else 0
        except Exception:  # noqa: BLE001
            return 0

    async def play(self, pos=None):
        """Oynat: kuyruktan bir şarkı (pos) ya da kaldığı yerden devam."""
        status = await self._mpd("status")
        if status.get("state") != "play":
            await self.radio.duck(0)                 # yumuşak başlangıç (radio.duck): ses akınca açılır
        try:
            return await self._play(status, pos)
        finally:
            self.radio.unduck_when_playing()

    async def _play(self, status, pos):
        if _local(self.radio.last_song) or (pos is not None and await self._queue_is_music()):
            if pos is not None:
                await self._take_over()
                await self._mpd("play", int(pos))
            elif status.get("state") == "pause":
                await self._take_over()
                await self._mpd("pause", 0)
            elif status.get("state") != "play":
                await self._take_over()
                await self._mpd("play")
            return await self.publish()
        # kuyruk müzik değil (radyo çalmış ya da boş): kaydedilen yerden devam
        if self.folder is None:
            raise MusicError("Önce bir klasör seçin", 404)
        await self._take_over()
        await self._load(self.folder)
        start = await self._pos_of(self.saved_file) if self.saved_file else 0
        await self._mpd("play", start)
        if self.saved_elapsed > 3:
            try:
                await self._mpd("seekcur", str(max(0, self.saved_elapsed - 2)))
            except Exception:  # noqa: BLE001
                pass
        return await self.publish()

    async def remove(self, pos, file):
        """Şarkıyı çalma listesinden çıkar (dosyaya dokunulmaz; klasör yeniden seçilince geri gelir)."""
        if not await self._queue_is_music():
            raise MusicError("Çalma listesi boş", 404)
        found = await self._mpd("playlistinfo", str(int(pos)))
        if not found or found[0].get("file") != file:    # liste bu arada değişmiş: dosyadan yerini bul
            found = await self._mpd("playlistfind", "file", file)
            if not found:
                raise MusicError("Şarkı listede yok", 404)
        await self._mpd("deleteid", found[0]["id"])
        if _is_pl(self.folder) and self.folder != PL_FAV:        # çalma listesinden çalıyor: şarkı listeden de çıkar
            for p in self.playlists:
                if PL_PREFIX + p["id"] == self.folder and file in p["files"]:
                    p["files"].remove(file)
                    self._pl_save()
        return await self.publish()

    async def _queue_is_music(self):
        items = await self._mpd("playlistinfo", "0:1")
        return bool(items) and _local(items[0])

    async def pause(self):
        if _local(self.radio.last_song) and self.radio.last_status.get("state") == "play":
            await self.radio.duck()                  # kısa kısılarak duraklat (DAC "pat" yapmasın)
            await self._mpd("pause", 1)
            await self.radio.unduck_now()
        return await self.publish()

    async def toggle(self):
        if _local(self.radio.last_song) and self.radio.last_status.get("state") == "play":
            return await self.pause()
        return await self.play()

    async def step(self, direction):
        if not _local(self.radio.last_song):
            return await self.play()
        status = await self._mpd("status")
        # önceki: şarkının başındaysa önceki şarkıya, değilse başa sar
        if direction < 0 and (_float(status.get("elapsed")) or 0) > 4:
            await self._mpd("seekcur", "0")
        else:
            await self._take_over()
            await self._mpd("next" if direction > 0 else "previous")
            if status.get("state") != "play":
                await self._mpd("play")
        return await self.publish()

    async def seek(self, seconds):
        if not _local(self.radio.last_song):
            raise MusicError("Çalan şarkı yok", 404)
        await self._mpd("seekcur", str(max(0.0, float(seconds))))
        return await self.publish()

    async def set_option(self, name, on):
        if name == "folder_shuffle":
            settings_store.put("music", {"folder_shuffle": bool(on)})
            if on and (await self._mpd("status")).get("repeat") == "1":
                await self._mpd("repeat", 0)              # tekrar açıkken klasör hiç bitmez: kapatılır
            return await self.publish()
        if name not in ("repeat", "random"):
            raise MusicError("Bilinmeyen seçenek")
        if name == "repeat" and on and settings_store.get("music").get("folder_shuffle"):
            settings_store.put("music", {"folder_shuffle": False})   # tekrar seçildi: klasörleri karışık çal kapanır
        await self._mpd(name, 1 if on else 0)
        return await self.publish()

    # ---------------------------------------------------------------- sanatçı / albüm dizini
    async def _index(self):
        """Kütüphane etiketlerinden sanatçı ve albüm dizini. MPD veritabanı değişmedikçe önbellekten (stats db_update)."""
        try:
            stamp = (await self._mpd("stats")).get("db_update")
        except Exception:  # noqa: BLE001
            stamp = None
        cache = getattr(self, "_lib", None)
        if cache and cache["stamp"] == stamp and stamp is not None:
            return cache
        songs = []
        for s in await self._mpd("listallinfo"):
            f = s.get("file")
            if not f or os.path.splitext(f)[1].lower() in VIDEO_EXT:
                continue
            songs.append(s)
        artists, albums, genres, years = {}, {}, {}, {}
        for s in songs:
            for g in {x.strip() for x in (s.get("genre") if isinstance(s.get("genre"), list) else [s.get("genre") or ""])
                      for x in str(x).replace(";", "/").split("/") if x.strip()}:
                genres.setdefault(g.strip().title() if g.islower() or g.isupper() else g.strip(), []).append(s)
            y = _tag(s.get("date"))[:4]
            if y.isdigit() and 1900 < int(y) < 2100:
                years.setdefault(y, []).append(s)
            artist = _tag(s.get("artist")) or "Bilinmeyen sanatçı"
            album = _tag(s.get("album"))
            aa = _tag(s.get("albumartist")) or _tag(s.get("artist"))
            a = artists.setdefault(artist, {"name": artist, "files": [], "albums": set()})
            a["files"].append(s)
            if album:
                a["albums"].add((aa, album))
                al = albums.setdefault((aa, album), {"artist": aa, "name": album, "files": [], "year": "", "added": ""})
                al["files"].append(s)
                al["year"] = al["year"] or _tag(s.get("date"))[:4]
                al["added"] = max(al["added"], s.get("last-modified") or "")
        order = lambda s: (_num(s.get("disc")), _num(s.get("track")), s.get("file", ""))
        for al in albums.values():
            al["files"].sort(key=order)
        for a in artists.values():
            a["files"].sort(key=lambda s: (_tag(s.get("album")).casefold(), *order(s)))
        by_album = lambda s: (_tag(s.get("albumartist") or s.get("artist")).casefold(), _tag(s.get("album")).casefold(), *order(s))
        for lst in list(genres.values()) + list(years.values()):
            lst.sort(key=by_album)
        self._lib = {"stamp": stamp, "artists": artists, "albums": albums, "genres": genres, "years": years}
        return self._lib

    @staticmethod
    def _sortkey(name):
        return name.casefold().replace("ı", "i").replace("ş", "s").replace("ğ", "g").replace("ü", "u").replace("ö", "o").replace("ç", "c")

    def _album_out(self, key, al):
        return {"key": ALB_PREFIX + key[0] + ALB_SEP + key[1], "name": al["name"], "artist": al["artist"], "year": al["year"],
                "songs": len(al["files"]), "cover": al["files"][0]["file"],
                "hires": sum(map(_hires, al["files"])) * 2 > len(al["files"])}      # şarkıların yarısından çoğu

    async def artists(self):
        lib = await self._index()
        out = [{"key": ART_PREFIX + a["name"], "name": a["name"], "songs": len(a["files"]), "albums": len(a["albums"])}
               for a in lib["artists"].values()]
        out.sort(key=lambda x: (x["name"] == "Bilinmeyen sanatçı", self._sortkey(x["name"])))
        return {"items": out}

    async def albums(self, min_songs=2):
        """Gerçek albümler (en az min_songs şarkılı); tek şarkılık single'lar sanatçı sayfasında."""
        lib = await self._index()
        out = [self._album_out(k, al) for k, al in lib["albums"].items() if len(al["files"]) >= min_songs]
        out.sort(key=lambda x: (self._sortkey(x["artist"]), x["year"] or "9999", self._sortkey(x["name"])))
        return {"items": out}

    async def artist(self, name):
        lib = await self._index()
        a = lib["artists"].get(name)
        if not a:
            raise MusicError("Sanatçı bulunamadı", 404)
        albs = [self._album_out(k, lib["albums"][k]) for k in a["albums"] if k in lib["albums"]]
        albs.sort(key=lambda x: (x["year"] or "9999", self._sortkey(x["name"])))
        singles = [_song(s) for s in a["files"] if not _tag(s.get("album"))]
        return {"key": ART_PREFIX + name, "name": name, "songs": len(a["files"]), "albums": albs,
                "singles": singles[:200], "cover": a["files"][0]["file"]}

    async def genres(self):
        """Türler (şarkı etiketlerindeki "genre"; "Pop/Rock" gibi çoklu türler ayrılır): ad, şarkı sayısı, kapak."""
        lib = await self._index()
        out = [{"key": GEN_PREFIX + g, "name": g, "songs": len(f), "cover": f[0]["file"]} for g, f in lib["genres"].items()]
        out.sort(key=lambda x: self._sortkey(x["name"]))
        return {"items": out}

    async def years(self):
        """Yıllar (yeniden eskiye); arayüz on yıllara göre gruplar."""
        lib = await self._index()
        out = [{"key": YR_PREFIX + y, "name": y, "decade": y[:3] + "0", "songs": len(f), "cover": f[0]["file"]}
               for y, f in lib["years"].items()]
        out.sort(key=lambda x: x["name"], reverse=True)
        return {"items": out}

    async def recent(self, limit=40):
        """Yeni eklenenler: dosyası en son eklenen albümler (tek şarkılık olanlar da)."""
        lib = await self._index()
        als = sorted(lib["albums"].items(), key=lambda kv: kv[1]["added"], reverse=True)[:limit]
        return {"items": [self._album_out(k, al) for k, al in als]}

    async def set_detail(self, key):
        """Tür / yıl sayfası: şarkıları (albüm sırasıyla)."""
        if not key.startswith((GEN_PREFIX, YR_PREFIX)):
            raise MusicError("Bilinmeyen görünüm", 400)
        files = await self._set_songs(key)
        if not files:
            raise MusicError("Şarkı bulunamadı", 404)
        name = key.split(":", 1)[1]
        return {"key": key, "name": name, "songs": len(files), "items": [_song(s) for s in files[:400]], "cover": files[0]["file"]}

    async def _set_songs(self, folder):
        lib = await self._index()
        if folder.startswith(GEN_PREFIX):
            return lib.get("genres", {}).get(folder[len(GEN_PREFIX):], [])
        if folder.startswith(YR_PREFIX):
            return lib.get("years", {}).get(folder[len(YR_PREFIX):], [])
        if folder.startswith(ART_PREFIX):
            a = lib["artists"].get(folder[len(ART_PREFIX):])
            return a["files"] if a else []
        artist, _, album = folder[len(ALB_PREFIX):].partition(ALB_SEP)
        al = lib["albums"].get((artist, album))
        return al["files"] if al else []

    async def _shuffle_candidates(self):
        """Klasörleri karışık çal için klasörler: disklerin ana klasörleri (alt klasörleriyle), dahili hafızanın klasörleri.
        CD, DLNA ve çalma listeleri dahil değil."""
        out = []
        try:
            top = await self._mpd("lsinfo", "")
        except Exception:  # noqa: BLE001
            return out
        for e in top:
            name = e.get("directory")
            if not name:
                continue
            if self.storage.kind_of(name) == "internal":
                if await self._count(name):
                    out.append(name)
                continue
            for sub in await self._mpd("lsinfo", name):
                d = sub.get("directory")
                if d and await self._count(d) and not await self._mostly_video(d):
                    out.append(d)
        return out

    async def _mostly_video(self, folder):
        """Klasördeki "şarkılar" aslında video mu (MPD mp4 / mkv'nin sesini de şarkı sayar): ilk 20 dosyanın çoğu video ise."""
        try:
            found = await self._mpd("find", f"(base {_quote(folder)})", "window", "0:20")
        except Exception:  # noqa: BLE001
            return False
        files = [f.get("file", "") for f in found if f.get("file")]
        vids = sum(1 for f in files if os.path.splitext(f)[1].lower() in VIDEO_EXT)
        return bool(files) and vids * 2 > len(files)

    async def _next_folder(self):
        """Çalan klasör bitti: son çalınan 3 klasör dışından rastgele bir klasör seç ve çal."""
        self._fs_busy = True
        try:
            cands = await self._shuffle_candidates()
            if self.folder and self.folder not in self._fs_history:
                self._fs_history.append(self.folder)
            self._fs_history = self._fs_history[-3:]
            pool = [c for c in cands if c not in self._fs_history] or [c for c in cands if c != self.folder] or cands
            if not pool:
                return
            nxt = random.choice(pool)
            self._fs_history = (self._fs_history + [nxt])[-3:]
            log.info("klasörleri karışık çal: sıradaki klasör %s", nxt)
            self.folder = nxt
            await self.play_folder(nxt)
            hub.publish("music_next_folder", {"folder": nxt, "name": self.folder_name(nxt)})
        except Exception as e:  # noqa: BLE001
            log.warning("sıradaki klasör çalınamadı: %s", e)
        finally:
            self._fs_busy = False

    def set_favorite(self, file, on):
        if _is_cd(file):
            raise MusicError("CD parçaları favorilere eklenemez")
        if _is_dlna(file):
            raise MusicError("Ağdan gönderilen şarkı favorilere eklenemez")
        if on:
            self.favorites.add(file)
        else:
            self.favorites.discard(file)
        _write_json(FAV_FILE, sorted(self.favorites))
        hub.publish("music_favorites", {"file": file, "favorite": bool(on)})
        if self.last and self.last.get("song") and self.last["song"]["file"] == file:
            self.last["favorite"] = bool(on)
            hub.publish("music", self.last)
        return {"file": file, "favorite": bool(on)}

    # ---------------------------------------------------------------- çalma listeleri
    def _pl(self, folder):
        """Klasör değeri ("pl:<id>") -> (ad, dosyalar) | None"""
        if folder == PL_FAV:
            return ("Favoriler", sorted(self.favorites))
        for p in self.playlists:
            if PL_PREFIX + p["id"] == folder:
                return (p["name"], list(p["files"]))
        return None

    def _pl_save(self):
        _write_json(PL_FILE, self.playlists)
        hub.publish("music_playlists", {"t": time.time()})

    async def _tops(self):
        """Kütüphanedeki üst klasörler (takılı diskler): listedeki şarkıların ulaşılabilirliğini hızlıca saymak için."""
        try:
            return {e["directory"] for e in await self._mpd("lsinfo", "") if "directory" in e}
        except Exception:  # noqa: BLE001
            return set()

    @staticmethod
    def _available(files, tops):
        return sum(1 for f in files if "/" not in f or f.split("/", 1)[0] in tops)

    async def _pl_songs(self, files):
        """Listedeki dosyaların kütüphanede bulunanları (etiketleriyle), listedeki sırayla."""
        tops, out = await self._tops(), []
        for f in files[:PL_MAX]:
            if "/" in f and f.split("/", 1)[0] not in tops:
                continue                             # diski takılı değil: sorma
            try:
                found = await self._mpd("find", f"(file == {_quote(f)})")
            except Exception:  # noqa: BLE001
                found = []
            if found and found[0].get("file"):
                out.append(found[0])
        return out

    async def playlists_list(self):
        tops = await self._tops()
        favs = sorted(self.favorites)
        out = [{"id": "favorites", "path": PL_FAV, "name": "Favoriler", "count": len(favs),
                "available": self._available(favs, tops), "builtin": True}]
        for p in self.playlists:
            out.append({"id": p["id"], "path": PL_PREFIX + p["id"], "name": p["name"], "count": len(p["files"]),
                        "available": self._available(p["files"], tops), "builtin": False})
        return out

    @staticmethod
    def _pl_clean(files):
        seen, out = set(), []
        for f in files or []:
            if isinstance(f, str) and f and f not in seen and not _is_cd(f) and not _is_dlna(f):
                seen.add(f)
                out.append(f)
        return out

    def _pl_find(self, pid):
        for p in self.playlists:
            if p["id"] == pid:
                return p
        raise MusicError("Çalma listesi bulunamadı", 404)

    def pl_create(self, name, files=None):
        name = " ".join((name or "").split())[:40]
        if not name:
            raise MusicError("Listeye bir ad ver")
        if any(p["name"].casefold() == name.casefold() for p in self.playlists):
            raise MusicError("Bu adda bir liste zaten var")
        if len(self.playlists) >= 100:
            raise MusicError("En fazla 100 liste olabilir")
        p = {"id": uuid.uuid4().hex[:10], "name": name, "files": self._pl_clean(files)[:PL_MAX], "created": time.time()}
        self.playlists.append(p)
        self._pl_save()
        return {"id": p["id"], "path": PL_PREFIX + p["id"], "name": name, "count": len(p["files"]), "added": len(p["files"])}

    def pl_update(self, pid, name=None, add=None, remove=None):
        p = self._pl_find(pid)
        added = 0
        if name is not None:
            name = " ".join(name.split())[:40]
            if not name:
                raise MusicError("Listeye bir ad ver")
            if any(o is not p and o["name"].casefold() == name.casefold() for o in self.playlists):
                raise MusicError("Bu adda bir liste zaten var")
            p["name"] = name
        if remove:
            gone = set(remove)
            p["files"] = [f for f in p["files"] if f not in gone]
        if add:
            have = set(p["files"])
            new = [f for f in self._pl_clean(add) if f not in have][:max(0, PL_MAX - len(p["files"]))]
            p["files"].extend(new)
            added = len(new)
        self._pl_save()
        return {"id": p["id"], "path": PL_PREFIX + p["id"], "name": p["name"], "count": len(p["files"]), "added": added}

    def pl_delete(self, pid):
        p = self._pl_find(pid)
        self.playlists.remove(p)
        self._pl_save()
        return {"ok": True}

    # ---------------------------------------------------------------- kapak
    async def cover(self, file):
        if _is_cd(file):                # CD'de gömülü resim yok; sormak MPD'yi diski okurken kilitler
            return None
        if _is_dlna(file):              # kapağı kumanda (telefon / sunucu) verir
            return await self.dlna.cover(file) if self.dlna else None
        if file in self._covers:
            return self._covers[file]
        result = None
        for cmd in ("readpicture", "albumart"):
            try:
                data = await self._mpd(cmd, file)
            except Exception:  # noqa: BLE001 - resim yok
                continue
            if data and data.get("binary"):
                result = (data.get("type") or "image/jpeg", data["binary"])
                break
        if len(self._covers) >= COVER_CACHE:
            self._covers.pop(next(iter(self._covers)))
        self._covers[file] = result
        return result

    async def thumb(self, file):
        """Listedeki küçük kapak (112 px JPEG): ilk seferde üretilir, data/thumbs'ta saklanır."""
        if _is_cd(file) or _is_dlna(file):
            return None
        key = hashlib.sha1(file.encode()).hexdigest()
        jpg, none = THUMB_DIR / (key + ".jpg"), THUMB_DIR / (key + ".none")
        if jpg.exists():
            return jpg.read_bytes()
        if none.exists():
            return None
        async with self._thumb_lock:
            if jpg.exists():
                return jpg.read_bytes()
            art = await self.cover(file)
            self._covers.pop(file, None)            # büyük resmi bellekte tutma
            THUMB_DIR.mkdir(parents=True, exist_ok=True)
            if not art:
                none.touch()
                return None
            try:
                data = await asyncio.to_thread(_make_thumb, art[1])
            except Exception as e:  # noqa: BLE001 - bozuk resim
                log.info("kapak küçültülemedi (%s): %s", file, e)
                none.touch()
                return None
            jpg.write_bytes(data)
            return data


def _make_thumb(raw):
    from PIL import Image
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    w, h = img.size
    side = min(w, h)
    img = img.crop(((w - side) // 2, (h - side) // 2, (w - side) // 2 + side, (h - side) // 2 + side))
    img.thumbnail((THUMB_SIZE, THUMB_SIZE))
    out = io.BytesIO()
    img.save(out, "JPEG", quality=82)
    return out.getvalue()
