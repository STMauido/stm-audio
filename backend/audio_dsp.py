"""Ses ayarları: 10 bant ekolayzır (alsaequal + caps Eq10) ve DAC Pro'nun (PCM5242) donanım özellikleri.

EQ kapalıyken MPD sesi doğrudan DAC'a gönderir (işlemsiz, bit-perfect); EQ açılınca MPD'nin
"DAC Pro + EQ" çıkışı etkinleştirilir. Bantlar "amixer -D equal" ile anında değişir.
DAC özellikleri (filtre, otomatik susturma, analog kazanç) ALSA kontrolleriyle yazılır.
Tüm seçimler data/settings.json'da ("audio") saklanır ve açılışta yeniden uygulanır.
"""
import asyncio
import cmath
import logging
import math
import re
from pathlib import Path

import hub
import settings_store

log = logging.getLogger("audio")

CARD = "Pro"
EQ_DEVICE = "equal"
OUT_DIRECT, OUT_EQ = "DAC Pro", "DAC Pro + EQ"      # mpd.conf'taki çıkış adları
OUT_BT, OUT_BT_EQ = "Bluetooth", "Bluetooth + EQ"   # Bluetooth hoparlöre çıkış (config/audio/install-bt-out.sh kurar)
ALL_OUTS = (OUT_DIRECT, OUT_EQ, OUT_BT, OUT_BT_EQ)
EQ_MIN_DB, EQ_MAX_DB = -48.0, 24.0                  # caps Eq10 bant aralığı (alsaequal bunu 0-100'e yayar)
EQ_LIMIT = 12.0                                     # arayüzdeki aralık: ±12 dB
PREAMP_LIMIT = 12.0                                 # elle ön kazanç aralığı: -12 .. 0 dB
PRESET_MAX = 8                                      # kullanıcının kaydedebileceği hazır ayar sayısı
PREAMP_MARGIN_DB = 1.0                              # ön kazanç: en yüksek bant artışı + bu pay kadar kısılır
# EQ açıkken Bluetooth/YouTube gibi "varsayılan çıkış" kullananlar da EQ'dan geçsin: kullanıcı ALSA ayarı
ASOUNDRC = Path.home() / ".asoundrc"
ROOT = Path(__file__).resolve().parent.parent
# EQ motoru: "mh" = kendi eklentimiz (ön kazanç + 10 bant grafik + 10 bant parametrik), "caps" = eski Eq10 (yalnız grafik)
MH_LIB = ROOT / "native" / "mh_eq" / "mh_eq.so"
SYS_CONF = Path("/etc/asound.conf")
ENGINES = {
    "mh": {"controls": str(ROOT / "data" / "mheq.bin"), "library": str(MH_LIB), "module": "MhEq"},
    "caps": {"controls": str(ROOT / "data" / "alsaequal.bin"), "library": "/usr/lib/ladspa/caps.so", "module": "Eq10"},
}
MH_NG, MH_NP = 10, 10                               # mh_eq.c ile aynı olmalı
MH_GAIN = 12.5                                      # bant kazancı denetim aralığı: ±12.5 dB (0.25 dB adım)
MH_PRE_MIN = -25.0
GRAPHIC_F = [31.25 * 2 ** i for i in range(10)]
GRAPHIC_Q = 1.41
PEQ_DEFAULT_F = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
PEQ_TYPES = {"off": 0, "peak": 1, "lowshelf": 2, "highshelf": 3}
FS = 48000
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
    controls "%(controls)s"
    library "%(library)s"
    module "%(module)s"
}
"""
# Bluetooth çıkışı seçiliyken varsayılan ses (YouTube / YouTube Music / Spotify penceresi) de Bluetooth'a gider. Radyo
# Bluetooth'ta MPD'nin yazılım ses ayarıyla kısılır; uygulama sesi ise tam güçte giderdi (amfiden bir anda yüksek ses).
# Bu yüzden araya bir yazılım ses kontrolü (softvol) konur ve radyonun ses seviyesine bağlanır (BT_VOL_CTL, set_bt_volume).
ASOUNDRC_BT_VOL = """pcm.mh_bt_vol {
    type softvol
    slave.pcm "%s"
    control { name "MH BT Ses" card Pro }
    min_dB -60.0
    max_dB 0.0
}
"""
BT_VOL_CTL = "MH BT Ses"
# TV (HDMI) hoparlörü: Görüntü ve TV > "Video sesi: TV hoparlörü" seçiliyken ve TV açıkken uygulama / video sesi HDMI'ye gider
# (radyo ve müzik amfide kalır). Ses düğmesi Bluetooth'taki gibi yazılım ses denetimiyle izler.
HDMI_VOL_CTL = "MH HDMI Ses"
ASOUNDRC_HDMI = """pcm.mh_hdmi_out {
    type plug
    slave.pcm "hdmi:CARD=%s,DEV=0"
}
pcm.mh_hdmi_vol {
    type softvol
    slave.pcm "mh_hdmi_out"
    control { name "MH HDMI Ses" card Pro }
    min_dB -60.0
    max_dB 0.0
}
"""
# EQ açıkken uygulama sesi: ekolayzır -> (plug) -> ses denetimi -> Bluetooth. Ekolayzır eklentisinin ÖNÜNE eklenti konamıyor
# ama ARKASINA plug üzerinden ses denetimi bağlanabiliyor; Bluetooth'ta plug'a biçim / hız açıkça verilmeli (vermeyince
# ALSA arabellek ayarını çözemiyor: "snd_interval_empty"). Yol kurulunca sessizlikle sınanır; açılmazsa
# EQ'suz yola dönülür (_after_route) — ses hiçbir zaman denetimsiz gitmez.
BT_EQ_RETRY_S = 8               # Bluetooth'ta EQ'lu uygulama yolu açılamazsa bu kadar sonra yeniden dene
BT_EQ_RETRIES = 4
ASOUNDRC_BT_APPEQ = """pcm.mh_bt_volp {
    type plug
    slave { pcm "mh_bt_vol" format S16_LE rate 48000 channels 2 }
}
pcm.mh_bt_appeq {
    type equal
    slave.pcm "mh_bt_volp"
    controls "%(controls)s"
    library "%(library)s"
    module "%(module)s"
}
"""
# Uygulama sesi (YouTube, Spotify, SoundCloud, video...): 48 kHz / 16 bit'e çevrilip bir kopyası spektruma gider
# (data/viz-app.fifo -> levels.py "app"), sonra asıl yoldan (EQ / DAC / Bluetooth) çalar. Kanalı levels.py sürekli okur.
VIZ_APP_FIFO = ROOT / "data" / "viz-app.fifo"
ASOUNDRC_DEFAULT = """pcm.mh_app_rest {
    type plug
    slave.pcm "%s"
}
pcm.mh_app_tap {
    type file
    slave.pcm "mh_app_rest"
    file "VIZ_APP_FIFO"
    format "raw"
}
pcm.!default {
    type plug
    slave { pcm "mh_app_tap" format S16_LE rate 48000 channels 2 }
}
""".replace("VIZ_APP_FIFO", str(VIZ_APP_FIFO))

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


def _biquad(kind, f, gain, q):
    """mh_eq.c ile aynı süzgeç katsayıları (RBJ): eğri ve otomatik ön kazanç hesabı için."""
    A = 10 ** (gain / 40); w = 2 * math.pi * min(f, FS * 0.45) / FS
    cs, sn = math.cos(w), math.sin(w); al = sn / (2 * max(q, 0.05))
    if kind == 1:
        return (1 + al * A, -2 * cs, 1 - al * A), (1 + al / A, -2 * cs, 1 - al / A)
    sq = 2 * math.sqrt(A) * al
    if kind == 2:
        return ((A * ((A + 1) - (A - 1) * cs + sq), 2 * A * ((A - 1) - (A + 1) * cs), A * ((A + 1) - (A - 1) * cs - sq)),
                ((A + 1) + (A - 1) * cs + sq, -2 * ((A - 1) + (A + 1) * cs), (A + 1) + (A - 1) * cs - sq))
    return ((A * ((A + 1) + (A - 1) * cs + sq), -2 * A * ((A - 1) + (A + 1) * cs), A * ((A + 1) + (A - 1) * cs - sq)),
            ((A + 1) - (A - 1) * cs + sq, 2 * ((A - 1) - (A + 1) * cs), (A + 1) - (A - 1) * cs - sq))


def peak_response_db(sections):
    """Süzgeç zincirinin 20 Hz - 20 kHz arasındaki en yüksek kazancı (dB). sections: [(tür, f, kazanç, Q)]"""
    secs = [_biquad(*x) for x in sections if x[0] and abs(x[2]) >= 0.01]
    if not secs:
        return 0.0
    best = -99.0
    for i in range(241):                                     # 1/24 oktav adım
        z = cmath.exp(-1j * 2 * math.pi * 20 * 2 ** (i / 24) / FS)
        h = 1.0
        for b, a in secs:
            h *= (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
        best = max(best, 20 * math.log10(max(abs(h), 1e-9)))
    return best


def peq_default():
    return [{"type": "peak", "f": f, "gain": 0.0, "q": 1.0} for f in PEQ_DEFAULT_F]


class AudioDSP:
    def __init__(self, radio):
        self.radio = radio
        self._sys_sig, self._sys_mh = None, False
        self.bt = None                  # Bluetooth yöneticisi (main.py bağlar): hoparlöre çıkış için
        self.on_route_change = []       # EQ açılıp kapanınca çağrılır (ör. Bluetooth ses yolunu yeniden kurar)
        self.on_output_change = []      # geçerli çıkış DAC <-> Bluetooth değişince (AirPlay / Spotify Connect aygıtı)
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

    @property
    def engine(self):
        """MPD ~/.asoundrc okumaz, ekolayzır aygıtını /etc/asound.conf'tan açar: motoru o dosya belirler
        (config/audio/install-eq.sh kurar). Orada yeni eklenti yoksa her yerde eski Eq10 kullanılır."""
        try:
            st = SYS_CONF.stat()
            if self._sys_sig != (st.st_mtime, st.st_size):
                self._sys_sig = (st.st_mtime, st.st_size)
                self._sys_mh = "mh_eq.so" in SYS_CONF.read_text(errors="replace")
        except OSError:
            self._sys_mh = False
        return "mh" if self._sys_mh and MH_LIB.is_file() and self.cfg.get("eq_engine", "mh") == "mh" else "caps"

    def peq_bands(self):
        bands = self.cfg.get("peq_bands") or []
        return bands if len(bands) == MH_NP else peq_default()

    def sections(self):
        """Etkin süzgeçler: [(tür, f, kazanç, Q)] — grafik (açıksa) + parametrik (açıksa)."""
        cfg = self.cfg
        out = []
        if cfg["eq_enabled"]:
            out += [(1, f, float(g), GRAPHIC_Q) for f, g in zip(GRAPHIC_F, cfg["eq_bands"])]
        if cfg.get("peq_enabled") and self.engine == "mh":
            out += [(PEQ_TYPES.get(b["type"], 0), float(b["f"]), float(b["gain"]), float(b["q"])) for b in self.peq_bands()]
        return out

    @staticmethod
    def _db_to_ctl(db):
        db = max(EQ_MIN_DB, min(EQ_MAX_DB, float(db)))
        return round((db - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB) * 100)

    async def _apply(self):
        """Kayıtlı ayarları (ön kazanç, grafik, parametrik) ekolayzır denetimlerine yazar; çalarken anında etkili."""
        names = await self.eq_controls()
        cfg = self.cfg
        bands = cfg["eq_bands"]
        if self.engine == "caps":
            if len(names) < len(bands):
                raise RuntimeError("Ekolayzır eklentisi kurulu değil")
            # Eq10'da ayrı ön kazanç yok: tüm bantlar aynı miktarda aşağı kaydırılır (şekil aynı kalır)
            pre = self.effective_preamp()
            vals = [self._db_to_ctl(v + pre) for v in bands]
        else:
            if len(names) < 1 + MH_NG + MH_NP * 5:
                raise RuntimeError("Ekolayzır eklentisi yüklenemedi")
            def pct(v, lo, hi):
                return max(0, min(100, round((v - lo) / (hi - lo) * 100)))
            vals = [pct(self.effective_preamp(), MH_PRE_MIN, 0)]
            vals += [pct(float(g) if cfg["eq_enabled"] else 0.0, -MH_GAIN, MH_GAIN) for g in bands]
            for b in self.peq_bands():
                on = cfg.get("peq_enabled") and b["type"] in PEQ_TYPES
                x = 10 * math.log2(max(20.0, min(20000.0, float(b["f"]))) / 20)
                coarse = max(0, min(100, round(x)))
                vals += [pct(PEQ_TYPES[b["type"]] if on else 0, 0, 3), coarse, pct(x - coarse, -0.5, 0.5),
                         pct(float(b["gain"]), -MH_GAIN, MH_GAIN),
                         pct(100 * math.log(max(0.1, min(20.0, float(b["q"]))) / 0.1) / math.log(200), 0, 100)]
        # tek amixer süreciyle tüm denetimler (amixer -s: komutları stdin'den okur)
        script = "".join(f"sset '{n}' {v}\n" for n, v in zip(names, vals))
        await _run("amixer", "-D", EQ_DEVICE, "-s", "-q", stdin=script)

    @staticmethod
    def preamp_db(bands):
        peak = max(0.0, max(float(b) for b in bands))
        return -(peak + PREAMP_MARGIN_DB) if peak > 0 else 0.0

    def effective_preamp(self):
        """Ön kazanç: otomatikse eğrinin en yüksek noktası kadar kısılır (ses yırtılmasın); değilse kullanıcının değeri."""
        cfg = self.cfg
        if not cfg.get("eq_preamp_auto", True):
            return max(-PREAMP_LIMIT, min(0.0, float(cfg.get("eq_preamp_db", 0.0))))
        if self.engine == "caps":
            return self.preamp_db(cfg["eq_bands"])
        peak = peak_response_db(self.sections())
        return max(MH_PRE_MIN, -(math.ceil(peak * 4) / 4 + PREAMP_MARGIN_DB)) if peak > 0.05 else 0.0

    @property
    def active(self):
        """Ses ekolayzır yolundan geçmeli mi (grafik ya da parametrik açık)."""
        return bool(self.cfg["eq_enabled"] or (self.cfg.get("peq_enabled") and self.engine == "mh"))

    # ---- varsayılan ses çıkışı (uygulamalar): EQ açıkken ekolayzır yolu; Bluetooth seçiliyse Bluetooth ----
    def _bt_route(self):
        return self.output == "bt"

    def _hdmi_route(self):
        """TV hoparlörü seçili ve TV açıksa HDMI ses kartı (vc4hdmi0 / vc4hdmi1), değilse None. display.py bağlar."""
        d = getattr(self, "display", None)
        return d.audio_card() if d else None

    def _route_default(self, eq_on):
        """Varsayılan ses: DAC'ta EQ açıkken ekolayzır -> dmix -> DAC, kapalıyken dmix -> DAC (bkz. ASOUNDRC_BASE).
        Bluetooth çıkışı seçiliyken: ses denetimi (radyo sesine bağlı) -> Bluetooth hoparlör (EQ'suz, aşağıya bakın)."""
        try:
            eng = ENGINES[self.engine]
            hdmi = self._hdmi_route()
            bt = self._bt_route() and not hdmi
            if not bt:                                  # Bluetooth'tan çıkıldı: sonraki bağlanışta EQ'lu yol yeniden denensin
                self._bt_app_eq_ok, self._bt_eq_tries = True, 0
            if hdmi:
                text = ASOUNDRC_BASE % eng + ASOUNDRC_HDMI % hdmi + ASOUNDRC_DEFAULT % "mh_hdmi_vol"
            elif bt:
                # EQ açıksa uygulama sesi de ekolayzırdan geçer (ASOUNDRC_BT_APPEQ); yol sınanamazsa EQ'suz (_bt_app_eq_ok)
                use_eq = eq_on and self.engine == "mh" and getattr(self, "_bt_app_eq_ok", True)
                text = (ASOUNDRC_BASE % eng + ASOUNDRC_BT_VOL % "mh_bt_out" + (ASOUNDRC_BT_APPEQ % eng if use_eq else "")
                        + ASOUNDRC_DEFAULT % ("mh_bt_appeq" if use_eq else "mh_bt_vol"))
            else:
                text = ASOUNDRC_BASE % eng + ASOUNDRC_DEFAULT % ("mh_eq" if eq_on else "mh_dmix")
            if not ASOUNDRC.exists() or ASOUNDRC.read_text() != text:
                from levels import ensure_fifo          # spektrum kanalı yoksa ses eklentisi düz dosya açıp büyütür
                ensure_fifo(VIZ_APP_FIFO)
                ASOUNDRC.write_text(text)
                log.info("uygulama sesi: %s", "TV (HDMI)" if hdmi else "Bluetooth" if bt else "DAC")
                try:
                    asyncio.get_running_loop().create_task(self._after_route(bt))
                except RuntimeError:
                    pass
        except OSError as e:
            log.warning("varsayılan ses yolu ayarlanamadı: %s", e)

    async def _retry_bt_eq(self):
        """Bluetooth'ta EQ'lu uygulama yolu açılamamıştı: biraz sonra yeniden dene (hâlâ Bluetooth ve EQ açıksa)."""
        await asyncio.sleep(BT_EQ_RETRY_S)
        if self._bt_route() and not self._hdmi_route() and self.active and not getattr(self, "_bt_app_eq_ok", True):
            self._bt_app_eq_ok = True
            self._route_default(self.active)

    async def _after_route(self, bt):
        """Yol değişti: Bluetooth'ta önce ses kontrolü radyo seviyesine çekilir, sonra açık uygulama pencerelerinin ses
        süreci yeniden başlatılır (çalan YouTube yeni yola sayfa yenilenmeden geçer)."""
        if bt or self._hdmi_route():
            await self.set_bt_volume(prime=True)
            # yolun tamamını sına (kısa sessizlik): EQ'lu yol açılmazsa EQ'suz yola dön
            if "mh_bt_appeq" in ASOUNDRC.read_text():
                try:
                    await _run("aplay", "-q", "-D", "default", "-t", "raw", "-f", "S16_LE", "-r", "48000", "-c", "2", "-d", "1", "/dev/zero")
                    log.info("uygulama sesi: Bluetooth (ekolayzırlı)")
                    self._bt_eq_tries = 0
                except (RuntimeError, OSError, asyncio.TimeoutError) as e:
                    # çoğunlukla hoparlör yeni bağlanıyor (BlueALSA aygıtı henüz yok): EQ'suz yola geç, birkaç kez sonra yeniden dene
                    # (önceden tek başarısızlık EQ'yu backend yeniden başlayana kadar kapatıyordu)
                    tries = getattr(self, "_bt_eq_tries", 0) + 1
                    self._bt_eq_tries = tries
                    log.warning("uygulama sesi ekolayzırlı yoldan açılamadı (%s): ekolayzırsız%s", str(e)[:120],
                                f", {BT_EQ_RETRY_S} sn sonra yeniden denenecek ({tries}/{BT_EQ_RETRIES})" if tries <= BT_EQ_RETRIES else "")
                    self._bt_app_eq_ok = False
                    self._route_default(self.active)           # EQ'suz yolu yazar ve kendini yeniden çağırır
                    if tries <= BT_EQ_RETRIES:
                        asyncio.get_running_loop().create_task(self._retry_bt_eq())
                    return
        await asyncio.sleep(0.2)
        try:
            await _run("pkill", "-f", "utility-sub-type=audio.mojom.AudioService")
        except (RuntimeError, OSError, asyncio.TimeoutError):
            pass                                            # açık uygulama yok

    @staticmethod
    def _bt_db(p):
        """MPD yazılım ses eğrisi (SoftwareMixerPlugin): kazanç = (e^(p/25) - 1) / (e^4 - 1). Radyo ile aynı seviye."""
        if p is None or p <= 0:
            return None
        g = (math.exp(p / 25.0) - 1) / (math.exp(4) - 1)
        return max(-60.0, 20 * math.log10(g))

    def on_volume(self):
        """radio.volume_listeners: ses seviyesi değişti (Bluetooth'ta / TV'de uygulama sesi de izlesin)."""
        if not self._bt_route() and not self._hdmi_route():
            return
        self._bt_vol_want = True
        if not getattr(self, "_bt_vol_task", None) or self._bt_vol_task.done():
            self._bt_vol_task = asyncio.get_running_loop().create_task(self._bt_vol_worker())

    async def _bt_vol_worker(self):
        while getattr(self, "_bt_vol_want", False):
            self._bt_vol_want = False
            await self.set_bt_volume()
            await asyncio.sleep(0.05)                      # hızlı çevirmede amixer yağmuru olmasın: son değer uygulanır

    async def set_bt_volume(self, prime=False):
        r = self.radio
        p = 0 if r.muted else r.volume_target
        db = self._bt_db(p)
        arg = "0%" if db is None else f"{db:.1f}dB"
        hdmi = bool(self._hdmi_route())
        ctl, pcm = (HDMI_VOL_CTL, "mh_hdmi_vol") if hdmi else (BT_VOL_CTL, "mh_bt_vol")
        try:
            await _run("amixer", "-c", CARD, "-q", "sset", ctl, "--", arg)
            return
        except (RuntimeError, OSError, asyncio.TimeoutError):
            if not prime:
                return
        # denetim ilk açılışta oluşur: kısa bir sessizlik çalarak oluştur, sonra seviyeyi yaz (uygulama tam sesle başlamasın)
        try:
            await _run("aplay", "-q", "-D", pcm, "-t", "raw", "-f", "S16_LE", "-r", "48000", "-c", "2", "-d", "1", "/dev/zero")
        except (RuntimeError, OSError, asyncio.TimeoutError) as e:
            log.warning("Bluetooth ses denetimi oluşturulamadı: %s", e)
        try:
            await _run("amixer", "-c", CARD, "-q", "sset", ctl, "--", arg)
        except (RuntimeError, OSError, asyncio.TimeoutError) as e:
            log.warning("%s uygulama sesi ayarlanamadı: %s", "TV" if hdmi else "Bluetooth", e)

    async def _mpd_outputs_safe(self):
        try:
            return await self._mpd_outputs()
        except Exception:  # noqa: BLE001
            return {}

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

    async def _use_eq_output(self, on=None):
        """MPD'de yalnız istenen çıkış açık kalsın (DAC / DAC + EQ / Bluetooth / Bluetooth + EQ)."""
        outs = await self._mpd_outputs()
        want = self._want_output()
        if want not in outs:
            raise RuntimeError("MPD'de \"%s\" çıkışı tanımlı değil" % want)
        others = [o for n, o in outs.items() if n in ALL_OUTS and n != want and o["outputenabled"] == "1"]
        if outs[want]["outputenabled"] == "1" and not others:
            return
        was_playing = (await self.radio._mpd("status")).get("state") == "play"
        for o in others:
            await self.radio._mpd("disableoutput", o["outputid"])
        if others and want in (OUT_DIRECT, OUT_EQ):
            await self._wait_dac_free()                                    # aynı DAC: önce diğeri bıraksın
        await self.radio._mpd("enableoutput", outs[want]["outputid"])
        # çıkış değişirken MPD duraklayabilir: çalıyorsa devam ettir
        if was_playing and (await self.radio._mpd("status")).get("state") != "play":
            await self.radio._mpd("play")

    # ---- çıkış seçimi: DAC ya da Bluetooth hoparlör ----
    @property
    def output(self):
        """Geçerli çıkış: Bluetooth seçili VE hoparlör bağlıysa "bt", değilse "dac". Seçim (settings audio.output) hiç
        kendiliğinden silinmez: açılışta hoparlör birkaç saniye sonra bağlanır ya da kopar; bağlanınca ses Bluetooth'a döner.
        (Önceden hoparlör o an yoksa seçim "dac"a yazılıyordu: her açılışta / yeniden başlatmada Bluetooth seçimi kayboluyordu.)"""
        # Bluetooth listesi daha okunmadıysa (arka uç yeni açıldı) hoparlör var sayılır: DAC'a geçip hemen geri dönmek
        # (MPD çıkışı kapanıp açılıyor) hoparlörün bağlantısını koparıyordu
        bt = self.bt and (not self.bt.ready or self.bt.speaker())
        return "bt" if self.preferred == "bt" and bt else "dac"

    @property
    def preferred(self):
        return "bt" if self.cfg.get("output") == "bt" else "dac"

    def _want_output(self):
        if self.output == "bt":
            # parametrik / grafik EQ kendi eklentimizle çalışır; eski Eq10 motorunda Bluetooth'a EQ'suz gider
            return OUT_BT_EQ if self.active and self.engine == "mh" else OUT_BT
        return OUT_EQ if self.active else OUT_DIRECT

    async def set_output(self, output):
        if output not in ("dac", "bt"):
            raise ValueError("Bilinmeyen çıkış")
        if output == "bt":
            if OUT_BT not in await self._mpd_outputs():
                raise RuntimeError("Bluetooth çıkışı kurulu değil (sudo bash ~/mediaplayer/config/audio/install-bt-out.sh)")
            if not (self.bt and self.bt.speaker()):
                raise RuntimeError("Bağlı bir Bluetooth hoparlör yok")
        settings_store.put("audio", {"output": output})
        await self._use_eq_output()
        self._route_default(self.active)                   # uygulama sesi (YouTube vb.) de seçilen çıkışa
        await self._output_changed()
        return await self.publish()

    async def on_bt_change(self):
        """Hoparlör bağlandı / koptu: Bluetooth seçiliyse ses (radyo, müzik, uygulamalar, AirPlay, Spotify Connect)
        hoparlör varken Bluetooth'a, yokken DAC'a gider; seçim korunur."""
        try:
            await self.ensure_outputs()
        except Exception as e:  # noqa: BLE001
            log.warning("ses çıkışı uygulanamadı: %s", e)
        await self._output_changed()

    async def _output_changed(self):
        """Geçerli çıkış değiştiyse dinleyicilere haber ver (AirPlay / Spotify Connect aygıtlarını yeniden seçer)."""
        cur = self.output
        if getattr(self, "_last_output", None) == cur:
            return
        first = getattr(self, "_last_output", None) is None
        self._last_output = cur
        if cur == "dac" and not first:
            log.info("Bluetooth hoparlör yok: ses DAC'tan")
        elif cur == "bt":
            log.info("ses Bluetooth hoparlöre: %s", (self.bt.speaker() or {}).get("name"))
        await self.publish()
        if first:
            return
        for fn in self.on_output_change:
            try:
                await fn()
            except Exception as e:  # noqa: BLE001
                log.warning("çıkış dinleyicisi: %s", e)

    async def ensure_outputs(self):
        """MPD yeniden başladıysa çıkışlar kayıtlı ayara uymayabilir (ikisi de kapalı kalabiliyor): düzelt."""
        outs = await self._mpd_outputs()
        self._route_default(self.active)
        want = self._want_output()
        if want in outs and (outs[want]["outputenabled"] != "1" or any(
                o["outputenabled"] == "1" for n, o in outs.items() if n in ALL_OUTS and n != want)):
            log.info("MPD ses çıkışı düzeltiliyor: %s", want)
            await self._use_eq_output()
        viz = outs.get("Görselleştirici")
        if viz and viz["outputenabled"] != "1":
            await self.radio._mpd("enableoutput", viz["outputid"])

    async def _commit(self, patch, was_active):
        """Ayarları kaydet, denetimlere yaz; ekolayzır yolu açılıp kapanıyorsa ses yolunu değiştir."""
        settings_store.put("audio", patch)
        if self.active:
            await self._apply()                              # açmadan önce denetimler hazır olsun
        if self.active != was_active:
            await self._use_eq_output()
            self._route_default(self.active)
            for fn in self.on_route_change:
                try:
                    await fn()
                except Exception as e:  # noqa: BLE001
                    log.warning("ses yolu yenilenemedi: %s", e)
        return await self.publish()

    async def set_eq(self, enabled=None, preset=None, bands=None, preamp_auto=None, preamp_db=None,
                     save_preset=None, delete_preset=None):
        patch, was = {}, self.active
        if preamp_auto is not None:
            patch["eq_preamp_auto"] = bool(preamp_auto)
        if preamp_db is not None:
            patch["eq_preamp_db"] = max(-PREAMP_LIMIT, min(0.0, float(preamp_db)))
        if bands is not None:
            if len(bands) != 10:
                raise ValueError("10 bant değeri gerekli")
            patch["eq_bands"] = [max(-EQ_LIMIT, min(EQ_LIMIT, float(b))) for b in bands]
        if preset is not None:
            patch["eq_preset"] = str(preset)
        if save_preset is not None:
            name = str(save_preset).strip()[:24]
            if not name:
                raise ValueError("Ad boş olamaz")
            user = [p for p in self.cfg.get("eq_user_presets", []) if p.get("name") != name]
            if len(user) >= PRESET_MAX:
                raise ValueError(f"En fazla {PRESET_MAX} ayar kaydedilebilir")
            user.append({"name": name, "bands": patch.get("eq_bands") or self.cfg["eq_bands"]})
            patch["eq_user_presets"] = user
            patch["eq_preset"] = name
        if delete_preset is not None:
            patch["eq_user_presets"] = [p for p in self.cfg.get("eq_user_presets", []) if p.get("name") != delete_preset]
            if self.cfg.get("eq_preset") == delete_preset:
                patch["eq_preset"] = "Özel"
        if enabled is not None:
            patch["eq_enabled"] = bool(enabled)
        return await self._commit(patch, was)

    async def set_peq(self, enabled=None, bands=None, band=None, reset=None):
        """Parametrik EQ. bands: 10 bandın tamamı; band: {"i": sıra, "type"/"f"/"gain"/"q": ...} tek bant."""
        if self.engine != "mh":
            raise RuntimeError("Parametrik EQ bu ekolayzır motorunda yok")
        patch, was = {}, self.active
        cur = [dict(b) for b in self.peq_bands()]
        if reset:
            cur = peq_default()
        if bands is not None:
            if len(bands) != MH_NP:
                raise ValueError(f"{MH_NP} bant gerekli")
            cur = [dict(c, **b) for c, b in zip(cur, bands)]
        if band is not None:
            i = int(band.get("i", -1))
            if not 0 <= i < MH_NP:
                raise ValueError("Geçersiz bant")
            cur[i].update({k: band[k] for k in ("type", "f", "gain", "q") if band.get(k) is not None})
        for b in cur:
            if b["type"] not in PEQ_TYPES:
                raise ValueError("Bilinmeyen süzgeç türü")
            b["f"] = round(max(20.0, min(20000.0, float(b["f"]))), 1)
            b["gain"] = round(max(-EQ_LIMIT, min(EQ_LIMIT, float(b["gain"]))) * 4) / 4
            b["q"] = round(max(0.1, min(20.0, float(b["q"]))), 2)
        patch["peq_bands"] = cur
        if enabled is not None:
            patch["peq_enabled"] = bool(enabled)
        return await self._commit(patch, was)

    async def reload(self):
        """Ekolayzır motoru değişti (/etc/asound.conf güncellendi): ayarları yeniden yaz, açık ses aygıtlarını yeniden aç."""
        self._sys_sig = None
        await self.restore()
        if self.active:
            outs = await self._mpd_outputs()
            if OUT_EQ in outs and outs[OUT_EQ]["outputenabled"] == "1":
                await self.radio._mpd("disableoutput", outs[OUT_EQ]["outputid"])
                await self._wait_dac_free()
                await self.radio._mpd("enableoutput", outs[OUT_EQ]["outputid"])
            for fn in self.on_route_change:
                try:
                    await fn()
                except Exception as e:  # noqa: BLE001
                    log.warning("ses yolu yenilenemedi: %s", e)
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
            "engine": self.engine,
            "output": {"current": self.output, "preferred": self.preferred, "speaker": self.bt.speaker() if self.bt else None,
                       "bt_installed": OUT_BT in await self._mpd_outputs_safe()},
            "peq": {"available": self.engine == "mh", "enabled": bool(cfg.get("peq_enabled")), "bands": self.peq_bands(),
                    "limit": EQ_LIMIT},
            "eq": {"available": len(await self.eq_controls()) >= 10, "enabled": cfg["eq_enabled"],
                   "preset": cfg["eq_preset"], "bands": cfg["eq_bands"], "limit": EQ_LIMIT,
                   "preamp_db": self.effective_preamp(),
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
        self._route_default(self.active)
        if await self.eq_controls():
            try:
                await self._apply()
                await self._use_eq_output()
            except Exception as e:  # noqa: BLE001
                log.warning("EQ uygulanamadı: %s", e)
