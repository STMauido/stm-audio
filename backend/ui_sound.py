"""Arayüz sesleri: ekran klavyesinin tuş sesi (assets/sounds/tik.ogg).

Ses tarayıcıdan değil buradan, aplay ile çalınır: aplay sesi bitirince (0,24 sn) DAC'ı hemen bırakır.
Chromium ise ses kanalını saniyelerce açık tutuyor, o sürede MPD (radyo / müzik) DAC'ı açamıyordu.
Ses varsayılan ALSA yolundan (EQ -> dmix) gider: Bluetooth / uygulama sesiyle karışır. MPD DAC'ı doğrudan
tuttuğu için radyo / müzik çalarken tuş sesi duyulmaz (çalan ses kesilmez).
Ayar: settings "keyboard".sound, .soundLevel (low / mid / high).

Sesin sonu yumuşakça söndürülür ve arkasına kısa sessizlik eklenir: dmix kapanırken ses kartının tamponunda
kalan son örnekler bir kez daha çalınıp "hış" sesi yapıyordu; tampon artık kapanmadan önce sıfırla dolar.
"""
import asyncio
import logging
import subprocess
import time
from pathlib import Path

import settings_store

log = logging.getLogger("ui_sound")

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "sounds" / "tik.ogg"
DATA = ROOT / "data"
LEVELS = {"low": 0.3, "mid": 0.6, "high": 1.0}          # seviye -> kazanç
MIN_GAP = 0.03                       # çok hızlı basışlarda üst üste binmesin
# ilk 90 ms tık (son 40 ms yumuşak sönüş), ardından 250 ms sessizlik
FILTER = "atrim=0:0.09,afade=t=out:st=0.05:d=0.04,apad=pad_dur=0.25,volume={gain}"


def wav(level):
    return DATA / f"tik-{level}.wav"


class UiSound:
    def __init__(self):
        self.proc = None
        self.last = 0.0
        self.ready = False

    def prepare(self):
        """ogg -> seviye başına 48 kHz stereo wav (DAC / dmix hızında: yeniden örnekleme olmasın). Bir kez yapılır."""
        try:
            for level, gain in LEVELS.items():
                out = wav(level)
                if out.exists() and out.stat().st_mtime >= max(SRC.stat().st_mtime, Path(__file__).stat().st_mtime):
                    continue
                subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(SRC), "-af", FILTER.format(gain=gain),
                                "-ar", "48000", "-ac", "2", "-sample_fmt", "s16", str(out)], check=True, timeout=20)
            (DATA / "tik.wav").unlink(missing_ok=True)       # eski tek dosya
            self.ready = True
        except (OSError, subprocess.SubprocessError) as e:
            log.warning("tuş sesi hazırlanamadı: %s", e)

    async def click(self):
        cfg = settings_store.get("keyboard")
        if not self.ready or not cfg.get("sound"):
            return
        level = cfg.get("soundLevel") if cfg.get("soundLevel") in LEVELS else "mid"
        now = time.monotonic()
        if now - self.last < MIN_GAP:
            return
        self.last = now
        if self.proc and self.proc.returncode is None:
            try:
                self.proc.kill()             # önceki tık bitmediyse kes: hızlı yazarken gecikme birikmesin
            except ProcessLookupError:
                pass
        try:
            self.proc = await asyncio.create_subprocess_exec(
                "aplay", "-q", "-D", "default", str(wav(level)),
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL)
        except OSError as e:
            log.warning("tuş sesi çalınamadı: %s", e)


ui_sound = UiSound()
