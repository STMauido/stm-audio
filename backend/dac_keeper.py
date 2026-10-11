"""DAC'ı uyanık tut: hiçbir şey çalmazken DAC'a sessizlik göndererek I2S saatini çalışır tutar.

Neden: MPD / Bluetooth çalmayı bitirince ses aygıtını kapatır, I2S saati durur ve DAC Pro (PCM5242) bir süre sonra
uyku moduna geçer. Bir sonraki çalmada DAC uyanırken analog katı açılır ve hoparlörden "pat" sesi gelir.

Nasıl: DAC kapalıyken (hiçbir program açmamışken) "aplay" ortak karıştırıcı (mh_dmix, ~/.asoundrc) üzerinden sıfır
(sessizlik) çalar. Tarayıcı (video, YouTube) ve tuş sesi de aynı karıştırıcıyı kullandığı için etkilenmez.
DAC'ı tek başına açan MPD (radyo, müzik) ve Bluetooth başlamadan hemen önce release() ile bekletici kapatılır;
DAC'ın uyku eşiği 8 sn'ye çıkarıldığı için (audio_dsp: Clock Missing Period) bu kısa geçişte DAC uyumaz.
Ayar: settings "audio".dac_keepalive (Ayarlar > Ses).
"""
import asyncio
import logging
import time

import settings_store

log = logging.getLogger("dac_keeper")

STATUS = "/proc/asound/Pro/pcm0p/sub0/status"
CMD = ["aplay", "-q", "-D", "mh_dmix", "-t", "raw", "-f", "S32_LE", "-r", "48000", "-c", "2", "/dev/zero"]


def dac_closed():
    try:
        with open(STATUS) as f:
            return f.readline().strip() == "closed"
    except OSError:
        return False


class DacKeeper:
    def __init__(self, radio):
        self.radio = radio
        self.bt = None
        self.spconnect = None           # Spotify Connect alıcısı (backend/spconnect.py)
        self.airplay = None             # AirPlay alıcısı (backend/airplay.py) çalarken DAC onundur
        self.proc = None
        self.hold_until = 0.0           # release() sonrası bu ana kadar yeniden başlama (çalacak olan DAC'ı açsın)
        self._lock = asyncio.Lock()

    def enabled(self):
        return bool(settings_store.get("audio").get("dac_keepalive", False))

    def _busy(self):
        """Biri DAC'ı açmak üzere: radyo çalmak istiyor, MPD çalıyor ya da telefon sesi geliyor."""
        st = (self.radio.last_status or {}).get("state")
        bt_playing = bool(self.bt and (self.bt.aplay or getattr(self.bt, "_taking", False)))
        airplay = bool(self.airplay and self.airplay.playing)
        spc = bool(self.spconnect and (self.spconnect.playing or self.spconnect._holds_pcm()))
        return st == "play" or bt_playing or airplay or spc

    async def _start(self):
        try:
            self.proc = await asyncio.create_subprocess_exec(
                *CMD, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
        except OSError as e:
            log.warning("DAC bekletici başlatılamadı: %s", e)
            self.proc = None

    async def stop(self):
        p, self.proc = self.proc, None
        if p and p.returncode is None:
            try:
                p.terminate()
                await asyncio.wait_for(p.wait(), 1.0)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    p.kill()
                except ProcessLookupError:
                    pass

    async def release(self, hold=4.0):
        """DAC'ı tek başına açacak biri (MPD, Bluetooth) başlamadan hemen önce çağrılır."""
        async with self._lock:
            self.hold_until = time.monotonic() + hold
            if self.proc:
                await self.stop()
                for _ in range(20):                      # karıştırıcı aygıtı bıraksın (en fazla ~0.2 sn)
                    if dac_closed():
                        break
                    await asyncio.sleep(0.01)

    async def run(self):
        while True:
            await asyncio.sleep(0.25)
            try:
                if self.proc and self.proc.returncode is not None:
                    self.proc = None                     # aplay kapandı (ör. aygıt meşgul): sonra yeniden dener
                if not self.enabled():
                    if self.proc:
                        await self.stop()
                    continue
                if self.proc or time.monotonic() < self.hold_until or self._busy():
                    continue
                if dac_closed():
                    async with self._lock:
                        if not self.proc and time.monotonic() >= self.hold_until and not self._busy() and dac_closed():
                            await self._start()
            except Exception as e:  # noqa: BLE001
                log.warning("DAC bekletici: %s", e)
