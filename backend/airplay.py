"""AirPlay alıcısı: iPhone / iPad / Mac'ten bu cihaza ses gönderme (shairport-sync).

shairport-sync sistem servisi olarak değil, arka ucun alt süreci olarak çalışır (kurulum: config/airplay/install.sh
paketi kurar ve sistem servisini kapatır). Böylece adı ve aç / kapat ayarı (settings "airplay") root gerektirmeden değişir.

Ses yolu: Bluetooth'un kullandığı ALSA aygıtı (bt._pcm(): DAC + spektrum kanalı, EQ açıksa EQ'lu); çıkış Bluetooth
hoparlöre ayarlıysa hoparlörün aygıtı. Yani ekolayzır, spektrum ve LED halka AirPlay sesinde de çalışır.

DAC paylaşımı: shairport çalmaya başlamadan hemen önce /api/airplay/begin çağrılır (sessioncontrol): radyo / müzik /
telefon susar, DAC bekleticisi çekilir. Başka biri (radyo, müzik) başlamak isterse release_dac() shairport'u yeniden
başlatır: AirPlay bağlantısı düşer, DAC boşalır. Şarkı bilgisi ve kapak: shairport'un metadata borusundan.
"""
import asyncio
import base64
import logging
import os
import re
import shutil
import signal
import time
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("airplay")

DATA = Path(__file__).resolve().parent.parent / "data"
CONF = DATA / "shairport-sync.conf"
META = DATA / "airplay-meta"
PORT = 8000
ITEM = re.compile(rb"<item><type>([0-9a-f]{8})</type><code>([0-9a-f]{8})</code><length>(\d+)</length>(?:\s*<data encoding=\"base64\">\s*(.*?)</data>)?\s*</item>", re.S)


def _code(hexs):
    return bytes.fromhex(hexs.decode()).decode("ascii", "replace")


class AirPlay:
    def __init__(self, radio, audio, bluetooth, dac_keeper):
        self.radio, self.audio, self.bt, self.keeper = radio, audio, bluetooth, dac_keeper
        self.proc = None
        self.playing = False
        self.meta = {"title": "", "artist": "", "album": "", "client": ""}
        self.art = None                  # (mime, bytes)
        self.art_v = 0
        self._want = False
        self._pcm = None
        self._restarting = False
        self._lock = asyncio.Lock()         # apply / yeniden başlatma üst üste binmesin (aynı kapı: biri düşüyordu)
        dac_keeper.airplay = self

    @staticmethod
    def installed():
        return bool(shutil.which("shairport-sync"))

    # ---------------------------------------------------------------- yapılandırma + süreç
    def _device(self):
        """Sesin gideceği ALSA aygıtı: çıkış Bluetooth hoparlörse onun aygıtı, değilse Bluetooth'un DAC yolu."""
        eq = settings_store.get("audio").get("eq_enabled")
        if self.audio.output == "bt":
            return "mh_bt_eq" if eq else "mh_bt_out"
        return self.bt._pcm()

    def _write_conf(self, name, device):
        url = "http://127.0.0.1:%d/api/airplay" % PORT
        CONF.write_text('''// Otomatik üretilir (backend/airplay.py) — elle düzenleme
general = {
  name = "%s";
  output_backend = "alsa";
  mdns_backend = "avahi";
  interpolation = "basic";
  ignore_volume_control = "no";
};
sessioncontrol = {
  run_this_before_play_begins = "/usr/bin/curl -s -m 8 -X POST %s/begin";
  run_this_after_play_ends = "/usr/bin/curl -s -m 4 -X POST %s/end";
  wait_for_completion = "yes";
  allow_session_interruption = "yes";
  session_timeout = 20;
};
alsa = {
  output_device = "%s";
  disable_standby_mode = "never";
};
metadata = {
  enabled = "yes";
  include_cover_art = "yes";
  pipe_name = "%s";
  pipe_timeout = 5000;
};
''' % (name.replace('"', "'"), url, url, device, META), encoding="utf-8")

    async def run(self):
        await self.apply()
        asyncio.create_task(self._meta_loop())
        while True:                       # süreç düşerse (ör. ayar değişti) yeniden başlat
            await asyncio.sleep(3)
            if self._want and not self._restarting and (not self.proc or self.proc.returncode is not None):
                async with self._lock:                     # apply ile aynı anda ikinci süreç açılmasın (kapı 5000 çakışıyordu)
                    if self._want and (not self.proc or self.proc.returncode is not None):
                        await self._start()
                        self.publish()
            elif self._want and not self.playing and self._pcm and self._pcm != self._device() and not self._restarting:
                await self._restart()     # EQ / çıkış değişti: boştayken yeni aygıtla yeniden başlat

    async def apply(self):
        async with self._lock:
            cfg = settings_store.get("airplay")
            self._want = bool(cfg["enabled"]) and self.installed()
            await self._stop()
            if self._want:
                await self._start()
            self.publish()

    async def _start(self):
        name = (settings_store.get("airplay")["name"] or "").strip() or "STM.audio"
        self._pcm = self._device()
        try:
            self._write_conf(name, self._pcm)
            self.proc = await asyncio.create_subprocess_exec(
                "shairport-sync", "-c", str(CONF), stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE,
                start_new_session=True)
            asyncio.create_task(self._log_stderr(self.proc))
            log.info("AirPlay alıcısı açık: %s (aygıt %s)", name, self._pcm)
        except OSError as e:
            log.warning("AirPlay başlatılamadı: %s", e)
            self.proc = None

    async def _log_stderr(self, proc):
        try:
            while True:
                line = await proc.stderr.readline()
                if not line:
                    break
                log.info("shairport: %s", line.decode(errors="replace").strip()[:200])
        except Exception:  # noqa: BLE001
            pass

    async def _stop(self):
        p, self.proc = self.proc, None
        if p and p.returncode is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
                await asyncio.wait_for(p.wait(), 3)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        if self.playing:
            self.playing = False
            self.publish()

    async def _restart(self):
        async with self._lock:
            self._restarting = True
            try:
                await self._stop()
                if self._want:
                    await self._start()
            finally:
                self._restarting = False

    # ---------------------------------------------------------------- DAC paylaşımı
    async def begin(self):
        """shairport çalmaya başlamak üzere (sessioncontrol): diğer sesleri sustur, DAC'ı boşalt."""
        log.info("AirPlay çalmaya başlıyor: radyo / müzik / telefon susuyor")
        self.playing = True
        try:
            await self.bt.release_dac(pause_phone=True)
        except Exception as e:  # noqa: BLE001
            log.info("Bluetooth bırakılamadı: %s", e)
        try:
            await self.radio.stop_any()
        except Exception as e:  # noqa: BLE001
            log.info("radyo durdurulamadı: %s", e)
        sp = getattr(self, "spconnect", None)
        if sp:                               # Spotify Connect çalıyorsa bırak: DAC'ı iki kaynak birden açamaz
            try:
                await sp.release_dac()
            except Exception as e:  # noqa: BLE001
                log.info("Spotify Connect bırakılamadı: %s", e)
        try:
            await self.keeper.release(hold=6.0)
        except Exception:  # noqa: BLE001
            pass
        self.publish()

    async def end(self):
        if self.playing:
            self.playing = False
            self.publish()

    async def release_dac(self):
        """Radyo / müzik başlıyor: AirPlay çalıyorsa bağlantıyı düşür (shairport yeniden başlar, DAC boşalır)."""
        if self.playing and self.proc:
            log.info("başka bir kaynak başlıyor: AirPlay bağlantısı kesiliyor")
            await self._restart()

    # ---------------------------------------------------------------- şarkı bilgisi
    async def _meta_loop(self):
        """Metadata borusu: <item><type>..</type><code>..</code>..<data>base64</data></item> parçaları."""
        buf = b""
        while True:
            if not self._want or not META.exists():
                await asyncio.sleep(2)
                continue
            try:
                fd = os.open(META, os.O_RDONLY | os.O_NONBLOCK)
            except OSError:
                await asyncio.sleep(2)
                continue
            try:
                while self._want:
                    try:
                        chunk = os.read(fd, 65536)
                    except BlockingIOError:
                        chunk = None
                    if chunk:
                        buf += chunk
                        buf = self._parse(buf)
                    else:
                        await asyncio.sleep(0.2)
                    if chunk == b"":
                        await asyncio.sleep(0.5)          # yazan yok (shairport yeniden başlıyor)
            except OSError:
                pass
            finally:
                os.close(fd)

    def _parse(self, buf):
        changed = False
        last = 0
        for m in ITEM.finditer(buf):
            last = m.end()
            typ, code, data = _code(m.group(1)), _code(m.group(2)), m.group(4)
            raw = base64.b64decode(data) if data else b""
            if typ == "core" and code in ("minm", "asar", "asal"):
                key = {"minm": "title", "asar": "artist", "asal": "album"}[code]
                val = raw.decode("utf-8", "replace").strip()
                if self.meta[key] != val:
                    self.meta[key] = val
                    changed = True
            elif typ == "ssnc":
                if code == "PICT" and raw:
                    mime = "image/png" if raw[:8] == b"\x89PNG\r\n\x1a\n" else "image/jpeg"
                    self.art, self.art_v, changed = (mime, raw), self.art_v + 1, True
                elif code == "snam":
                    self.meta["client"] = raw.decode("utf-8", "replace").strip()
                    changed = True
                elif code in ("pbeg", "prsm") and not self.playing:
                    self.playing, changed = True, True
                elif code == "pend":
                    self.playing, changed = False, True
                    self.meta.update({"title": "", "artist": "", "album": ""})
                    self.art = None
        if changed:
            self.publish()
        rest = buf[last:]
        return rest[-200000:] if len(rest) > 200000 else rest     # yarım kalan parça bir sonraki okumayla tamamlanır

    # ---------------------------------------------------------------- durum
    def snapshot(self):
        cfg = settings_store.get("airplay")
        return {"installed": self.installed(), "enabled": bool(cfg["enabled"]), "name": (cfg["name"] or "STM.audio"),
                "running": bool(self.proc and self.proc.returncode is None), "playing": self.playing,
                "title": self.meta["title"], "artist": self.meta["artist"], "album": self.meta["album"],
                "client": self.meta["client"], "art": ("/api/airplay/cover?v=%d" % self.art_v) if self.art else None}

    def publish(self):
        hub.publish("airplay", self.snapshot())
