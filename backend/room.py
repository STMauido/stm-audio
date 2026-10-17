"""Oda düzeltme: telefonun mikrofonuyla odanın frekans yanıtını ölç, parametrik ekolayzır bantlarını hesapla.

Akış (web kumanda /m/ > Ayarlar > Ses > Oda düzeltme; mikrofon için https gerekir — backend/https_server.py):
  1. play()      Cihaz pembe gürültü çalar (ekolayzırlar geçici olarak kapalı: hoparlör + odanın ham yanıtı ölçülür).
  2. Telefon dinleme noktasında kaydeder (önce birkaç saniye ortam sesi, sonra gürültü) ve ham örnekleri analyze()'a yollar.
  3. analyze()   Welch yöntemiyle ortalama spektrum; pembe gürültünün eğimi düşülür, 1/6 oktav yumuşatılır.
  4. fit()       Hedef eğriyle fark, en büyük sapmadan başlayarak tepe (peaking) süzgeçleriyle kapatılır (en fazla 10 bant).
  5. apply()     Bantlar parametrik EQ'ya yazılır; önceki ayar saklanır (undo() geri alır).

Zaman eşlemesi gerekmediği için (telefon ile cihazın saatleri ayrı) süpürme tonu yerine sürekli gürültü + ortalama spektrum
kullanılır. Telefon mikrofonu kalibre değildir: sonuç kabaca doğrudur, en çok odanın bas tepelerini bastırmaya yarar.
"""
import asyncio
import io
import json
import logging
import time
import wave
from pathlib import Path

import numpy as np

log = logging.getLogger("room")

FS = 48000
NOISE_S = 30                    # test sesi süresi (ölçüm bitince durdurulur)
DATA = Path(__file__).resolve().parent.parent / "data" / "room"
STATE_FILE = DATA / "state.json"
GRID = np.geomspace(20.0, 20000.0, 241)          # 1/24 oktav adımlı frekans ızgarası
RANGES = {"bass": (40.0, 400.0), "mid": (40.0, 2000.0), "full": (40.0, 10000.0)}
TARGETS = ("flat", "warm")
MAX_BANDS = 10
NOISE_URL = "http://127.0.0.1:8000/api/room/noise.wav"


def pink_noise_wav(seconds=NOISE_S, seed=7):
    """Pembe gürültü (20 Hz – 20 kHz, iki kanalda aynı), 16 bit WAV. RMS ≈ −20 dBFS."""
    n = int(seconds * FS)
    rng = np.random.default_rng(seed)
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / FS)
    shape = np.zeros_like(f)
    band = (f >= 20) & (f <= 20000)
    shape[band] = 1 / np.sqrt(f[band])
    x = np.fft.irfft(spec * shape, n)
    x *= 10 ** (-20 / 20) / np.sqrt(np.mean(x ** 2))
    x = np.clip(x, -0.98, 0.98)
    fade = int(0.08 * FS)
    ramp = np.linspace(0, 1, fade)
    x[:fade] *= ramp
    x[-fade:] *= ramp[::-1]
    pcm = (np.repeat((x * 32767).astype("<i2")[:, None], 2, axis=1)).tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(FS)
        w.writeframes(pcm)
    return buf.getvalue()


def _psd(x, rate, nfft=16384):
    """Welch: Hann pencereli, yarı yarıya örtüşen dilimlerin ortalama güç spektrumu."""
    x = np.asarray(x, dtype=np.float64)
    x = x - np.mean(x)
    if len(x) < nfft:
        nfft = 1 << max(8, int(np.log2(max(256, len(x)))))
    win = np.hanning(nfft)
    step = nfft // 2
    count = max(1, (len(x) - nfft) // step + 1)
    acc = np.zeros(nfft // 2 + 1)
    for i in range(count):
        seg = x[i * step:i * step + nfft]
        if len(seg) < nfft:
            break
        acc += np.abs(np.fft.rfft(seg * win)) ** 2
    return np.fft.rfftfreq(nfft, 1 / rate), acc / max(1, count)


def _to_grid(f, p, frac=6.0):
    """Güç spektrumunu ızgara frekanslarında 1/frac oktav genişliğinde ortala (dB)."""
    out = np.empty(len(GRID))
    k = 2 ** (1 / (2 * frac))
    for i, fc in enumerate(GRID):
        sel = (f >= fc / k) & (f <= fc * k)
        if not sel.any():
            sel = [int(np.argmin(np.abs(f - fc)))]
        out[i] = np.mean(p[sel])
    return 10 * np.log10(out + 1e-20)


def analyze(samples, rate, ambient=None):
    """Kayıt -> odanın yanıtı (dB, ızgara üzerinde, 300 Hz – 3 kHz ortalaması 0). ambient: gürültüden önceki ortam kaydı."""
    samples = np.asarray(samples, dtype=np.float64)
    if len(samples) < rate * 2:
        raise ValueError("Kayıt çok kısa")
    peak = float(np.max(np.abs(samples)))
    rms = float(np.sqrt(np.mean(samples ** 2)))
    f, p = _psd(samples, rate)
    level = _to_grid(f, p)
    resp = level + 10 * np.log10(GRID)               # pembe gürültü: güç 1/f ile düşer -> f ile çarpınca düz olur
    mid = (GRID >= 300) & (GRID <= 3000)
    resp = resp - np.mean(resp[mid])
    snr = None
    if ambient is not None and len(ambient) >= rate // 2:
        fa, pa = _psd(np.asarray(ambient, dtype=np.float64), rate)
        snr = level - _to_grid(fa, pa)
    return {"resp": resp, "snr": snr, "peak": peak, "rms_db": 20 * np.log10(rms + 1e-12), "clipped": peak >= 0.985,
            "rate": int(rate), "seconds": round(len(samples) / rate, 1)}


def peak_db(f0, gain, q, freqs=GRID):
    """Tepe (peaking) süzgecinin genlik yanıtı, dB (RBJ biquad; native/mh_eq ile aynı formül)."""
    a = 10 ** (gain / 40)
    w0 = 2 * np.pi * min(f0, FS * 0.45) / FS
    alpha = np.sin(w0) / (2 * q)
    b = np.array([1 + alpha * a, -2 * np.cos(w0), 1 - alpha * a])
    den = np.array([1 + alpha / a, -2 * np.cos(w0), 1 - alpha / a])
    z = np.exp(-1j * 2 * np.pi * np.asarray(freqs) / FS)
    h = (b[0] + b[1] * z + b[2] * z * z) / (den[0] + den[1] * z + den[2] * z * z)
    return 20 * np.log10(np.abs(h) + 1e-12)


def target_curve(kind="flat"):
    """Hedef yanıt (dB). warm: basta hafif yükseliş (+4 dB @ 30 Hz -> 0 @ 250 Hz), tizde hafif düşüş (−3 dB @ 16 kHz)."""
    t = np.zeros(len(GRID))
    if kind == "warm":
        lo = np.clip(np.log2(250 / GRID) / np.log2(250 / 30), 0, 1)
        hi = np.clip(np.log2(GRID / 2000) / np.log2(16000 / 2000), 0, 1)
        t = 4 * lo - 3 * hi
    return t


def fit(resp, snr=None, rng="mid", target="flat", max_cut=10.0, max_boost=3.0, bands=MAX_BANDS):
    """Ölçülen yanıtı hedefe yaklaştıran tepe süzgeçleri: [{"f", "gain", "q"}].
    Tepeler (odanın şişirdiği frekanslar) tam, çukurlar yalnızca max_boost kadar düzeltilir: çukuru doldurmak
    (çoğu zaman duvar yansımasının yok ettiği frekans) hoparlörü boşuna zorlar."""
    lo, hi = RANGES.get(rng, RANGES["mid"])
    resp = np.asarray(resp, dtype=np.float64)
    tgt = target_curve(target)
    inband = (GRID >= lo) & (GRID <= hi)
    if snr is not None:
        inband &= np.asarray(snr) >= 8                   # ortam gürültüsüne gömülen frekanslara dokunma
    # hedefi ölçümün düzeltme aralığındaki ortalamasına hizala: genel seviye değil, biçim düzeltilir
    ref = (GRID >= max(lo, 200)) & (GRID <= min(hi, 3000)) if hi > 400 else inband
    if not ref.any():
        ref = inband if inband.any() else np.ones(len(GRID), bool)
    err = resp - (tgt + np.mean((resp - tgt)[ref]))      # + : fazla (kes), − : eksik (yükselt)
    out = []
    boosted = np.zeros(len(GRID), bool)                  # bir kez yükseltilen bölge yeniden yükseltilmez (sınır aşılmasın)
    for _ in range(bands):
        score = np.where(err > 0, err, np.where(boosted, 0, -err * 0.5))       # tepeler öncelikli
        score = np.where(inband, score, 0)
        i = int(np.argmax(score))
        e = err[i]
        if abs(e) < 1.5 or score[i] <= 0:
            break
        gain = -float(np.clip(e, -max_boost, max_cut))
        # genişlik: sapmanın yarı yüksekliğe indiği noktalar arası (oktav) -> Q
        half = abs(e) / 2
        a = i
        while a > 0 and inband[a - 1] and err[a - 1] * np.sign(e) > half:
            a -= 1
        b = i
        while b < len(GRID) - 1 and inband[b + 1] and err[b + 1] * np.sign(e) > half:
            b += 1
        octs = max(0.12, np.log2(GRID[b] / GRID[a]) + 1 / 24)
        q = float(np.clip(np.sqrt(2 ** octs) / (2 ** octs - 1), 0.6, 8.0))
        f0 = float(np.sqrt(GRID[a] * GRID[b])) if b > a else float(GRID[i])
        shape = peak_db(f0, gain, q)
        # kazancı bandın çevresinde en küçük kareyle incele (komşu bantlarla örtüşmeyi dengeler)
        near = (GRID >= f0 / 2 ** octs) & (GRID <= f0 * 2 ** octs)
        unit = shape / gain
        g2 = -float(np.sum(err[near] * unit[near]) / max(1e-9, np.sum(unit[near] ** 2)))
        gain = float(np.clip(g2 if np.sign(g2) == np.sign(gain) else gain, -max_cut, max_boost))
        gain = round(gain * 4) / 4
        if abs(gain) < 0.5:
            err[a:b + 1] = 0                             # düzeltmeye değmez: bu bölgeyi geç
            continue
        err = err + peak_db(f0, gain, q)
        if gain > 0:
            boosted |= (GRID >= f0 / 2 ** max(octs, 0.75)) & (GRID <= f0 * 2 ** max(octs, 0.75))
        out.append({"f": round(f0, 1), "gain": gain, "q": round(q, 2)})
    out.sort(key=lambda x: x["f"])
    return out


def predicted(resp, bands):
    r = np.asarray(resp, dtype=np.float64).copy()
    for b in bands:
        r += peak_db(b["f"], b["gain"], b["q"])
    return r


class Room:
    def __init__(self, radio, audio):
        self.radio, self.audio = radio, audio
        self.measure = None             # son ölçüm: {"resp", "snr", ...}
        self.opts = {"range": "mid", "target": "flat"}
        self.bands = []
        self._eq_before = None          # ölçüm sırasında kapatılan ekolayzırların önceki durumu
        self._noise = None
        self._stop_task = None
        try:
            self.saved = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.saved = {}

    def _save(self):
        try:
            DATA.mkdir(parents=True, exist_ok=True)
            tmp = STATE_FILE.with_suffix(".tmp")      # yarım yazılmış dosya kalmasın (ani elektrik kesintisi)
            tmp.write_text(json.dumps(self.saved, ensure_ascii=False), encoding="utf-8")
            tmp.replace(STATE_FILE)
        except OSError as e:
            log.warning("oda düzeltme durumu kaydedilemedi: %s", e)

    def noise(self):
        if self._noise is None:
            self._noise = pink_noise_wav()
        return self._noise

    # ---------------------------------------------------------------- test sesi
    def _ours(self):
        return (self.radio.last_song or {}).get("file") == NOISE_URL

    async def play(self):
        """Test sesini çal: çalan şey durur, ekolayzırlar ölçüm bitene kadar kapatılır."""
        await asyncio.to_thread(self.noise)
        if self.radio.before_play:
            await self.radio.before_play()
        self.radio.release_for_music()
        if self._eq_before is None:
            cfg = self.audio.cfg
            self._eq_before = {"eq": bool(cfg.get("eq_enabled")), "peq": bool(cfg.get("peq_enabled"))}
            if self._eq_before["eq"]:
                await self.audio.set_eq(enabled=False)
            if self._eq_before["peq"]:
                await self.audio.set_peq(enabled=False)
        self._modes = None

        async def run(c):
            st = await c.status()
            self._modes = {k: st.get(k, "0") for k in ("repeat", "random", "single") if st.get(k, "0") != "0"}
            for k in ("repeat", "random", "single"):
                await getattr(c, k)(0)
            await c.clear()
            await c.add(NOISE_URL)
            await c.play(0)
        await self.radio._locked(run)
        if self._stop_task:
            self._stop_task.cancel()
        self._stop_task = asyncio.ensure_future(self._auto_stop())      # telefon bağlantısı koparsa ses sonsuza dek çalmasın
        return self.state()

    async def _auto_stop(self):
        await asyncio.sleep(NOISE_S + 5)
        await self.stop()

    async def stop(self):
        """Test sesini durdur, ekolayzırları ve çalma modlarını eski haline getir."""
        task, self._stop_task = self._stop_task, None
        if task and task is not asyncio.current_task():
            task.cancel()
        try:
            if self._ours():
                await self.radio._mpd("stop")
            modes, self._modes = getattr(self, "_modes", None), None
            for k, v in (modes or {}).items():
                await self.radio._mpd(k, v)
        except Exception as e:  # noqa: BLE001
            log.info("test sesi durdurulamadı: %s", e)
        before, self._eq_before = self._eq_before, None
        if before:
            try:
                if before["eq"]:
                    await self.audio.set_eq(enabled=True)
                if before["peq"]:
                    await self.audio.set_peq(enabled=True)
            except Exception as e:  # noqa: BLE001
                log.warning("ekolayzır geri açılamadı: %s", e)
        return self.state()

    # ---------------------------------------------------------------- ölçüm ve hesap
    def analyze_bytes(self, data, rate, ambient_s=0.0):
        """Telefondan gelen kayıt (Float32, tek kanal): başta ambient_s saniye ortam sesi, sonra gürültü."""
        x = np.frombuffer(data, dtype="<f4")
        if not np.isfinite(x).all():
            raise ValueError("Kayıt bozuk")
        n = int(max(0.0, ambient_s) * rate)
        res = analyze(x[n:], rate, x[:n] if n else None)
        if res["rms_db"] < -60:
            raise ValueError("Mikrofon ses almıyor (kayıt neredeyse sessiz)")
        self.measure = res
        self.measure["at"] = time.time()
        return self.refit()

    def refit(self, rng=None, target=None):
        if self.measure is None:
            raise ValueError("Önce ölçüm yapılmalı")
        if rng in RANGES:
            self.opts["range"] = rng
        if target in TARGETS:
            self.opts["target"] = target
        self.bands = fit(self.measure["resp"], self.measure["snr"], self.opts["range"], self.opts["target"])
        return self.result()

    def result(self):
        m = self.measure
        if m is None:
            return None
        lo, hi = RANGES[self.opts["range"]]
        ref = (GRID >= 300) & (GRID <= 3000)
        tgt = target_curve(self.opts["target"])
        after = predicted(m["resp"], self.bands)
        inband = (GRID >= lo) & (GRID <= hi)
        dev = lambda r: float(np.sqrt(np.mean(((r - tgt) - np.mean((r - tgt)[inband]))[inband] ** 2)))   # noqa: E731
        low_snr = [] if m["snr"] is None else [round(float(f)) for f, s in zip(GRID, m["snr"]) if lo <= f <= hi and s < 8]
        return {"freqs": [round(float(f), 1) for f in GRID], "measured": [round(float(v), 2) for v in m["resp"]],
                "after": [round(float(v), 2) for v in after], "target": [round(float(v + 0), 2) for v in tgt + np.mean((m["resp"] - tgt)[ref])],
                "bands": self.bands, "opts": dict(self.opts), "range_hz": [lo, hi],
                "dev_before": round(dev(m["resp"]), 2), "dev_after": round(dev(after), 2),
                "rms_db": round(float(m["rms_db"]), 1), "clipped": bool(m["clipped"]), "seconds": m["seconds"],
                "low_snr": bool(len(low_snr) > len(GRID[inband]) * 0.25)}

    # ---------------------------------------------------------------- uygula / geri al
    async def apply(self):
        if not self.bands:
            raise ValueError("Uygulanacak düzeltme yok")
        cfg = self.audio.cfg
        if not self.saved.get("applied"):                # ilk uygulamada kullanıcının kendi parametrik ayarını sakla
            self.saved["backup"] = {"enabled": bool(cfg.get("peq_enabled")), "bands": [dict(b) for b in self.audio.peq_bands()]}
        slots = [{"type": "peak", "f": b["f"], "gain": b["gain"], "q": b["q"]} for b in self.bands[:MAX_BANDS]]
        spare = [f for f in (31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)]
        while len(slots) < MAX_BANDS:
            slots.append({"type": "peak", "f": float(spare[len(slots)]), "gain": 0.0, "q": 1.0})
        await self.audio.set_peq(enabled=True, bands=slots)
        self._eq_before = None                           # ölçüm için kapatılmışsa: parametrik artık düzeltmeyle açık
        self.saved.update({"applied": True, "at": time.time(), "bands": self.bands, "opts": dict(self.opts)})
        self._save()
        return self.state()

    async def undo(self):
        b = self.saved.get("backup")
        if not self.saved.get("applied") or not b:
            raise ValueError("Geri alınacak düzeltme yok")
        await self.audio.set_peq(enabled=bool(b["enabled"]), bands=b["bands"])
        self.saved = {}
        self._save()
        return self.state()

    def state(self):
        return {"available": self.audio.engine == "mh", "playing": self._ours() and self.radio.last_status.get("state") == "play",
                "applied": bool(self.saved.get("applied")), "applied_at": self.saved.get("at"),
                "applied_bands": self.saved.get("bands") or [], "has_measure": self.measure is not None,
                "ranges": list(RANGES), "targets": list(TARGETS)}
