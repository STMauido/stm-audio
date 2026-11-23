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
# Kalın sesler için uzun pencere: 1024'lük FFT'nin kutuları 43 Hz aralıklı, 500 Hz altındaki ~27 bant yalnızca ~11 kutuya
# düşüyordu — komşu çubuklar aynı kutuyu gösterip hep birlikte oynuyordu. 4096'lık pencerede kutular 10,8 Hz aralıklı.
WINDOW_LO = 4096              # ~93 ms; LO_SPLIT altındaki bantlar bundan okunur
LO_SPLIT = 450.0              # Hz
LO_GAIN_DB = 3.0              # uzun pencere geniş bantlı sesi kutu başına daha düşük gösterir: dengele
TOP_MIN = 44                  # çubuklar en az bu banda (~4 kHz) kadar yayılır (yalnız bas çalan bir an ekranı germesin)
BUF = 48000                   # kanal başına saklanan örnek (~1 sn)
N_BANDS = 64
WAVE_POINTS = 128             # dalga biçimi noktası (WINDOW'u tam bölmeli)
F_LO, F_HI = 40.0, 16000.0
DB_FLOOR = -90.0
ACTIVE_TIMEOUT = 6            # sn: ekran bu süre "açığım" demezse hesaplama durur
RESYNC_GAP = 0.25             # sn: bu kadar veri gelmezse akış yeniden başlamış sayılır (kare hizası sıfırlanır)
# Zaman çizelgesi: MPD kopyayı düzenli değil ~250 ms'lik paketlerle gönderebiliyor; en son gelen pencereyi göstermek
# çubukları saniyede ~4 kez sıçratıyordu. Gelen ses tamponda biriktirilir, gösterilen nokta gerçek zamanlı ve düzgün
# ilerler; DAC'ın tamponu kadar (o an duyulan ses) geriden gelir. Yazma ucuna yavaşça yaklaşarak sapma düzeltilir.
DAC_STATUS = Path("/proc/asound/Pro/pcm0p/sub0/status")
DAC_PARAMS = Path("/proc/asound/Pro/pcm0p/sub0/hw_params")
LATENCY_DEFAULT = 0.25        # sn: DAC çalmıyorsa (ör. Bluetooth hoparlör) varsayılan gecikme
STEER = 0.05                  # her karede hedefe yaklaşma oranı (sapmayı yavaşça düzeltir)
JUMP = 0.5                    # sn: hedeften bu kadar uzaksa doğrudan atla (akış yeniden başladı)
LAT_HISTORY = 48              # kare (~1,2 sn): DAC gecikmesi paketlerle testere gibi oynar, kaymanın ortancası kullanılır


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
        self.fds = {}
        self.app_sink = None          # uygulama kaydı (recorder.py): ham ses (48 kHz, S16, stereo) buraya da verilir
        self.active_until = 0.0
        self.window = np.hanning(WINDOW).astype(np.float32)
        self.window_lo = np.hanning(WINDOW_LO).astype(np.float32)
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
                lo = centres[i] < LO_SPLIT
                n = WINDOW_LO if lo else WINDOW
                freqs = np.fft.rfftfreq(n, 1 / rate)
                idx = np.where((freqs >= edges[i]) & (freqs < edges[i + 1]))[0]
                pos = centres[i] / (rate / n)
                k = int(min(len(freqs) - 2, max(1, np.floor(pos))))
                bm.append((lo, idx if len(idx) else None, k, float(min(1.0, max(0.0, pos - k)))))
            self.band_maps[rate] = bm
        self.band_map = self.band_maps[RATE]
        self.band_gain = np.array([LO_GAIN_DB if m[0] else 0.0 for m in self.band_map])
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

    def _latency(self):
        """DAC'ın tamponundaki ses (sn): yazılan ses ancak bu kadar sonra duyulur. Paketlerle sürekli değiştiği için her karede okunur."""
        try:
            st = DAC_STATUS.read_text()
            if "RUNNING" not in st:
                return LATENCY_DEFAULT
            delay = int(st.split("delay")[1].split(":")[1].split()[0])
            now = time.monotonic()
            if not self._lat_rate[1] or now - self._lat_rate[0] > 1.0:     # örnekleme hızı nadiren değişir
                self._lat_rate = (now, int(DAC_PARAMS.read_text().split("rate:")[1].split()[0]))
            return delay / self._lat_rate[1]
        except (OSError, IndexError, ValueError, ZeroDivisionError):
            return LATENCY_DEFAULT

    def _back(self, kind, rate):
        """Gösterilecek noktanın yazma ucuna uzaklığı (kare). Nokta gerçek saatle düzgün ilerler; saate göre kayması son ~1 sn'deki
        ölçümlerin ortancasıdır: DAC ve spektrum kopyası ayrı paketlerle geldiğinden tek ölçüm ±100 ms oynayabilir."""
        now = time.monotonic()
        raw = self.written[kind] - self._latency() * rate - now * rate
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
        live = [k for k in FIFOS if now - self.last_data[k] < 0.3]
        if not live:
            return None
        return max(live, key=lambda k: self.last_data[k])

    def compute(self):
        src = self.source()
        if not src:
            return {"l": DB_FLOOR, "r": DB_FLOOR, "pl": DB_FLOOR, "pr": DB_FLOOR, "bands": [0.0] * N_BANDS,
                "wave": [0.0] * WAVE_POINTS, "src": None}
        rate = RATES.get(src, RATE)
        long_block = self._latest(src, WINDOW_LO, self._back(src, rate)).astype(np.float32) / 32768.0
        block = long_block[-WINDOW:]
        vu = block[-rate // FPS:]                        # son kare süresi (~25 ms)
        rms = np.sqrt(np.mean(vu * vu, axis=0) + 1e-12)
        peak = np.max(np.abs(vu), axis=0) + 1e-12
        raw = block.mean(axis=1)
        wave = raw[::WINDOW // WAVE_POINTS][:WAVE_POINTS]
        mono = raw * self.window
        mag = np.abs(np.fft.rfft(mono)) / (WINDOW / 4)
        mag_lo = np.abs(np.fft.rfft(long_block.mean(axis=1) * self.window_lo)) / (WINDOW_LO / 4)
        vals = np.empty(N_BANDS)
        for i, (lo, idx, k, frac) in enumerate(self.band_maps[rate]):
            m = mag_lo if lo else mag
            vals[i] = m[idx].max() if idx is not None else m[k] * (1 - frac) + m[k + 1] * frac
        db = 20 * np.log10(vals + 1e-9) + self.band_gain
        # müzikte kalın sesler baskındır: oktav başına +3 dB eğim (1 kHz'e göre) çubukları dengeler
        bands = np.clip((db + self.tilt + 65) / 55, 0, 1)
        self.band_peak = np.maximum(self.band_peak * 0.995, bands)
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
