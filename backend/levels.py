"""Ses seviyesi ölçümü (VU metre / spektrum için).

Sesin bir kopyası iki kanaldan (FIFO) gelir:
  data/viz-mpd.fifo  MPD'nin "Görselleştirici" çıkışı (radyo, müzik) — 44100 Hz, 16 bit, stereo
  data/viz-bt.fifo   Bluetooth (bluealsa-aplay -> asound.conf mediahub_bt) — 44100 Hz, 16 bit, stereo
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
from pathlib import Path

import numpy as np

import hub

log = logging.getLogger("levels")

DATA = Path(__file__).resolve().parent.parent / "data"
FIFOS = {"mpd": DATA / "viz-mpd.fifo", "bt": DATA / "viz-bt.fifo"}
RATE = 44100
FPS = 40
WINDOW = 1024                 # FFT penceresi (~23 ms: kısa pencere = sese daha yakın)
BUF = RATE                    # kanal başına saklanan örnek (1 sn)
N_BANDS = 64
WAVE_POINTS = 128             # dalga biçimi noktası (WINDOW'u tam bölmeli)
F_LO, F_HI = 40.0, 16000.0
DB_FLOOR = -90.0
ACTIVE_TIMEOUT = 6            # sn: ekran bu süre "açığım" demezse hesaplama durur
RESYNC_GAP = 0.25             # sn: bu kadar veri gelmezse akış yeniden başlamış sayılır (kare hizası sıfırlanır)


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
        self.fds = {}
        self.active_until = 0.0
        self.window = np.hanning(WINDOW).astype(np.float32)
        freqs = np.fft.rfftfreq(WINDOW, 1 / RATE)
        edges = np.geomspace(F_LO, F_HI, N_BANDS + 1)
        self.band_idx = [np.where((freqs >= edges[i]) & (freqs < edges[i + 1]))[0] for i in range(N_BANDS)]
        centres = np.sqrt(edges[:-1] * edges[1:])
        self.tilt = 3.0 * np.log2(centres / 1000.0)
        # dar bantlarda (düşük frekans) hiç FFT kutusu düşmeyebilir: en yakın kutuyu kullan
        for i, idx in enumerate(self.band_idx):
            if not len(idx):
                centre = (edges[i] + edges[i + 1]) / 2
                self.band_idx[i] = np.array([int(np.argmin(np.abs(freqs - centre)))])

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
        frames = np.frombuffer(data[:cut], dtype=np.int16).reshape(-1, 2)
        n = len(frames)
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

    def _latest(self, kind, n):
        p = self.pos[kind]
        buf = self.bufs[kind]
        if p >= n:
            return buf[p - n:p]
        return np.concatenate((buf[BUF - (n - p):], buf[:p]))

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
        block = self._latest(src, WINDOW).astype(np.float32) / 32768.0
        vu = block[-RATE // FPS:]                        # son kare süresi (~33 ms)
        rms = np.sqrt(np.mean(vu * vu, axis=0) + 1e-12)
        peak = np.max(np.abs(vu), axis=0) + 1e-12
        raw = block.mean(axis=1)
        wave = raw[::WINDOW // WAVE_POINTS][:WAVE_POINTS]
        mono = raw * self.window
        mag = np.abs(np.fft.rfft(mono)) / (WINDOW / 4)
        db = 20 * np.log10(np.array([mag[idx].max() for idx in self.band_idx]) + 1e-9)
        # müzikte kalın sesler baskındır: oktav başına +3 dB eğim (1 kHz'e göre) çubukları dengeler
        bands = np.clip((db + self.tilt + 65) / 55, 0, 1)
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
