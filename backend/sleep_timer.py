"""Uyku zamanlayıcısı: süre dolunca ses yavaşça kısılır, radyo durur, sistem beklemeye geçer.

Kontrol panelinden sabit süreler (15/30/60/90 dk) ya da elle süre (5 dk – 4 sa). Son 10 saniyede ekranda geri sayım
çıkar (app/sleep-warn.js; uygulama penceresinde webapps.SLEEP_JS): İptal / 15 dk daha.
Web radyo ekranındaki ay düğmesi her basışta süreyi değiştirir:
Kapalı -> 15 -> 30 -> 60 -> 90 dk -> Kapalı. Sayım backend'de tutulur (ekran yenilense de kaybolmaz).
"""
import asyncio
import logging
import time

import hub

log = logging.getLogger("sleep")

STEPS = [0, 15, 30, 60, 90]      # dakika (0 = kapalı)
FADE_OUT_MS = 10000              # süre dolunca ses bu kadar sürede kısılır


class SleepTimer:
    def __init__(self, radio, standby):
        self.radio = radio
        self.standby = standby
        self.minutes = 0
        self.ends_at = None          # epoch sn
        self._task = None

    def state(self):
        return {"minutes": self.minutes, "ends_at": self.ends_at,
                "remaining_s": max(0, round(self.ends_at - time.time())) if self.ends_at else 0}

    def _publish(self):
        hub.publish("sleep", self.state())

    def set(self, minutes):
        if self._task and not self._task.done():
            self._task.cancel()
        self._task = None
        self.minutes = max(0, min(600, int(minutes))) if minutes and minutes > 0 else 0
        self.ends_at = time.time() + self.minutes * 60 if self.minutes else None
        if self.minutes:
            self._task = asyncio.create_task(self._run())
            log.info("uyku zamanlayıcısı: %d dk", self.minutes)
        self._publish()
        return self.state()

    def cycle(self):
        """Bir sonraki süreye geç (ay düğmesi)."""
        i = STEPS.index(self.minutes) if self.minutes in STEPS else 0
        return self.set(STEPS[(i + 1) % len(STEPS)])

    def cancel(self):
        if self.minutes:
            self.set(0)

    async def _run(self):
        await asyncio.sleep(max(0, self.ends_at - time.time()))
        log.info("uyku zamanı: ses kısılıyor, her şey durduruluyor, beklemeye geçiliyor")
        # 1) sesi yavaşça sıfıra indir: DAC'ın ses ayarı, çalan ne varsa (radyo, müzik, telefon, YouTube, Spotify...)
        before = None
        try:
            before = await self.radio.fade_out(FADE_OUT_MS)
        except Exception as e:  # noqa: BLE001
            log.warning("ses kısılamadı: %s", e)
        self.minutes, self.ends_at, self._task = 0, None, None
        self._publish()
        # 2) her şeyi durdur: bekleme modu uygulama penceresini kapatır, telefonu duraklatır, radyo/müzik/videoyu durdurur
        try:
            await self.standby.enter(source="sleep")
        finally:
            # 3) ses seviyesini ancak her şey durduktan sonra geri al (arada tam seste duyulmasın)
            if before is not None:
                self.radio.restore_volume(before)
