"""Bekleme modu: çalan her şey durur, ekran kısılır, bekleme ekranı gösterilir.

Girme: butonu 3 sn basılı tutma (input_devices) ya da /api/standby.
Çıkma: butona kısa basma, bekleme ekranına dokunma ya da /api/standby.
"""
import glob
import logging

import hub
import settings_store

log = logging.getLogger("standby")


def _backlight():
    paths = glob.glob("/sys/class/backlight/*")
    return paths[0] if paths else None


def _read_int(path):
    with open(path) as f:
        return int(f.read().strip())


class Standby:
    def __init__(self, radio):
        self.radio = radio
        self.active = False
        self.saved_brightness = None    # beklemeden önceki ekran parlaklığı (ham değer)
        self.sleep_timer = None         # main.py bağlar: beklemeye geçince zamanlayıcı iptal
        self.bt = None                  # main.py bağlar: beklemede telefon sesi de durur
        self.webapps = None             # main.py bağlar: beklemede YouTube vb. kapanır
        self.screen = None              # main.py bağlar: beklemeden çıkınca dokunma parlaklığı
        self.relay = None               # main.py bağlar: beklemede güç butonu serbest, çıkınca kilitli

    def state(self):
        return {"active": self.active}

    def _set_brightness_pct(self, pct):
        bl = _backlight()
        if not bl:
            return
        try:
            maximum = _read_int(f"{bl}/max_brightness")
            raw = max(1, round(maximum * pct / 100)) if pct > 0 else 0
            with open(f"{bl}/brightness", "w") as f:
                f.write(str(raw))
        except OSError as e:
            log.warning("parlaklık ayarlanamadı: %s", e)

    async def enter(self, source="api"):
        if self.active:
            return self.state()
        self.active = True
        if self.relay:
            self.relay.set(False)                   # beklemede CM5 güç butonu çalışsın (kapatmak için)
        log.info("beklemeye geçiliyor (%s)", source)
        hub.publish("standby", {"active": True, "source": source})
        if self.sleep_timer and source != "sleep":
            self.sleep_timer.cancel()
        if self.webapps and self.webapps.current:
            try:
                await self.webapps.close()
            except Exception as e:  # noqa: BLE001
                log.warning("uygulama kapatılamadı: %s", e)
        if self.screen and self.screen.videos:
            self.screen.videos.stop()                       # ekran bekleme sayfasına geçince video durur
        if getattr(self, "tv_player", None):
            await self.tv_player.stop()                     # TV'deki video da
        if self.bt:
            try:
                await self.bt.release_dac(pause_phone=True)
            except Exception as e:  # noqa: BLE001
                log.warning("Bluetooth durdurulamadı: %s", e)
        try:
            await self.radio.stop()                         # çalan her şey dursun
        except Exception as e:  # noqa: BLE001 - MPD sorunu beklemeyi engellemesin
            log.warning("radyo durdurulamadı: %s", e)
        bl = _backlight()
        if bl:
            try:
                self.saved_brightness = _read_int(f"{bl}/brightness")
            except OSError:
                self.saved_brightness = None
        self._set_brightness_pct(settings_store.get("screen")["standby_brightness"])
        if getattr(self, "display", None):
            await self.display.set_standby(True)               # TV'ye giden görüntü kesilir
        return self.state()

    async def exit(self, source="api"):
        if not self.active:
            return self.state()
        self.active = False
        if self.relay:
            self.relay.set(True)                    # kullanımda güç butonu kilitli
        log.info("beklemeden çıkılıyor (%s)", source)
        if getattr(self, "display", None):
            await self.display.set_standby(False)
        bl = _backlight()
        if self.screen:
            self.screen.apply()
        elif bl and self.saved_brightness is not None:
            try:
                with open(f"{bl}/brightness", "w") as f:
                    f.write(str(self.saved_brightness))
            except OSError as e:
                log.warning("parlaklık geri yüklenemedi: %s", e)
        hub.publish("standby", {"active": False, "source": source})
        return self.state()
