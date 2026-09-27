"""Güç butonu kilidi: GPIO 6'daki röle, CM5 güç butonunun hattını keser.

  sistem açık, normal kullanım  -> röle ENERJİLİ  -> buton çalışmaz (yanlışlıkla kapanmasın)
  bekleme ekranı                -> röle bırakılır -> buton çalışır (basınca sistem düzgünce kapanır)
  sistem kapalı                 -> GPIO'da gerilim yok -> röle bırakılmış -> buton çalışır (basınca açılır)

Sistem ekrandan / API ile kapatılırken ya da yeniden başlatılırken röle önce bırakılır.
Ayarlar data/settings.json "relay": gpio numarası, etkin seviye (röle modülü "yüksek seviye tetiklemeli" ise
active_high=True). Bağlantı: GPIO 6 = fiziksel pin 31.
"""
import logging
import sys

import settings_store

log = logging.getLogger("relay")

try:
    import gpiod
except ImportError:                                     # sistemin python3-libgpiod paketi (venv'de derlenemiyor)
    sys.path.append("/usr/lib/python3/dist-packages")
    try:
        import gpiod
    except ImportError:
        gpiod = None

CHIP = "/dev/gpiochip0"


class PowerButtonRelay:
    def __init__(self):
        self.request = None
        self.engaged = None             # True: röle enerjili (buton kilitli)
        self.gpio = None

    @property
    def cfg(self):
        return settings_store.get("relay")

    def _open(self):
        if self.request or gpiod is None:
            return self.request is not None
        cfg = self.cfg
        if not cfg.get("enabled", True):
            return False
        from gpiod.line import Direction, Value
        self.gpio = int(cfg.get("gpio", 6))
        try:
            self.request = gpiod.request_lines(
                CHIP, consumer="mediahub-relay",
                config={self.gpio: gpiod.LineSettings(direction=Direction.OUTPUT,
                                                      output_value=self._value(False))})
            log.info("güç butonu rölesi hazır (GPIO %d)", self.gpio)
        except OSError as e:
            log.warning("GPIO %s açılamadı: %s", self.gpio, e)
            self.request = None
        return self.request is not None

    def _value(self, engaged):
        from gpiod.line import Value
        high = engaged if self.cfg.get("active_high", True) else not engaged
        return Value.ACTIVE if high else Value.INACTIVE

    def set(self, engaged):
        """engaged=True: röle enerjili -> güç butonu kilitli."""
        if not self._open():
            return
        if self.engaged == engaged:
            return
        try:
            self.request.set_value(self.gpio, self._value(engaged))
            self.engaged = engaged
            log.info("güç butonu %s", "kilitli (röle enerjili)" if engaged else "serbest (röle bırakıldı)")
        except OSError as e:
            log.warning("röle ayarlanamadı: %s", e)

    def state(self):
        return {"available": self.request is not None, "gpio": self.gpio, "engaged": self.engaged,
                "active_high": self.cfg.get("active_high", True)}

    def close(self):
        """Backend kapanırken: röleyi bırak (buton çalışsın) ve hattı serbest bırak."""
        self.set(False)
        if self.request:
            try:
                self.request.release()
            except OSError:
                pass
            self.request = None
