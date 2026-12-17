"""Ses seviyesi ölçümü (VU metre / spektrum için).

Sesin bir kopyası iki kanaldan (FIFO) gelir:
  data/viz-mpd.fifo  MPD'nin "Görselleştirici" çıkışı (radyo, müzik) — 44100 Hz, 16 bit, stereo
  data/viz-bt.fifo   Bluetooth (bluealsa-aplay -> asound.conf mediahub_bt) — 44100 Hz, 16 bit, stereo
  data/viz-app.fifo  uygulama sesi (~/.asoundrc varsayılan yolu: YouTube, Spotify, video...) — 48000 Hz, 16 bit, stereo
Kanallar sürekli okunur (okunmazsa Bluetooth sesi durur); hesaplama sadece ekranda gösterge açıkken yapılır
ve "levels" olayı ile saniyede ~30 kez yayınlanır:
  {"l": dBFS, "r": dBFS, "pl": tepe dBFS, "pr": tepe dBFS, "bands": [0..1, ...], "wave": [-1..1, ...], "src": "mpd" | "bt" | None}
"wave": son pencerenin 128 noktalık tek kanal dalga biçimi (Buz Kristali görselleştiricisi, app/ice-viz.js)
"""
import asyncio
import logging
import os
import stat
import subprocess
import threading
import time
from collections import deque
from pathlib import Path

import numpy as np

import hub

log = logging.getLogger("levels")

DATA = Path(__file__).resolve().parent.parent / "data"
FIFOS = {"mpd": DATA / "viz-mpd.fifo", "bt": DATA / "viz-bt.fifo", "app": DATA / "viz-app.fifo"}
RATES = {"mpd": 44100, "bt": 44100, "app": 48000}
RATE = 44100
FPS = 40
WINDOW = 1024                 # FFT penceresi (~23 ms: kısa pencere = sese daha yakın)
# Üç çözünürlük: her ses kendi hızında görünsün. Bas için uzun pencere (ayrıntı), tiz için kısa pencere (hi-hat gibi kısa vuruşlar).
WINDOW_LO = 2048              # ~46 ms; LO_SPLIT altındaki bantlar
LO_SPLIT = 300.0              # Hz
WINDOW_HI = 512               # ~12 ms; HI_SPLIT üstündeki bantlar
HI_SPLIT = 3000.0             # Hz
WIN_GAIN_DB = (1.5, 0.0, -1.5)   # pencere boyu geniş bantlı sesi kutu başına farklı gösterir: dengele
DISPLAY_LEAD = (0.0, 0.020, 0.020)   # sn (bas, orta, tiz): ekrana giden yol (iletim + yumuşatma) için pencereler önden okunur; uzun bas penceresi vuruşu zaten erken görür
# Bant başına dinamik: her çubuk son birkaç saniyedeki kendi ortalamasına ve oynama genişliğine göre ölçeklenir. Böylece güçlü bas tizi
# bastırmaz, her bant kendi ritmiyle oynar. Tüm bantların birlikte yükselmesi azaltılır, komşu çubuklar birbirinden ayrılır.
DYN_ALPHA = 0.010             # kare başına ortalama güncellemesi (~2,5 sn)
DYN_MIN_STD = 3.0             # dB: sabit seste gürültü büyütülmesin
DYN_COMMON = 0.30             # bantların ortak hareketinden çıkarılan oran (bas / orta / tiz ayrışır)
DYN_CONTRAST = 0.80           # komşu bantlara göre keskinleştirme
DYN_REST, DYN_SWING = 0.32, 0.42   # ortalama seste çubuk yüksekliği / bir standart sapmanın karşılığı
DYN_GAMMA = 1.05              # >1: küçük hareketleri bastırır, vuruşları öne çıkarır
ATTACK_GAIN = 0.012           # vuruş vurgusu (dB artış başına)
DYN_FLOOR_DB = -75.0          # bunun altı sessizlik sayılır: boşluklar bandın ortalamasını aşağı çekmesin
DYN_ABSOLUTE = 0.30           # gerçek seviyenin payı: sürekli çalan güçlü ses de yüksek görünsün
SILENCE = 0.03                # mutlak seviye bunun altındaysa çubuk sıfır
TOP_MIN = 44                  # çubuklar en az bu banda (~4 kHz) kadar yayılır (yalnız bas çalan bir an ekranı germesin)
# kanal başına saklanan örnek (~30 sn): MPD spektrum kopyasını kendi saatiyle, DAC'ı kristaliyle besler; kopya saatlerce çalınca
# DAC'ın önüne geçer (ölçülen: ~5 ms/dk, 3 saatte >1 sn). Duyulan anın sesi elde kalsın diye tampon MPD'nin tamponundan büyük tutulur.
BUF = 48000 * 30
N_BANDS = 64
WAVE_POINTS = 128             # dalga biçimi noktası (WINDOW'u tam bölmeli)
F_LO, F_HI = 40.0, 16000.0
DB_FLOOR = -90.0
ACTIVE_TIMEOUT = 6            # sn: ekran bu süre "açığım" demezse hesaplama durur
SOURCE_HOLD = 2.0             # sn: kaynak bu kadar veri göndermezse bitmiş sayılır. HLS yayınlarında MPD kopyası paketler halinde
                              # gelir (aralar 0,8 sn'ye varıyor); 0,3 sn'lik eşik çubukları sık sık sıfırlıyordu (ritim bozuk görünüyordu).
                              # Gösterilen nokta DAC'ın çaldığı yeri izler, o anın verisi tampondadır: kısa boşlukta kaynak düşmez.
RESYNC_GAP = 0.25             # sn: bu kadar veri gelmezse akış yeniden başlamış sayılır (kare hizası sıfırlanır)
REMAP_GAP = 3.0               # sn: bu kadar uzun kesintide DAC eşlemesi yeniden kurulur (MPD paketleri arası 0,4 sn'ye varabilir)
# Zaman çizelgesi: MPD kopyayı düzenli değil ~250 ms'lik paketlerle gönderebiliyor; en son gelen pencereyi göstermek
# çubukları saniyede ~4 kez sıçratıyordu. Gelen ses tamponda biriktirilir, gösterilen nokta gerçek zamanlı ve düzgün
# ilerler; DAC'ın tamponu kadar (o an duyulan ses) geriden gelir. Yazma ucuna yavaşça yaklaşarak sapma düzeltilir.
DAC_STATUS = Path("/proc/asound/Pro/pcm0p/sub0/status")
DAC_PARAMS = Path("/proc/asound/Pro/pcm0p/sub0/hw_params")
LATENCY_DEFAULT = 0.25        # sn: DAC çalmıyorsa (ör. Bluetooth hoparlör) varsayılan gecikme
STEER = 0.05                  # her karede hedefe yaklaşma oranı (sapmayı yavaşça düzeltir)
JUMP = 0.5                    # sn: hedeften bu kadar uzaksa doğrudan atla (akış yeniden başladı)
LAT_HISTORY = 48              # kare (~1,2 sn): DAC gecikmesi paketlerle testere gibi oynar, kaymanın ortancası kullanılır
REMAP_DROP = 0.25             # sn: kopya-DAC farkı en yüksek değerinden bu kadar düşerse yayına sessizlik eklenmiştir: yeniden eşle
REMAP_FAR = 5.0               # sn: fark bundan büyükse (ne olursa olsun) yeniden eşle
REMAP_SETTLE = 10.0           # sn: eşleme kurulduktan sonra düşüş denetimi bu kadar bekler (açılışta akış düzensiz)
REMAP_BEHIND = 0.3            # sn: kopya DAC'ın bu kadar gerisinde görünüyorsa eşleme bozuktur (kopya hiç geride kalmaz): yeniden eşle
D_WINDOW = 120                # kare (~3 sn): kopya-DAC farkının üst zarfı bu pencereden alınır. HLS yayınlarında kopya paketler halinde
                              # gelir, aradaki boşlukta fark geçici olarak düşer; ortanca bunu sessizlik sanıp eşlemeyi saatte onlarca
                              # kez boşuna yeniliyordu (2026-12-17 09:00-10:00: 61 kez). Boşluklar üst zarfı düşürmez.


def _log_mpd_silence():
    """Kanıt: MPD'nin son 2 dakikada DAC'a kaç kez sessizlik eklediği (sistem kaydından; ayrı iş parçacığında)."""
    try:
        out = subprocess.run(["journalctl", "_COMM=mpd", "--since", "-2min", "--no-pager", "-q", "-o", "cat"],
                             capture_output=True, text=True, timeout=10).stdout
        log.info("spektrum: MPD son 2 dk'da %d kez sessizlik ekledi (Decoder is too slow)", out.count("Decoder is too slow"))
    except (OSError, subprocess.SubprocessError) as e:
        log.info("spektrum: MPD kaydı okunamadı: %s", e)


def ensure_fifo(path):
    try:
        st = os.stat(path)
        if stat.S_ISFIFO(st.st_mode):
            return True
        path.unlink()                                   # düz dosya olmuş: sil (yoksa büyür)
    except FileNotFoundError:
        pass
    except OSError as e:
        log.warning("kanal denetlenemedi: %s", e)
        return False
    try:
        os.mkfifo(path, 0o600)
        return True
    except OSError as e:
        log.warning("kanal oluşturulamadı: %s", e)
        return False


class Levels:
    def __init__(self):
        self.bufs = {k: np.zeros((BUF, 2), dtype=np.int16) for k in FIFOS}
        self.pos = {k: 0 for k in FIFOS}
        self.last_data = {k: 0.0 for k in FIFOS}
        self._partial = {k: b"" for k in FIFOS}
        self.written = {k: 0 for k in FIFOS}       # şimdiye kadar yazılan kare (zaman çizelgesi için)
        self.play = {k: None for k in FIFOS}       # gösterilen nokta (kare, yazılan sayısına göre)
        self.play_t = {k: 0.0 for k in FIFOS}
        self._lat_rate = (0.0, 0)                  # (okuma zamanı, DAC örnekleme hızı)
        self.offsets = {k: deque(maxlen=LAT_HISTORY) for k in FIFOS}   # gösterilen noktanın gerçek saate göre kayması (kare)
        self.offset = {k: 0.0 for k in FIFOS}
        self.sync = {k: None for k in FIFOS}       # spektrum kopyası <-> DAC örnek eşlemesi (bkz. _back)
        self.resync = {k: True for k in FIFOS}
        self.fds = {}
        self.app_sink = None          # uygulama kaydı (recorder.py): ham ses (48 kHz, S16, stereo) buraya da verilir
        self.active_until = 0.0
        self.window = np.hanning(WINDOW).astype(np.float32)
        self.window_lo = np.hanning(WINDOW_LO).astype(np.float32)
        self.window_hi = np.hanning(WINDOW_HI).astype(np.float32)
        self.dyn_mean = None                       # bant başına ortalama (dB), varyans, kısa ortalama
        self.dyn_var = None
        self.dyn_prev = None
        self.dyn_t = 0.0
        edges = np.geomspace(F_LO, F_HI, N_BANDS + 1)
        centres = np.sqrt(edges[:-1] * edges[1:])
        self.tilt = 3.0 * np.log2(centres / 1000.0)
        # Her bant: (uzun pencere mi, kutular | None, alt kutu, kesir). Bant en az bir kutu içeriyorsa o kutuların en yükseği;
        # kutudan dar bantta (en kalın sesler) iki komşu kutu arasında ara değer — böylece komşu çubuklar aynı kutuya
        # yapışıp birlikte oynamaz, yumuşak bir geçiş gösterir.
        # örnekleme hızı başına (44,1 / 48 kHz) ayrı bant haritası
        self.band_maps = {}
        for rate in set(RATES.values()):
            bm = []
            for i in range(N_BANDS):
                w = 0 if centres[i] < LO_SPLIT else 2 if centres[i] >= HI_SPLIT else 1     # 0: bas, 1: orta, 2: tiz penceresi
                n = (WINDOW_LO, WINDOW, WINDOW_HI)[w]
                freqs = np.fft.rfftfreq(n, 1 / rate)
                idx = np.where((freqs >= edges[i]) & (freqs < edges[i + 1]))[0]
                pos = centres[i] / (rate / n)
                k = int(min(len(freqs) - 2, max(1, np.floor(pos))))
                bm.append((w, idx if len(idx) else None, k, float(min(1.0, max(0.0, pos - k)))))
            self.band_maps[rate] = bm
        self.band_map = self.band_maps[RATE]
        self.band_gain = np.array([WIN_GAIN_DB[m[0]] for m in self.band_map])
        # Kaynağın en ince sesi nerede bitiyorsa çubuklar oraya kadar yayılır: web radyoları (sıkıştırılmış yayın) ~13 kHz
        # üstünü hiç göndermez, o yüzden en sağdaki çubuklar hiç oynamıyordu. Her bandın son ~15 sn'deki tepesi izlenir.
        self.band_peak = np.zeros(N_BANDS)
        self.top = float(N_BANDS - 1)       # şu an kullanılan en üst bant (yavaşça değişir)

    # ---------------------------------------------------------------- okuma
    def ready(self, kind="bt"):
        """Bluetooth çalmadan önce: kanal var ve okunuyor mu (okunmazsa ses takılır)."""
        return kind in self.fds

    def _open(self, kind):
        path = FIFOS[kind]
        if not ensure_fifo(path):
            return
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
        except OSError as e:
            log.warning("%s kanalı açılamadı: %s", kind, e)
            return
        try:
            # kendi yazma ucumuz: yazan (MPD / Bluetooth) kapanınca kanal "bitti" (EOF) demesin,
            # yoksa okuma sürekli tetiklenip işlemciyi meşgul eder. Bu uçtan hiç yazılmaz.
            self._keep = getattr(self, "_keep", {})
            self._keep[kind] = os.open(path, os.O_WRONLY | os.O_NONBLOCK)
        except OSError as e:
            log.warning("%s kanalı açık tutulamadı: %s", kind, e)
        self.fds[kind] = fd
        asyncio.get_running_loop().add_reader(fd, self._read, kind)

    def _read(self, kind):
        fd = self.fds.get(kind)
        try:
            data = os.read(fd, 65536)
        except BlockingIOError:
            return
        except OSError:
            return
        if not data:
            return                                      # yazan yok (EOF): yeni yazan gelince devam
        now = time.monotonic()
        if now - self.last_data[kind] > RESYNC_GAP:
            # akış durup yeniden başladı (yayın koptu, duraklatıldı...): yazan taraf yeni akışı kare başından
            # başlatır. Eski yarım karenin artığı başa eklenirse tüm örnekler 1-3 bayt kayar ve spektrum
            # müzikle ilgisiz, "takılı" görünür (ses yerine gürültü ölçülür).
            self._partial[kind] = b""
            if now - self.last_data[kind] > REMAP_GAP:
                self.resync[kind] = True                # gerçekten yeni akış: DAC ile eşleme yeniden kurulur
        self.last_data[kind] = now
        data = self._partial[kind] + data
        cut = len(data) - len(data) % 4
        self._partial[kind] = data[cut:]
        if kind == "app" and self.app_sink and cut:
            try:
                self.app_sink(data[:cut])
            except Exception as e:  # noqa: BLE001 - kayıt sorunu ölçümü durdurmasın
                log.warning("uygulama kaydına ses verilemedi: %s", e)
                self.app_sink = None
        frames = np.frombuffer(data[:cut], dtype=np.int16).reshape(-1, 2)
        n = len(frames)
        self.written[kind] += n
        if n >= BUF:
            self.bufs[kind][:] = frames[-BUF:]
            self.pos[kind] = 0
            return
        p = self.pos[kind]
        end = p + n
        if end <= BUF:
            self.bufs[kind][p:end] = frames
        else:
            first = BUF - p
            self.bufs[kind][p:] = frames[:first]
            self.bufs[kind][:n - first] = frames[first:]
        self.pos[kind] = end % BUF

    def _latest(self, kind, n, back=0):
        """Yazma ucunun 'back' kare gerisinde biten n karelik pencere."""
        p = (self.pos[kind] - back) % BUF
        buf = self.bufs[kind]
        if p >= n:
            return buf[p - n:p]
        return np.concatenate((buf[BUF - (n - p):], buf[:p]))

    def _dac(self):
        """DAC'ın durumu: (çalıyor mu, tampondaki kare, çalınan kare sayacı, örnekleme hızı, başlama anı). Her karede okunur."""
        try:
            d = {}
            for line in DAC_STATUS.read_text().splitlines():
                k, _, v = line.partition(":")
                d[k.strip()] = v.strip()
            if d.get("state") != "RUNNING":
                return None
            now = time.monotonic()
            if not self._lat_rate[1] or now - self._lat_rate[0] > 1.0:     # örnekleme hızı nadiren değişir
                self._lat_rate = (now, int(DAC_PARAMS.read_text().split("rate:")[1].split()[0]))
            return int(d["delay"]), int(d["hw_ptr"]) if "hw_ptr" in d else None, self._lat_rate[1], d.get("trigger_time", "")
        except (OSError, IndexError, ValueError, KeyError):
            return None

    def _back(self, kind, rate):
        """Gösterilecek noktanın yazma ucuna uzaklığı (kare). Nokta gerçek saatle düzgün ilerler; saate göre kayması son ~1 sn'deki
        ölçümlerin ortancasıdır.
        MPD spektrum kopyasını kendi saatiyle, DAC'ı ise DAC'ın kristaliyle besler: aradaki milyonda birlik fark saatlerce çalınca
        birikip çubukları ritimden çıkarıyordu (yeniden başlatınca düzeliyordu). Bu yüzden DAC doğrudan bu akışı çalıyorsa duyulan
        nokta DAC'ın çaldığı kare sayacından (hw_ptr) alınır: iki akış aynı örnekleri taşır, aradaki fark (eşleme) akış başında
        bir kez ölçülür ve sabit kalır."""
        now = time.monotonic()
        dac = self._dac()
        delay = dac[0] / dac[2] if dac else LATENCY_DEFAULT
        est = self.written[kind] - delay * rate                # yazma zamanına göre tahmin (paketlerle oynar, saat farkıyla kayar)
        raw = est
        if dac and dac[1] is not None and dac[2] == rate and kind == "mpd":
            hw, trig = dac[1], dac[3]
            s = self.sync[kind]
            if self.resync[kind] or s is None or s["trig"] != trig or hw < s["hw"]:
                s = self.sync[kind] = {"trig": trig, "base": deque(maxlen=LAT_HISTORY), "map": None, "hw": hw,
                                       "d": deque(maxlen=D_WINDOW)}
                self.resync[kind] = False
            s["hw"] = hw
            if s["map"] is None:                                # akış başı: eşleme ilk ~1 sn'nin ortancası
                s["base"].append(hw - est)
                if len(s["base"]) == LAT_HISTORY:
                    s["map"] = float(np.median(s["base"]))
                    s["logged"] = now                       # ilk kayma kaydı 10 dk sonra
                    s["armed"] = now + REMAP_SETTLE          # akış başı düzensiz: sessizlik denetimi biraz sonra başlar
                    log.info("spektrum: DAC eşlemesi kuruldu")
                raw = hw - float(np.median(s["base"]))
            else:
                raw = hw - s["map"]
                # Yayın yavaş gelince MPD DAC'a sessizlik ekler ("Decoder is too slow; playing silence"); bu sessizlik
                # kopyaya gitmez, DAC sayacı kopyanın önüne geçer ve eşleme bozulur (2026-12-02: 40 dk'da 69 sn). Kopya
                # normalde DAC'la aynı yerde ya da en çok MPD tamponu kadar (~1,5 sn) önde olur, hiç geride kalmaz: fark
                # aniden düşerse sessizlik eklenmiştir. O an MPD tamponu boştur, iki akış hizalıdır: eşleme yeniden kurulur.
                # Fark (kopya - DAC) yalnız ileri yönde oynar: paket boşluğunda kopya geç gelir, fark geçici düşer. Bu yüzden son ~3 sn'nin
                # üst zarfı kullanılır. Yeniden eşleme: zarf en yüksek değerinden REMAP_DROP kadar düştüyse (sessizlik eklendi), kopya
                # DAC'ın gerisinde görünüyorsa (eşleme bozuk; ör. sessizlik tam eşleme sonrası, denetim beklerken eklendi: 2026-12-17
                # 14:07'de 1,6 sn kaydı, bir saat öyle kaldı) ya da fark çok büyükse.
                s["d"].append(est - raw)
                if len(s["d"]) == D_WINDOW:
                    env = max(s["d"])
                    armed = now >= s.get("armed", 0)
                    if armed:
                        s["dmax"] = max(s.get("dmax", env), env)
                    why = None
                    if env < -REMAP_BEHIND * rate:
                        why = "kopya DAC'ın gerisinde"
                    elif armed and env < s["dmax"] - REMAP_DROP * rate:
                        why = "yayında sessizlik eklendi"
                    elif abs(env) > REMAP_FAR * rate:
                        why = "fark çok büyük"
                    if why:
                        log.info("spektrum: %s (fark %+.0f ms), DAC eşlemesi yeniden kuruluyor", why, env / rate * 1000)
                        self.resync[kind] = True
                        threading.Thread(target=_log_mpd_silence, daemon=True).start()
                if now - s.get("logged", 0) > 600:              # tanı: iki saat arasındaki birikmiş fark (eski yöntemin hatası)
                    s["logged"] = now
                    log.info("spektrum: kopya ile DAC arasındaki kayma %+.0f ms (düzeltildi)",
                             (max(s["d"]) if s["d"] else est - raw) / rate * 1000)
        raw -= now * rate
        hist = self.offsets[kind]
        if self.play[kind] is None or now - self.play_t[kind] > JUMP or abs(raw - self.offset[kind]) > JUMP * rate:
            hist.clear()                                       # başlangıç, ekran yeniden açıldı ya da akış yeniden başladı
            self.offset[kind] = raw
        hist.append(raw)
        self.offset[kind] += (float(np.median(hist)) - self.offset[kind]) * STEER
        play = now * rate + self.offset[kind]
        play = min(play, float(self.written[kind]))
        play = max(play, float(self.written[kind] - (BUF - WINDOW_LO)))
        self.play[kind], self.play_t[kind] = play, now
        return int(self.written[kind] - play)

    # ---------------------------------------------------------------- hesap
    def source(self):
        now = time.monotonic()
        # taze veri var ya da kısa boşlukta tamponda henüz gösterilmemiş (DAC'ın çalacağı) ses kaldı. Duraklatınca gösterilen nokta
        # yazma ucuna yetişir, kaynak hemen düşer (çubuklar son pencerede donup kalmaz).
        live = [k for k in FIFOS if now - self.last_data[k] < 0.3 or (
            now - self.last_data[k] < SOURCE_HOLD and self.play[k] is not None and self.written[k] - self.play[k] > 256)]
        if not live:
            return None
        return max(live, key=lambda k: self.last_data[k])

    def compute(self):
        src = self.source()
        if not src:
            return {"l": DB_FLOOR, "r": DB_FLOOR, "pl": DB_FLOOR, "pr": DB_FLOOR, "bands": [0.0] * N_BANDS,
                "wave": [0.0] * WAVE_POINTS, "src": None}
        rate = RATES.get(src, RATE)
        back = self._back(src, rate)
        block = self._latest(src, WINDOW, back).astype(np.float32) / 32768.0
        vu = block[-rate // FPS:]                        # son kare süresi (~25 ms)
        rms = np.sqrt(np.mean(vu * vu, axis=0) + 1e-12)
        peak = np.max(np.abs(vu), axis=0) + 1e-12
        raw = block.mean(axis=1)
        wave = raw[::WINDOW // WAVE_POINTS][:WAVE_POINTS]
        mono = raw * self.window
        # her pencere o anın ORTASINA hizalanır (DAC tamponu sayesinde gelecek ses elimizde): bas tizden geç kalmaz
        def spectrum(n, win, lead):
            x = self._latest(src, n, max(0, back - n // 2 - int(lead * rate))).astype(np.float32) / 32768.0
            return np.abs(np.fft.rfft(x.mean(axis=1) * win)) / (n / 4)
        mags = (spectrum(WINDOW_LO, self.window_lo, DISPLAY_LEAD[0]), spectrum(WINDOW, self.window, DISPLAY_LEAD[1]),
                spectrum(WINDOW_HI, self.window_hi, DISPLAY_LEAD[2]))
        vals = np.empty(N_BANDS)
        for i, (w, idx, k, frac) in enumerate(self.band_maps[rate]):
            m = mags[w]
            vals[i] = m[idx].max() if idx is not None else m[k] * (1 - frac) + m[k + 1] * frac
        db = 20 * np.log10(vals + 1e-9) + self.band_gain
        # müzikte kalın sesler baskındır: oktav başına +3 dB eğim (1 kHz'e göre) çubukları dengeler
        level = db + self.tilt
        absolute = np.clip((level + 65) / 55, 0, 1)
        self.band_peak = np.maximum(self.band_peak * 0.995, absolute)
        bands = self._dynamics(level, absolute)
        live = np.where(self.band_peak > 0.05)[0]
        want = float(max(TOP_MIN, live[-1])) if len(live) else float(N_BANDS - 1)
        self.top += (want - self.top) * (0.2 if want > self.top else 0.02)      # yukarı hızlı (ince ses geldi), aşağı yavaş
        if self.top < N_BANDS - 1.05:
            bands = np.interp(np.linspace(0, self.top, N_BANDS), np.arange(N_BANDS), bands)
        return {
            "l": round(float(20 * np.log10(rms[0])), 1), "r": round(float(20 * np.log10(rms[1])), 1),
            "pl": round(float(20 * np.log10(peak[0])), 1), "pr": round(float(20 * np.log10(peak[1])), 1),
            "bands": [round(float(b), 3) for b in bands], "wave": [round(float(x), 3) for x in wave],
            "src": src, "t": round(time.time(), 3),
        }

    def _dynamics(self, level, absolute):
        """Her bandı kendi ortalamasına göre ölçekler, ortak hareketi azaltır, vuruşu vurgular; sessizlikte çubuk çıkmaz."""
        now = time.monotonic()
        if self.dyn_mean is None or now - self.dyn_t > 1.0:        # ilk kare ya da gösterge yeniden açıldı
            self.dyn_mean = np.maximum(level, DYN_FLOOR_DB)
            self.dyn_var = np.full(N_BANDS, 36.0)
            self.dyn_prev = self.dyn_mean.copy()
        self.dyn_t = now
        floored = np.maximum(level, DYN_FLOOR_DB)
        delta = floored - self.dyn_mean
        self.dyn_mean += delta * DYN_ALPHA
        self.dyn_var += (delta * delta - self.dyn_var) * DYN_ALPHA
        z = delta / np.maximum(np.sqrt(self.dyn_var), DYN_MIN_STD)
        z = z - DYN_COMMON * z.mean()
        blur = np.convolve(np.pad(z, 3, mode="edge"), np.ones(7) / 7, mode="valid")
        z = z + DYN_CONTRAST * (z - blur)
        rel = np.clip(DYN_REST + DYN_SWING * z, 0, 1) ** DYN_GAMMA
        attack = np.clip(floored - self.dyn_prev, 0, 18) * ATTACK_GAIN
        self.dyn_prev += (floored - self.dyn_prev) * 0.35            # kısa ortalama: artış buna göre ölçülür
        # kısık ya da boş bantlar alçak kalsın (ses seviyesi ve sessizlik görünsün)
        ceiling = 0.30 + 0.70 * np.clip(self.band_peak / 0.6, 0, 1)
        out = np.clip(((1 - DYN_ABSOLUTE) * rel + DYN_ABSOLUTE * absolute + attack) * ceiling, 0, 1)
        out[absolute < SILENCE] = 0.0
        return out

    def keepalive(self):
        """Ekran göstergeyi açtı / hâlâ açık."""
        self.active_until = time.monotonic() + ACTIVE_TIMEOUT

    def release(self):
        self.active_until = 0.0

    async def run(self):
        for kind in FIFOS:
            self._open(kind)
        period = 1 / FPS
        while True:
            if time.monotonic() < self.active_until:
                t0 = time.monotonic()
                try:
                    hub.publish("levels", self.compute())
                except Exception as e:  # noqa: BLE001
                    log.warning("seviye hesaplanamadı: %s", e)
                await asyncio.sleep(max(0.005, period - (time.monotonic() - t0)))
            else:
                await asyncio.sleep(0.2)
