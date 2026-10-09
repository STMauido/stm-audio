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
import time
from pathlib import Path

import hub

log = logging.getLogger("music")

DATA = Path(__file__).resolve().parent.parent / "data"
STATE_FILE = DATA / "music_state.json"
FAV_FILE = DATA / "music_favorites.json"
SAVE_EVERY_S = 10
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
        self.cd = None                   # çalan ses CD'sinin bilgisi (play_cd)
        self.dlna = None                 # DLNA alıcısı (backend/dlna.py bağlar): gönderilen şarkının adı / kapağı
        self.cd_device = "/dev/sr0"
        self.last = None
        self._last_save = 0
        self._covers = {}                           # dosya -> (mime, bytes) | None
        self._thumb_lock = asyncio.Semaphore(1)     # küçük kapaklar sırayla: kullanıcı komutları beklemesin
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
        path = path.replace("_", " ")
        if path == "":
            return "Tüm Müzikler"
        parts = path.split("/")
        top = parts[0]
        kind = self.storage.kind_of(top)
        src = {"usb": "USB", "sd": "SD Kart", "ssd": "SSD", "disk": "Disk"}.get(kind)
        if src:
            return " / ".join([src + " · " + top] + parts[1:]) if len(parts) > 1 else src + " · " + top
        return " / ".join(parts)

    def snapshot(self, status=None, song=None):
        status = status if status is not None else self.radio.last_status
        song = song if song is not None else self.radio.last_song
        active = _local(song)
        cur = self._s(song) if active else None
        if not cur and self.saved_file:            # müzik çalmıyor: kaldığı şarkıyı göster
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
            "queue_length": int(status.get("playlistlength", 0)) if active else 0,
            "queue_version": status.get("playlist"),
            "bitrate": int(status["bitrate"]) if active and status.get("bitrate", "0").isdigit() else None,
            "samplerate": int(rate) if rate.isdigit() else None,
            "bits": bits or None,
            "channels": int(channels) if channels.isdigit() else None,
        }

    async def _on_mpd(self, status, song):
        snap = self.snapshot(status, song)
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
        async def run(c):
            await c.clear()
            await c.add(folder)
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
        if name not in ("repeat", "random"):
            raise MusicError("Bilinmeyen seçenek")
        await self._mpd(name, 1 if on else 0)
        return await self.publish()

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
