"""Web radyo: istasyon listesi + MPD kontrolü + canlı durum yayını + kopan yayını yeniden bağlama."""
import asyncio
import json
import logging
import os
import signal
import re
import threading
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse

from mpd.asyncio import MPDClient

import hub
import settings_store
import hls_proxy

log = logging.getLogger("radio")
HLS_PORT = int(os.environ.get("MEDIAHUB_PORT", "8000"))    # MPD aktarıcıya bu porttan bağlanır (uvicorn --port)

DATA = Path(__file__).resolve().parent.parent / "data"
STATIONS_FILE = DATA / "stations.json"
STATE_FILE = DATA / "radio_state.json"
MPD_HOST, MPD_PORT = "localhost", 6600
RETRY_DELAYS = [3, 5, 10, 20, 30]   # yayın koparsa yeniden deneme aralıkları (sn)
MPD_TIMEOUT = 8          # MPD bu sürede yanıt vermezse donmuş sayılır ve yeniden başlatılır
MPD_TIMEOUT_CD = 45      # ses CD'si çalarken: sürücü dönmeye başlarken / parça ararken MPD uzun süre yanıt vermez
SILENT_AFTER = 15        # "çalıyor" görünüp bu kadar sn ses gelmezse yayın bozuk sayılır
SILENT_GIVE_UP = 3
NET_WAIT = "İnternet bağlantısı bekleniyor…"
MAX_FAVORITES = 20       # web radyo favori istasyon sınırı (alttaki şerit)       # aynı istasyonda bu kadar sessiz denemeden sonra vazgeç


class RadioError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


# ------------------------------------------------------------------ dosyalar
_file_lock = threading.Lock()


def _read_json(path, default):
    """Dosya bozuksa (ani elektrik kesintisi, SD kart hatası) önceki sağlam sürümden (.bak) açılır: istasyon listesi boş kalmasın."""
    for p in (path, path.with_name(path.name + ".bak")):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if p != path:
                log.warning("%s okunamadı: yedekten açıldı", path.name)
            return data
        except FileNotFoundError:
            continue
        except (OSError, ValueError):
            log.warning("%s bozuk", p.name)
    return default


def _write_json(path, data):
    with _file_lock:
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        _keep_backup(path)
        tmp.replace(path)


def _keep_backup(path):
    """Yazmadan önce mevcut dosya sağlamsa yedeğine (.bak) kopyalanır."""
    try:
        text = path.read_text(encoding="utf-8")
        json.loads(text)
        bak = path.with_name(path.name + ".bak.tmp")
        bak.write_text(text, encoding="utf-8")
        bak.replace(path.with_name(path.name + ".bak"))
    except (OSError, ValueError):
        pass


LOGOS = DATA / "logos"


def _remove_logo(name):
    if name and "/" not in name:
        try:
            (LOGOS / name).unlink()
        except OSError:
            pass


def load_stations():
    return _read_json(STATIONS_FILE, [])


def save_stations(stations):
    _write_json(STATIONS_FILE, stations)


def public_station(s):
    if s.get("temp"):                # istasyon dizininden geçici çalınan (listede yok): logo dizinin verdiği adres
        return {"id": s["id"], "name": s["name"], "url": s["url"], "genre": s.get("genre", ""), "favorite": False,
                "logo": s.get("favicon"), "codec": guess_codec(s["url"]), "temp": True, "uuid": s.get("uuid"),
                "country": s.get("country", "")}
    return {
        "id": s["id"], "name": s["name"], "url": s["url"], "genre": s.get("genre", ""),
        "favorite": bool(s.get("favorite")),
        "logo": f"/logos/{s['logo']}" if s.get("logo") else None,
        "codec": guess_codec(s["url"]),
    }


def guess_codec(url):
    u = url.lower()
    if ".m3u8" in u or "/hls/" in u:
        return "HLS"
    if "aac" in u:
        return "AAC"
    if "mp3" in u:
        return "MP3"
    if "ogg" in u or "opus" in u:
        return "OGG"
    return None


def _int(value, minimum=None):
    """MPD'den gelen metin değeri tam sayıya çevirir; yoksa/geçersizse None."""
    try:
        n = int(value)
    except (TypeError, ValueError):
        return None
    return None if minimum is not None and n < minimum else n


def _float(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def split_title(raw):
    """ICY başlığı 'SANATÇI - ŞARKI' ise ikiye ayırır."""
    raw = re.sub(r"\s+", " ", raw or "").strip()
    if not raw:
        return None, None
    parts = raw.split(" - ", 1)
    if len(parts) == 2 and parts[0] and parts[1]:
        return parts[0].strip(), parts[1].strip()
    return None, raw


# ------------------------------------------------------------------ denetleyici
class RadioController:
    def __init__(self):
        self.cmd = MPDClient()          # komutlar için
        self.cmd_lock = asyncio.Lock()
        self.before_play = None         # bt.py bağlar: radyo başlamadan önce telefonu duraklat, DAC'ı al
        self.volume_target = None       # ekranda gösterilen / MPD'ye gönderilecek ses (0-100)
        self.muted = False
        self.saved_volume = None        # sessize almadan önceki ses
        self._vol_task = None
        self._sent_volume = None        # MPD'ye en son gönderilen ses
        self._vol_changed_at = 0.0      # sesi en son bizim değiştirdiğimiz an (monotonic)
        self._ducked = False            # oynat / duraklat geçişinde ses geçici olarak en kısıkta (duck / unduck)
        self._duck_seq = 0
        self._fade = None               # kademeli geçiş: (başlangıç, bitiş, başlama zamanı, süre sn)
        saved = _read_json(STATE_FILE, {})
        self.current_id = saved.get("current_id")
        # istasyon dizininden listeye eklenmeden çalınan istasyon (id "dir:<uuid>"); listeyi hiç değiştirmez
        t = saved.get("temp")
        self.temp = t if isinstance(t, dict) and t.get("id") and t.get("url") else None
        self.desired = False            # kullanıcı radyonun çalmasını istiyor mu
        self.resume_on_boot = bool(saved.get("playing"))
        self.started_at = None          # canlı süre sayacı için
        self.retry_index = 0
        self.retry_task = None
        self.last_state = {}
        self.message = None             # kullanıcıya gösterilecek hata (ör. yayın çalışmıyor)
        self.silent_count = 0           # aynı istasyonda art arda sessiz deneme sayısı
        self.listeners = []             # MPD her değiştiğinde çağrılır: fn(status, song) (ör. müzik çalar)
        self.volume_listeners = []      # kullanıcının ses seviyesi değişince: fn() (ör. Bluetooth'taki uygulama sesi, audio_dsp)
        self.on_connect = []            # MPD'ye (yeniden) bağlanınca çağrılır (ör. doğru ses çıkışını aç)
        self.last_status, self.last_song = {}, {}
        self.slow_until = 0.0           # bu ana kadar (monotonic) MPD yavaş yanıt verebilir (CD yükleniyor)

    # ---- MPD bağlantısı ----
    async def _ensure(self, client):
        try:
            await client.ping()
        except Exception:  # noqa: BLE001 - bağlı değilse (yeniden) bağlan
            try:
                client.disconnect()
            except Exception:  # noqa: BLE001
                pass
            await client.connect(MPD_HOST, MPD_PORT)

    async def _recover_mpd(self):
        """MPD donduysa (ör. bozuk HLS yayını) öldür; systemd (mpd.socket) ilk bağlantıda yeniden başlatır."""
        log.warning("MPD yanıt vermedi, yeniden başlatılıyor")
        hls_proxy.event("MPD yanıt vermedi, yeniden başlatıldı")
        for pid in os.popen("pgrep -x -u %d mpd" % os.getuid()).read().split():
            try:
                os.kill(int(pid), signal.SIGKILL)
            except OSError:
                pass
        try:
            self.cmd.disconnect()
        except Exception:  # noqa: BLE001
            pass
        self.cmd = MPDClient()
        await asyncio.sleep(1)

    async def _locked(self, fn):
        """MPD komut(lar)ını kilitle ve süre sınırıyla çalıştır; donarsa MPD'yi kurtar."""
        async with self.cmd_lock:
            try:
                return await asyncio.wait_for(self._with_client(fn), self._timeout())
            except asyncio.TimeoutError:
                await self._recover_mpd()
                raise RadioError("Müzik servisi yanıt vermedi ve yeniden başlatıldı, tekrar deneyin", 503)

    def _timeout(self):
        """Ses CD'si çalarken MPD diski beklerken takılır; o sırada donmuş sayıp öldürme."""
        cd = str((self.last_song or {}).get("file") or "").startswith("cdda://")
        return MPD_TIMEOUT_CD if cd or time.monotonic() < self.slow_until else MPD_TIMEOUT

    async def _with_client(self, fn):
        await self._ensure(self.cmd)
        return await fn(self.cmd)

    async def _free_dac(self):
        """DAC'ı uyanık tutan bekletici (dac_keeper.py) varsa çek: MPD DAC'ı tek başına açacak."""
        keeper = getattr(self, "dac_keeper", None)
        if keeper:
            await keeper.release()

    async def _mpd(self, name, *args):
        if name == "play" or (name == "pause" and args and str(args[0]) == "0"):
            await self._free_dac()
        return await self._locked(lambda c: getattr(c, name)(*args))

    @staticmethod
    def _mpd_url(url):
        """MPD'ye verilecek adres: HLS (.m3u8) yayınlar yerleşik aktarıcıdan geçer (hls_proxy.py: çerez/oturum saklar,
        sunucu geçişlerini kendisi yapar, MPD'ye düz AAC akışı verir). Diğerleri olduğu gibi."""
        if hls_proxy.is_hls(url):
            return f"http://127.0.0.1:{HLS_PORT}/api/radio/hls/{hls_proxy.key_for(url)}"
        return url

    async def _load_url(self, url):
        await self._free_dac()
        url = self._mpd_url(url)

        async def run(c):
            await c.clear()
            await c.add(url)
            await c.play()
        await self._locked(run)

    # ---- yardımcılar ----
    def _station(self, sid):
        if self.temp and sid == self.temp["id"]:
            return self.temp
        for s in load_stations():
            if s["id"] == sid:
                return s
        return None

    def _save_state(self):
        temp = self.temp if self.temp and self.current_id == self.temp["id"] else None
        _write_json(STATE_FILE, {"current_id": self.current_id, "playing": self.desired, "temp": temp})

    async def _volume_db(self):
        """DAC'ın gerçek zayıflatması (dB): ALSA'dan okunur (MPD yüzdesinden hesaplamak tutmuyor)."""
        try:
            proc = await asyncio.create_subprocess_exec(
                "amixer", "-c", "Pro", "sget", "Digital",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            out, _ = await asyncio.wait_for(proc.communicate(), 2)
            m = re.search(r"\[(-?[\d.]+)dB\]", out.decode())
            return float(m.group(1)) if m else None
        except (OSError, asyncio.TimeoutError, ValueError):
            return None

    async def snapshot(self):
        status = await self._mpd("status")
        song = await self._mpd("currentsong") if status.get("state") in ("play", "pause") else {}
        self.last_status, self.last_song = status, song
        st = self._station(self.current_id) if self.current_id else None
        artist, title = split_title(song.get("title"))
        rate, bits, channels = (status.get("audio", "") + "::").split(":")[:3]
        state = {
            "state": status.get("state"),                  # play | stop | pause
            "desired": self.desired,
            "connecting": self.desired and status.get("state") != "play",
            "retrying": self.retry_index > 0,   # en az bir yeniden bağlanma denemesi yapıldı
            "error": status.get("error"),
            "station": public_station(st) if st else None,
            "stream_name": song.get("name"),
            "artist": artist,
            "title": title,
            "bitrate": _int(status.get("bitrate"), minimum=1),
            "samplerate": _int(rate),
            "bits": bits or None,
            "channels": _int(channels),
            "codec": guess_codec(st["url"]) if st else None,
            "volume": self._from_hw(_int(status.get("volume"), minimum=0)),   # -1 = ses kontrolü yok
            "muted": self.muted,
            "volume_db": await self._volume_db(),
            "started_at": self.started_at,
            "message": self.message,
        }
        return state

    async def _notify(self, listeners=True):
        """Durumu oku ve yayınla. listeners=False: yalnız ses seviyesi değişti; müzik / diğer dinleyiciler çağrılmaz
        (her ses adımında "music" durumu yollamak ekranı ve spektrumu takıltıyordu)."""
        read_at = time.monotonic()
        try:
            state = await self.snapshot()
        except Exception as e:  # noqa: BLE001
            log.warning("durum okunamadı: %s", e)
            return
        self.last_state = state
        # ses dışarıdan değiştiyse (ör. mpc) takip et; biz uygularken karışma.
        # Durum okuması (amixer dahil) yavaş: okuma sürerken kumanda/encoder sesi değiştirdiyse elimizdeki
        # değer eskidir — onu hedefe yazmak sonraki encoder adımında sesi birden düşürüyordu.
        if (state["volume"] is not None and not self._applying_volume() and not self.muted and not self._ducked
                and self._vol_changed_at < read_at and state["volume"] != self.volume_target):
            log.info("ses dışarıdan değişmiş: %s -> %s", self.volume_target, state["volume"])
            self.volume_target = state["volume"]
            self._sent_volume = state["volume"]     # geçişler gerçek seviyeden başlasın
        hub.publish("radio", state)
        if not listeners:
            return
        for fn in self.listeners:
            try:
                await fn(self.last_status, self.last_song)
            except Exception as e:  # noqa: BLE001
                log.warning("dinleyici hatası: %s", e)

    # ---- komutlar ----
    async def play(self, sid=None):
        sid = sid or self.current_id
        st = self._station(sid) if sid else None
        if not st:
            stations = load_stations()
            if not stations:
                raise RadioError("İstasyon listesi boş", 404)
            st = stations[0]
        if self.before_play:
            await self.before_play()
        self._cancel_retry()
        if st["id"] != self.current_id:
            self.silent_count = 0
        self.current_id, self.desired = st["id"], True
        self.message = None
        self.started_at = time.time()
        self._save_state()
        if self.last_status.get("state") != "play":
            await self.duck(0)                       # sessizlikten başlıyor: önce en kısık, ses akınca açılır
        await self._load_url(st["url"])
        self.unduck_when_playing()
        await self._notify()
        return self.last_state

    async def play_temp(self, item):
        """İstasyon dizinindeki bir istasyonu listeye eklemeden çal. item: {uuid, name, url, favicon, tags, country}."""
        self.temp = {"id": "dir:" + item["uuid"], "temp": True, "uuid": item["uuid"], "name": item["name"], "url": item["url"],
                     "genre": item["tags"][0].title() if item.get("tags") else "", "favicon": item.get("favicon"),
                     "country": item.get("country") or ""}
        return await self.play(self.temp["id"])

    def adopt_temp(self, url, sid):
        """Geçici çalınan istasyon listeye eklendi: çalan istasyon artık listedeki kaydı (kalp, logo, sıra onunla çalışır)."""
        if self.temp and self.current_id == self.temp["id"] and self.temp["url"].rstrip("/").lower() == (url or "").rstrip("/").lower():
            self.current_id, self.temp = sid, None
            self._save_state()
            return True
        return False

    async def stop(self):
        self._cancel_retry()
        self.desired = False
        self.message = None
        self.started_at = None
        self._save_state()
        playing = self.last_status.get("state") == "play"
        if playing:
            await self.duck()
        await self._mpd("stop")
        if playing:
            await self.unduck_now()
        await self._notify()
        return self.last_state

    def release_for_music(self):
        """Müzik çalar MPD'yi devralıyor: radyo 'çalsın' istemesin, yeniden bağlanmayı denemesin."""
        self._cancel_retry()
        self.desired = False
        self.message = None
        self.started_at = None
        self._save_state()

    async def stop_any(self):
        """Çalan ne varsa (radyo ya da müzik) durdur: DAC başka birine (telefon, YouTube) geçecek."""
        if self.desired:
            return await self.stop()
        if self.last_status.get("state") in ("play", "pause"):
            await self._mpd("stop")

    async def step(self, direction):
        stations = load_stations()
        if not stations:
            raise RadioError("İstasyon listesi boş", 404)
        ids = [s["id"] for s in stations]
        # listede olmayan (dizinden geçici çalınan) istasyondan: ileri listenin başına, geri sonuna
        i = ids.index(self.current_id) if self.current_id in ids else (-1 if direction > 0 else 0)
        return await self.play(ids[(i + direction) % len(ids)])

    # ---- ses seviyesi / sessiz ----
    # Ekran anında güncellenir ("volume" olayı), MPD'ye ise tek bir işçi döngüsü gönderir:
    #  - encoder çok hızlı çevrilirse aradaki değerler atlanır, sadece son değer gider
    #  - sessizden çıkarken ses kademeli yükselir (fade), sessize alırken kısaca kısılır
    #  - geçiş sırasında encoder çevrilirse geçiş bırakılır, yeni değer hemen uygulanır
    # MPD komutları asla yarıda iptal edilmez (bağlantı protokolü bozulmasın diye).
    # DAC Pro'da (PCM5242) %0 "tam susturma"dır: çip analog çıkışı kapatır, ses açılınca yeniden açarken hoparlörden
    # "pat" duyulur. Bu yüzden %0 DAC'a en düşük ses kademesi (HW_MIN, ~ -100 dB, duyulmaz) olarak gönderilir;
    # ekranda yine 0 / Sessiz görünür.
    HW_MIN = 1

    def _to_hw(self, v):
        return max(self.HW_MIN, v) if v is not None else v

    def _from_hw(self, v):
        # DAC'ta HW_MIN varken hedef 0 ise (sessiz ya da en kısık) 0 göster
        return 0 if v is not None and 0 <= v <= self.HW_MIN and (self.volume_target or 0) == 0 else v

    # ---- yumuşak oynat / duraklat ----
    # DAC, ses akışı durunca çıkışı kısar; akış yeniden başlayınca ~2 ms'de tam sese açar: hoparlörden "pat".
    # Bu yüzden: duraklatmadan önce ses kısa sürede en kısığa iner (duck), duraklatılır, ses seviyesi geri yazılır
    # (akış yok, duyulmaz). Oynatmadan önce ses en kısığa alınır, ses gerçekten akmaya başlayınca yumuşakça açılır.
    async def duck(self, ms=150):
        if self.muted or self._applying_volume():
            return
        cur = await self._current_volume()
        if cur <= 0:
            return
        self._ducked = True
        self._duck_seq += 1
        steps = max(1, int(ms / 30))
        for i in range(1, steps + 1):
            try:
                await self._mpd("setvol", self._to_hw(round(cur * (1 - i / steps))))
            except Exception:  # noqa: BLE001
                break
            if ms:
                await asyncio.sleep(ms / 1000 / steps)
        self._sent_volume = 0

    async def unduck_now(self):
        """Duraklatma / durdurma bitti: ses seviyesini geri yaz (akış yok, duyulmaz)."""
        if not self._ducked:
            return
        self._ducked = False
        if self.muted:
            return
        try:
            await self._mpd("setvol", self._to_hw(self.volume_target))
            self._sent_volume = self.volume_target
        except Exception as e:  # noqa: BLE001
            log.warning("ses geri yazılamadı: %s", e)

    def unduck_when_playing(self, ms=400, timeout=12):
        """Oynatma başladı: ses akmaya başlayınca en kısıktan hedefe yumuşakça çık (radyo tamponlarken bekler)."""
        if not self._ducked:
            return
        seq = self._duck_seq

        async def run():
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline and seq == self._duck_seq:
                try:
                    st = await self._mpd("status")
                except Exception:  # noqa: BLE001
                    break
                if st.get("state") == "play" and (_float(st.get("elapsed")) or 0) > 0.12:
                    break
                if st.get("state") == "stop" and time.monotonic() > deadline - timeout + 2:
                    break
                await asyncio.sleep(0.08)
            if seq != self._duck_seq or not self._ducked:
                return
            self._ducked = False
            if self.muted:
                return
            self._sent_volume = 0
            self._apply("duck", fade_ms=ms)
        asyncio.get_running_loop().create_task(run())

    def _applying_volume(self):
        return self._vol_task is not None and not self._vol_task.done()

    async def _current_volume(self):
        if self.volume_target is None:
            status = await self._mpd("status")
            self.volume_target = _int(status.get("volume"), minimum=0) or 0
        if self._sent_volume is None:
            self._sent_volume = self.volume_target
        return self.volume_target

    def volume_state(self, source=None):
        return {"volume": self.saved_volume if self.muted else self.volume_target,
                "muted": self.muted, "source": source}

    def _apply(self, source, fade_ms=0):
        self._vol_changed_at = time.monotonic()
        state = self.volume_state(source)
        if fade_ms > 0:
            start = self._sent_volume if self._sent_volume is not None else self.volume_target
            self._fade = (start, self.volume_target, time.monotonic(), fade_ms / 1000)
            # ekran göstergesi sesle aynı sürede aynı eğriyle ilerlesin
            state["fade"] = {"from": start, "to": self.volume_target, "ms": fade_ms}
        else:
            self._fade = None
        hub.publish("volume", state)
        for fn in self.volume_listeners:
            try:
                fn()
            except Exception as e:  # noqa: BLE001
                log.warning("ses dinleyicisi hatası: %s", e)
        if not self._applying_volume():
            self._vol_task = asyncio.create_task(self._volume_worker())
        return state

    async def _volume_worker(self):
        while True:
            fade = self._fade
            if fade:
                start, end, t0, duration = fade
                k = min(1.0, (time.monotonic() - t0) / duration)
                value = round(start + (end - start) * k)
                if k >= 1.0 and self._fade is fade:
                    self._fade = None
            else:
                value = self.volume_target
            if value != self._sent_volume:
                try:
                    await self._mpd("setvol", self._to_hw(value))
                    self._sent_volume = value
                except Exception as e:  # noqa: BLE001
                    log.warning("ses ayarlanamadı: %s", e)
                    self._fade = None
                    return
            if self._fade:
                await asyncio.sleep(0.03)       # ~33 adım/sn: kulağa pürüzsüz gelir
            elif self._sent_volume == self.volume_target:
                asyncio.get_running_loop().create_task(self._notify_after_volume())
                return

    async def _notify_after_volume(self):
        """Ses ayarı / geçişi bitti: atlanan "mixer" olayları yerine durumu bir kez yayınla."""
        await asyncio.sleep(0.05)
        if not self._applying_volume():
            await self._notify(listeners=False)

    async def set_volume(self, volume, source="api"):
        await self._current_volume()
        self.volume_target = max(0, min(100, int(volume)))
        self.muted = False
        return self._apply(source)

    async def change_volume(self, delta, source="encoder"):
        """Sesi göreli değiştirir. Sessizdeyken çevrilirse eski sesten devam eder."""
        base = (self.saved_volume or 0) if self.muted else await self._current_volume()
        self.muted = False
        self.volume_target = max(0, min(100, base + int(delta)))
        return self._apply(source)

    async def fade_out(self, fade_ms):
        """Uyku zamanlayıcısı: sesi yavaşça sıfıra indir (DAC'ın ses ayarı: radyo, müzik, telefon, uygulamalar hepsi).
        Önceki seviyeyi döndürür; her şey durduktan SONRA restore_volume ile geri alınmalı."""
        before = self.saved_volume if self.muted else await self._current_volume()
        self.muted = False
        self.volume_target = 0
        self._apply("sleep", fade_ms=fade_ms)
        await asyncio.sleep(fade_ms / 1000 + 0.3)
        return before

    def restore_volume(self, before):
        """Bir dahaki açılışta sessiz başlamasın."""
        self.volume_target = before or 20
        self._apply("sleep")

    async def fade_out_and_stop(self, fade_ms):
        """Sesi yavaşça kıs, radyoyu durdur, sesi eski seviyesine geri al."""
        before = await self.fade_out(fade_ms)
        await self.stop()
        self.restore_volume(before)

    async def toggle_mute(self, source="button"):
        current = await self._current_volume()
        cfg = settings_store.get("volume")
        if self.muted:
            self.muted = False
            self.volume_target = self.saved_volume or 20
            return self._apply(source, fade_ms=cfg["fade_in_ms"])     # yavaşça aç
        self.saved_volume = current if current > 0 else (self.saved_volume or 20)
        self.muted = True
        self.volume_target = 0
        return self._apply(source, fade_ms=cfg["fade_out_ms"])        # kısa kısılarak kapat

    def set_favorite(self, sid, favorite):
        stations = load_stations()
        for s in stations:
            if s["id"] == sid:
                if favorite and not s.get("favorite") and sum(1 for x in stations if x.get("favorite")) >= MAX_FAVORITES:
                    raise RadioError(f"En fazla {MAX_FAVORITES} favori istasyon olabilir", 409)
                s["favorite"] = bool(favorite)
                save_stations(stations)
                self._stations_changed()
                return public_station(s)
        raise RadioError("İstasyon bulunamadı", 404)

    def add_station(self, name, url, genre=""):
        name, url = (name or "").strip(), (url or "").strip()
        if not name or not re.match(r"^https?://", url):
            raise RadioError("İstasyon adı ve http(s):// ile başlayan yayın adresi gerekli")
        stations = load_stations()
        s = {"id": uuid.uuid4().hex[:12], "name": name, "url": url, "logo": None,
             "genre": genre.strip(), "favorite": False}
        stations.append(s)
        save_stations(stations)
        self._stations_changed()
        return public_station(s)

    def delete_station(self, sid):
        stations = load_stations()
        left = [s for s in stations if s["id"] != sid]
        if len(left) == len(stations):
            raise RadioError("İstasyon bulunamadı", 404)
        gone = next(s for s in stations if s["id"] == sid)
        save_stations(left)
        _remove_logo(gone.get("logo"))
        self._stations_changed()

    # ---- istasyon yönetimi (telefon / bilgisayar kumandası: /m) ----
    def _stations_changed(self):
        """Ekrandaki listeler yenilensin."""
        hub.publish("stations", {"count": len(load_stations()), "t": time.time()})

    def _find(self, stations, sid):
        for s in stations:
            if s["id"] == sid:
                return s
        raise RadioError("İstasyon bulunamadı", 404)

    def update_station(self, sid, name=None, url=None, genre=None):
        stations = load_stations()
        s = self._find(stations, sid)
        if name is not None:
            if not name.strip():
                raise RadioError("İstasyon adı boş olamaz")
            s["name"] = name.strip()
        if url is not None:
            if not re.match(r"^https?://", url.strip()):
                raise RadioError("Yayın adresi http:// ya da https:// ile başlamalı")
            s["url"] = url.strip()
        if genre is not None:
            s["genre"] = genre.strip()
        save_stations(stations)
        self._stations_changed()
        return public_station(s)

    def reorder(self, ids):
        """Listeyi verilen sıraya dizer (listede olmayanlar sona, eski sıralarıyla)."""
        stations = load_stations()
        pos = {sid: i for i, sid in enumerate(ids)}
        old = {s["id"]: i for i, s in enumerate(stations)}
        stations.sort(key=lambda s: pos.get(s["id"], len(pos) + old[s["id"]]))
        save_stations(stations)
        self._stations_changed()
        return [public_station(s) for s in stations]

    def set_logo(self, sid, data):
        """Resmi (jpg / png / webp / gif ...) en fazla 512 px'e küçültüp kaydeder."""
        from io import BytesIO
        from PIL import Image, UnidentifiedImageError
        stations = load_stations()
        s = self._find(stations, sid)
        try:
            img = Image.open(BytesIO(data))
            img.load()
        except (UnidentifiedImageError, OSError):
            raise RadioError("Resim okunamadı (jpg, png ya da webp olmalı)")
        img.thumbnail((512, 512))
        has_alpha = img.mode in ("RGBA", "LA", "P")
        name = f"{sid}-{uuid.uuid4().hex[:6]}." + ("png" if has_alpha else "jpg")
        LOGOS.mkdir(parents=True, exist_ok=True)
        if has_alpha:
            img.convert("RGBA").save(LOGOS / name, optimize=True)
        else:
            img.convert("RGB").save(LOGOS / name, quality=88)
        old = s.get("logo")
        s["logo"] = name
        save_stations(stations)
        _remove_logo(old)
        self._stations_changed()
        return public_station(s)

    def delete_logo(self, sid):
        stations = load_stations()
        s = self._find(stations, sid)
        old, s["logo"] = s.get("logo"), None
        save_stations(stations)
        _remove_logo(old)
        self._stations_changed()
        return public_station(s)

    # ---- kopan yayını yeniden bağlama ----
    def _cancel_retry(self):
        if self.retry_task and not self.retry_task.done():
            self.retry_task.cancel()
        self.retry_task = None
        self.retry_index = 0

    async def _retry_loop(self):
        while self.desired:
            delay = RETRY_DELAYS[min(self.retry_index, len(RETRY_DELAYS) - 1)]
            log.info("yayın durdu, %s sn sonra yeniden denenecek", delay)
            st0 = self._station(self.current_id)
            hls_proxy.event(f"{st0['name'] if st0 else '?'}: yayın durdu, {delay} sn sonra yeniden bağlanılacak"
                            f" (MPD hatası: {self.last_status.get('error') if isinstance(self.last_status, dict) else None})")
            await asyncio.sleep(delay)
            if not self.desired:
                return
            try:
                status = await self._mpd("status")
                if status.get("state") == "play":
                    self.retry_index = 0
                    return
                st = self._station(self.current_id)
                if not st:
                    return
                if not await self._net_ok(st["url"]):                 # internet yok: ekranda söyle, beklemeye devam
                    if self.message != NET_WAIT:
                        log.warning("%s: internet bağlantısı yok, bekleniyor", st["name"])
                        self.message = NET_WAIT
                        await self._notify()
                    self.retry_index = min(self.retry_index + 1, len(RETRY_DELAYS) - 1)
                    continue
                await self._load_url(st["url"])
            except Exception as e:  # noqa: BLE001
                log.warning("yeniden bağlanma hatası: %s", e)
            self.retry_index += 1
            await self._notify()
            await asyncio.sleep(4)   # başlaması için süre tanı
            try:
                if (await self._mpd("status")).get("state") == "play":
                    self.retry_index = 0
                    await self._notify()
                    return
            except Exception:  # noqa: BLE001
                pass

    def _check_watchdog(self, state):
        if self.desired and state.get("state") != "play":
            if not self.retry_task or self.retry_task.done():
                self.retry_task = asyncio.create_task(self._retry_loop())

    async def _health_loop(self):
        """Durum 'play' görünüp ses gelmiyorsa (bozuk yayın) yeniden dene, sonunda vazgeç."""
        silent_since = None
        while True:
            await asyncio.sleep(5)
            if not self.desired:
                silent_since = None
                continue
            try:
                status = await self._mpd("status")
            except Exception:  # noqa: BLE001 - MPD kurtarılıyor olabilir
                continue
            if status.get("state") == "play" and "audio" in status:
                silent_since = None
                if self.message == NET_WAIT:
                    self.message = None
                    self._net_waiting = False
                    await self._notify()
                if time.time() - (self.started_at or 0) > 60:
                    self.silent_count = 0          # bir dakika sorunsuz çaldı
                continue
            if status.get("state") != "play":
                silent_since = None
                # durdu: yeniden bağlanma bekçisi ilgilenir. MPD olayı kaçırılmış olabilir
                # (ör. açılışta olay dinleyicisi bağlanmadan yayın düştüyse), burada da tetikle.
                self._check_watchdog(status)
                continue
            silent_since = silent_since or time.time()
            if time.time() - silent_since < SILENT_AFTER:
                continue
            silent_since = None
            st = self._station(self.current_id)
            name = st["name"] if st else "İstasyon"
            # İnternet kesikken HLS yayınları "çalıyor" görünüp sessiz kalır: bu bozuk yayın değil, vazgeçme (yoksa ~1 dk
            # sonra radyo durur, internet gelince de kapalı kalırdı). Bağlantı gelince yeniden yüklenir.
            if st and not await self._net_ok(st["url"]):
                if self.message != NET_WAIT:
                    log.warning("%s: internet bağlantısı yok, bekleniyor", name)
                    self.message = NET_WAIT
                    await self._notify()
                self._net_waiting = True
                continue
            if getattr(self, "_net_waiting", False):          # bağlantı geldi: sayaç sıfırdan, yayın yeniden açılır
                self._net_waiting = False
                self.message = None
                self.silent_count = 0
                log.info("%s: internet geldi, yeniden bağlanılıyor", name)
                try:
                    await self._load_url(st["url"])
                except Exception as e:  # noqa: BLE001
                    log.warning("yeniden bağlanılamadı: %s", e)
                continue
            self.silent_count += 1
            if self.silent_count >= SILENT_GIVE_UP:
                log.warning("%s: ses gelmiyor, vazgeçildi", name)
                hls_proxy.event(f"{name}: ses gelmiyor, vazgeçildi")
                self._cancel_retry()
                self.desired, self.started_at, self.silent_count = False, None, 0
                self._save_state()
                try:
                    await self._mpd("stop")
                except Exception:  # noqa: BLE001 - MPD kurtarıldıysa zaten durmuştur
                    pass
                self.message = f"{name} yayını şu an çalışmıyor"
                await self._notify()
            else:
                log.warning("%s: ses gelmiyor, yeniden deneniyor (%d)", name, self.silent_count)
                hls_proxy.event(f"{name}: ses gelmiyor, yeniden deneniyor ({self.silent_count})")
                try:
                    await self._load_url(st["url"])
                except Exception as e:  # noqa: BLE001
                    log.warning("yeniden deneme başarısız: %s", e)

    async def _resume_on_boot(self):
        """Kapanmadan önce radyo çalıyorsa: ağ hazır olunca son istasyondan devam et."""
        st = self._station(self.current_id)
        if not st:
            return
        self.desired = True                 # ekranda "Bağlanıyor…" görünsün
        await self._notify()
        await self._wait_for_network(st["url"])
        if not self.desired or self.current_id != st["id"]:
            return                          # beklerken kullanıcı durdurdu / başka istasyon seçti
        log.info("açılışta son istasyona devam ediliyor: %s", st["name"])
        try:
            await self.play(st["id"])
        except Exception as e:  # noqa: BLE001
            log.warning("açılışta devam edilemedi: %s", e)

    @staticmethod
    async def _net_ok(url, timeout=4.0):
        """İstasyonun sunucusuna kısa bir bağlantı kurulabiliyor mu (ad çözümleme + TCP)? İnternet kesintisini bozuk yayından ayırır."""
        u = urlparse(url)
        if not u.hostname:
            return True
        port = u.port or (443 if u.scheme == "https" else 80)
        try:
            _r, w = await asyncio.wait_for(asyncio.open_connection(u.hostname, port), timeout)
            w.close()
            return True
        except (OSError, asyncio.TimeoutError):
            return False

    async def _wait_for_network(self, url, timeout=30):
        """Açılışta WiFi/DNS hazır olana kadar bekle (en fazla timeout sn)."""
        host = urlparse(url).hostname
        if not host:
            return
        loop = asyncio.get_running_loop()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                await loop.getaddrinfo(host, None)
                return
            except OSError:
                log.info("ağ henüz hazır değil (%s), bekleniyor", host)
                await asyncio.sleep(2)
        log.warning("ağ %s sn içinde hazır olmadı, yine de deneniyor", timeout)

    # ---- MPD olaylarını dinle ----
    async def _adopt_playing(self):
        """Arka uç yeniden başladığında MPD radyoyu çalmaya devam ediyor olabilir: "çalıyor" durumunu geri al.
        Yoksa ekran radyoyu durmuş sanır (sağ kenardan medya sayfası açılmaz, LED rengi logodan alınmaz...)."""
        if self.desired or not self.current_id:
            return
        try:
            status = await self._mpd("status")
            song = await self._mpd("currentsong") if status.get("state") == "play" else {}
        except Exception:  # noqa: BLE001
            return
        st = self._station(self.current_id)
        if st and song.get("file") in (st["url"], self._mpd_url(st["url"])):
            self.desired = True
            if not self.started_at:
                self.started_at = time.time()

    async def watch(self):
        """MPD'deki her değişikliği (şarkı, ses, durum) dinleyip abonelere iletir."""
        asyncio.create_task(self._health_loop())
        # Açılışta kaldığı yerden devam: varsayılan kapalı (radyo, web radyo sayfası açılınca çalar)
        if self.resume_on_boot and self.current_id and settings_store.get("radio")["resume_on_boot"]:
            asyncio.create_task(self._resume_on_boot())
        idle = MPDClient()
        retry = 0.3
        while True:
            try:
                await idle.connect(MPD_HOST, MPD_PORT)
                retry = 0.3
                for fn in self.on_connect:
                    try:
                        await fn()
                    except Exception as e:  # noqa: BLE001
                        log.warning("bağlantı sonrası işlem başarısız: %s", e)
                await self._adopt_playing()
                await self._notify()
                async for _changed in idle.idle(["player", "mixer", "playlist", "options"]):
                    # Ses geçişi (sessizden çıkış: ~3 sn, saniyede ~33 adım) her adımda "mixer" olayı üretir. Her birinde
                    # durum okumak (amixer süreci dahil) ve tüm ekranlara "radio" / "music" durumu yollamak ekranı ve
                    # spektrumu kastırıyordu: geçiş sürerken atla, bitince _volume_worker bir kez bildirir.
                    if list(_changed) == ["mixer"]:
                        if not self._applying_volume():
                            await self._notify(listeners=False)
                        continue
                    await self._notify()
                    self._check_watchdog(self.last_state)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # noqa: BLE001 - MPD yeniden başlarsa tekrar bağlan
                log.warning("MPD dinleyici koptu: %s", e)
                try:
                    idle.disconnect()
                except Exception:  # noqa: BLE001
                    pass
                # MPD çöküp yeniden başladıysa (mpd.socket ilk bağlantıda başlatır) hemen bağlan: ses çıkışları ancak
                # bağlanınca düzeltilir (on_connect), o ana kadar çalan ses duyulmaz. Gelmezse bekleme 2 sn'ye kadar uzar.
                await asyncio.sleep(retry)
                retry = min(2.0, retry * 2)


radio = RadioController()
