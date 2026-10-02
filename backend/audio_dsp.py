"""Ses ayarları: 10 bant ekolayzır (alsaequal + caps Eq10) ve DAC Pro'nun (PCM5242) donanım özellikleri.

EQ kapalıyken MPD sesi doğrudan DAC'a gönderir (işlemsiz, bit-perfect); EQ açılınca MPD'nin
"DAC Pro + EQ" çıkışı etkinleştirilir. Bantlar "amixer -D equal" ile anında değişir.
DAC özellikleri (filtre, otomatik susturma, analog kazanç) ALSA kontrolleriyle yazılır.
Tüm seçimler data/settings.json'da ("audio") saklanır ve açılışta yeniden uygulanır.
"""
import asyncio
import logging
import re
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("audio")

CARD = "Pro"
EQ_DEVICE = "equal"
OUT_DIRECT, OUT_EQ = "DAC Pro", "DAC Pro + EQ"      # mpd.conf'taki çıkış adları
EQ_MIN_DB, EQ_MAX_DB = -48.0, 24.0                  # caps Eq10 bant aralığı (alsaequal bunu 0-100'e yayar)
EQ_LIMIT = 12.0                                     # arayüzdeki aralık: ±12 dB
PREAMP_LIMIT = 12.0                                 # elle ön kazanç aralığı: -12 .. 0 dB
PRESET_MAX = 8                                      # kullanıcının kaydedebileceği hazır ayar sayısı
PREAMP_MARGIN_DB = 1.0                              # ön kazanç: en yüksek bant artışı + bu pay kadar kısılır
# EQ açıkken Bluetooth/YouTube gibi "varsayılan çıkış" kullananlar da EQ'dan geçsin: kullanıcı ALSA ayarı
ASOUNDRC = Path.home() / ".asoundrc"
# Varsayılan ses (YouTube / Spotify / YouTube Music penceresi, ekran) her zaman dmix üzerinden: DAC aynı anda tek akış
# kabul eder; tarayıcı bir akış kapanmadan yenisini açınca (reklam -> şarkı) açamaz ve o şarkıyı SESSİZ çalar.
# dmix birden fazla akışı birleştirir. EQ açıkken ekolayzır dmix'ten önce. (Radyo / MP3 = MPD doğrudan DAC'a gider.)
ASOUNDRC_BASE = """# CM5 Media Hub (backend yazar, audio_dsp.py): varsayılan ses yolu — elle değiştirmeyin
pcm.mh_dmix {
    type dmix
    ipc_key 52110
    ipc_perm 0660
    slave {
        pcm "hw:CARD=Pro,DEV=0"
        rate 48000
        format S32_LE
        channels 2
        period_size 1024
        buffer_size 8192
    }
}
pcm.mh_eq {
    type equal
    slave.pcm { type plug slave { pcm "mh_dmix" rate 48000 channels 2 } }
    controls "/home/can/mediaplayer/data/alsaequal.bin"
    library "/usr/lib/ladspa/caps.so"
    module "Eq10"
}
"""
ASOUNDRC_DEFAULT = """pcm.!default {
    type plug
    slave.pcm "%s"
}
"""

# PCM5242'nin DSP filtre programları ("Fixed process flow" özel DSP programı içindir, gösterilmez)
FILTERS = [
    {"id": "FIR interpolation with de-emphasis", "name": "Standart FIR",
     "desc": "Doğal ve dengeli; varsayılan filtre"},
    {"id": "Low latency IIR with de-emphasis", "name": "Düşük Gecikme IIR",
     "desc": "Daha az ön-çınlama, daha 'analog' his"},
    {"id": "High attenuation with de-emphasis", "name": "Yüksek Zayıflatma",
     "desc": "Frekans dışı gürültüyü en çok bastırır"},
    {"id": "Ringing-less low latency FIR", "name": "Çınlamasız FIR",
     "desc": "Çınlamasız, keskin geçişler için"},
]


async def _run(*args, stdin=None):
    proc = await asyncio.create_subprocess_exec(
        *args, stdin=asyncio.subprocess.PIPE if stdin else None,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    out, err = await asyncio.wait_for(proc.communicate(stdin.encode() if stdin else None), 5)
    if proc.returncode != 0:
        raise RuntimeError((err or out).decode().strip() or f"{args[0]} hatası")
    return out.decode()


class AudioDSP:
    def __init__(self, radio):
        self.radio = radio
        self.on_route_change = []       # EQ açılıp kapanınca çağrılır (ör. Bluetooth ses yolunu yeniden kurar)
        radio.on_connect.append(self.ensure_outputs)

    @property
    def cfg(self):
        return settings_store.get("audio")

    # ---------------------------------------------------------------- EQ
    async def eq_controls(self):
        """alsaequal bant kontrolleri ('00. 31 Hz' ...). Eklenti kurulu değilse boş liste."""
        try:
            out = await _run("amixer", "-D", EQ_DEVICE, "scontrols")
        except (RuntimeError, OSError, asyncio.TimeoutError):
            return []
        return re.findall(r"Simple mixer control '([^']+)'", out)

    @staticmethod
    def _db_to_ctl(db):
        db = max(EQ_MIN_DB, min(EQ_MAX_DB, float(db)))
        return round((db - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB) * 100)

    async def _write_bands(self, bands):
        names = await self.eq_controls()
        if len(names) < len(bands):
            raise RuntimeError("Ekolayzır eklentisi kurulu değil")
        # ön kazanç: yükseltilen bant sinyali sınırın üstüne taşıyıp yırtmasın diye tüm bantlar
        # aynı miktarda aşağı kaydırılır (EQ'nun şekli aynı kalır, sadece toplam seviye düşer)
        pre = self.effective_preamp(bands)
        # tek amixer süreciyle tüm bantlar (amixer -s: komutları stdin'den okur)
        script = "".join(f"sset '{n}' {self._db_to_ctl(v + pre)}\n" for n, v in zip(names, bands))
        await _run("amixer", "-D", EQ_DEVICE, "-s", "-q", stdin=script)

    @staticmethod
    def preamp_db(bands):
        peak = max(0.0, max(float(b) for b in bands))
        return -(peak + PREAMP_MARGIN_DB) if peak > 0 else 0.0

    def effective_preamp(self, bands):
        """Ön kazanç: otomatikse en yüksek bant artışı kadar kısılır; değilse kullanıcının seçtiği değer (-12..0 dB)."""
        cfg = self.cfg
        if cfg.get("eq_preamp_auto", True):
            return self.preamp_db(bands)
        return max(-PREAMP_LIMIT, min(0.0, float(cfg.get("eq_preamp_db", 0.0))))

    # ---- varsayılan ses çıkışı: EQ açıkken ekolayzır yolu ----
    def _route_default(self, eq_on):
        """Varsayılan ses: EQ açıkken ekolayzır -> dmix -> DAC, kapalıyken dmix -> DAC (bkz. ASOUNDRC_BASE)."""
        try:
            ASOUNDRC.write_text(ASOUNDRC_BASE + ASOUNDRC_DEFAULT % ("mh_eq" if eq_on else "mh_dmix"))
        except OSError as e:
            log.warning("varsayılan ses yolu ayarlanamadı: %s", e)

    async def _mpd_outputs(self):
        return {o["outputname"]: o for o in await self.radio._mpd("outputs")}

    @staticmethod
    async def _wait_dac_free(timeout=2.0):
        """MPD çıkışı kapattıktan sonra DAC'ı hemen bırakmaz; yeni çıkış 'meşgul' hatası almasın."""
        path = f"/proc/asound/{CARD}/pcm0p/sub0/status"
        deadline = asyncio.get_running_loop().time() + timeout
        while asyncio.get_running_loop().time() < deadline:
            try:
                with open(path) as f:
                    if f.read().strip() == "closed":
                        return
            except OSError:
                return
            await asyncio.sleep(0.05)
        log.warning("DAC %s sn içinde serbest kalmadı", timeout)

    async def _use_eq_output(self, on):
        outs = await self._mpd_outputs()
        if OUT_EQ not in outs:
            raise RuntimeError("MPD'de EQ çıkışı tanımlı değil")
        want, other = (outs[OUT_EQ], outs[OUT_DIRECT]) if on else (outs[OUT_DIRECT], outs[OUT_EQ])
        if want["outputenabled"] == "1" and other["outputenabled"] != "1":
            return
        was_playing = (await self.radio._mpd("status")).get("state") == "play"
        if other["outputenabled"] == "1":
            await self.radio._mpd("disableoutput", other["outputid"])     # aynı DAC: önce diğerini kapat
            await self._wait_dac_free()
        await self.radio._mpd("enableoutput", want["outputid"])
        # çıkış değişirken MPD duraklayabilir: çalıyorsa devam ettir
        if was_playing and (await self.radio._mpd("status")).get("state") != "play":
            await self.radio._mpd("play")

    async def ensure_outputs(self):
        """MPD yeniden başladıysa çıkışlar kayıtlı ayara uymayabilir (ikisi de kapalı kalabiliyor): düzelt."""
        outs = await self._mpd_outputs()
        want = OUT_EQ if self.cfg["eq_enabled"] else OUT_DIRECT
        if want in outs and (outs[want]["outputenabled"] != "1" or any(
                o["outputenabled"] == "1" for n, o in outs.items() if n in (OUT_EQ, OUT_DIRECT) and n != want)):
            log.info("MPD ses çıkışı düzeltiliyor: %s", want)
            await self._use_eq_output(self.cfg["eq_enabled"])
        viz = outs.get("Görselleştirici")
        if viz and viz["outputenabled"] != "1":
            await self.radio._mpd("enableoutput", viz["outputid"])

    async def set_eq(self, enabled=None, preset=None, bands=None, preamp_auto=None, preamp_db=None,
                     save_preset=None, delete_preset=None):
        patch = {}
        if preamp_auto is not None or preamp_db is not None:
            if preamp_auto is not None:
                patch["eq_preamp_auto"] = bool(preamp_auto)
            if preamp_db is not None:
                patch["eq_preamp_db"] = max(-PREAMP_LIMIT, min(0.0, float(preamp_db)))
            settings_store.put("audio", patch)               # _write_bands yeni ön kazancı okusun
            if bands is None:
                await self._write_bands(self.cfg["eq_bands"])
        if save_preset is not None:
            name = str(save_preset).strip()[:24]
            if not name:
                raise ValueError("Ad boş olamaz")
            user = [p for p in self.cfg.get("eq_user_presets", []) if p.get("name") != name]
            if len(user) >= PRESET_MAX:
                raise ValueError(f"En fazla {PRESET_MAX} ayar kaydedilebilir")
            user.append({"name": name, "bands": [float(b) for b in (bands or self.cfg["eq_bands"])]})
            patch["eq_user_presets"] = user
            patch["eq_preset"] = name
        if delete_preset is not None:
            patch["eq_user_presets"] = [p for p in self.cfg.get("eq_user_presets", []) if p.get("name") != delete_preset]
            if self.cfg.get("eq_preset") == delete_preset:
                patch["eq_preset"] = "Özel"
        if bands is not None:
            if len(bands) != 10:
                raise ValueError("10 bant değeri gerekli")
            bands = [max(-EQ_LIMIT, min(EQ_LIMIT, float(b))) for b in bands]
            await self._write_bands(bands)
            patch["eq_bands"] = bands
        if preset is not None:
            patch["eq_preset"] = str(preset)
        if enabled is not None:
            if enabled:
                await self._write_bands(bands or self.cfg["eq_bands"])   # açmadan önce bantlar hazır olsun
            await self._use_eq_output(bool(enabled))
            self._route_default(bool(enabled))
            patch["eq_enabled"] = bool(enabled)
            for fn in self.on_route_change:
                try:
                    await fn()
                except Exception as e:  # noqa: BLE001
                    log.warning("ses yolu yenilenemedi: %s", e)
        settings_store.put("audio", patch)
        return await self.publish()

    # ---------------------------------------------------------------- DAC
    async def dac_state(self):
        async def get(control):
            return await _run("amixer", "-c", CARD, "sget", control)
        try:
            prog = re.search(r"Item0: '([^']+)'", await get("DSP Program"))
            mute = re.search(r"\[(on|off)\]", await get("Auto Mute"))
            gain = re.search(r"Playback (\d+) \[", await get("Analogue"))
        except (RuntimeError, OSError, asyncio.TimeoutError) as e:
            log.warning("DAC okunamadı: %s", e)
            return None
        return {"filter": prog.group(1) if prog else None, "keepalive": bool(self.cfg.get("dac_keepalive", False)),
                "auto_mute": bool(mute and mute.group(1) == "on"),
                "gain": 0 if gain and gain.group(1) == "1" else -6}

    async def set_dac(self, filter=None, auto_mute=None, gain=None, keepalive=None):
        patch = {}
        if keepalive is not None:
            patch["dac_keepalive"] = bool(keepalive)
        if filter is not None:
            if filter not in {f["id"] for f in FILTERS}:
                raise ValueError("Bilinmeyen filtre")
            await _run("amixer", "-c", CARD, "-q", "sset", "DSP Program", filter)
            patch["dac_filter"] = filter
        if auto_mute is not None:
            await _run("amixer", "-c", CARD, "-q", "sset", "Auto Mute", "on" if auto_mute else "off")
            patch["auto_mute"] = bool(auto_mute)
        if gain is not None:
            if int(gain) not in (0, -6):
                raise ValueError("Kazanç 0 ya da -6 dB olmalı")
            await _run("amixer", "-c", CARD, "-q", "sset", "Analogue", "1" if int(gain) == 0 else "0")
            patch["analog_gain"] = int(gain)
        settings_store.put("audio", patch)
        return await self.publish()

    # ---------------------------------------------------------------- durum
    async def state(self):
        cfg = self.cfg
        return {
            "eq": {"available": len(await self.eq_controls()) >= 10, "enabled": cfg["eq_enabled"],
                   "preset": cfg["eq_preset"], "bands": cfg["eq_bands"], "limit": EQ_LIMIT,
                   "preamp_db": self.effective_preamp(cfg["eq_bands"]),
                   "preamp_auto": bool(cfg.get("eq_preamp_auto", True)), "preamp_manual": float(cfg.get("eq_preamp_db", 0.0)),
                   "preamp_limit": PREAMP_LIMIT, "user_presets": cfg.get("eq_user_presets", [])},
            "dac": {**(await self.dac_state() or {}), "filters": FILTERS},
        }

    async def publish(self):
        state = await self.state()
        hub.publish("audio", state)
        return state

    async def restore(self):
        """Açılışta kayıtlı ayarları uygula (DAC ve EQ)."""
        cfg = self.cfg
        try:
            await self.set_dac(filter=cfg["dac_filter"], auto_mute=cfg["auto_mute"], gain=cfg["analog_gain"])
        except Exception as e:  # noqa: BLE001
            log.warning("DAC ayarları uygulanamadı: %s", e)
        try:
            # saat sinyali kesilince DAC 1 sn sonra uyuyordu (uyanırken "pat"): 8 sn bekle (dac_keeper.py ile birlikte)
            await _run("amixer", "-c", CARD, "-q", "sset", "Clock Missing Period", "8s")
        except Exception as e:  # noqa: BLE001
            log.warning("DAC uyku süresi ayarlanamadı: %s", e)
        self._route_default(cfg["eq_enabled"])
        if await self.eq_controls():
            try:
                await self._write_bands(cfg["eq_bands"])
                await self._use_eq_output(cfg["eq_enabled"])
            except Exception as e:  # noqa: BLE001
                log.warning("EQ uygulanamadı: %s", e)
