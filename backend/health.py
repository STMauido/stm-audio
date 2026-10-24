"""Donanım sağlığı: sorun görülünce bildirim paneline (zil) uyarı düşer (backend/notifications.py, kind "warning").

Dakikada bir bakılır:
  disk-full:<ad>  takılı disk ya da dahili hafıza dolmak üzere (boş yer < %5 ya da < 500 MB; dahili hafızada < 2 GB)
  disk-ro:<ad>    SSD salt okunur bağlanmış (dosya sistemi hata görünce çekirdek böyle bağlar)
  disk-io         çekirdek kayıtlarında yeni disk okuma / yazma hataları (dmesg)
  cpu-hot         işlemci üç ölçüm üst üste 80 °C ve üstünde
  power-low       besleme gerilimi düşük (vcgencmd get_throttled)
  net-down        üç dakikadır internet yok

Geçici durumlar (disk doluluğu, salt okunur, internet) düzelince bildirim kendiliğinden kalkar; olay türündekiler
(sıcaklık, gerilim, disk hatası) kalır ki kullanıcı sonradan görebilsin — aynı olay saatte bir kereden sık yazılmaz.
Bildirim metni Türkçe saklanır; ekranda çevrilebilsin diye kalıp ("tkey") ve değerleri ("targs") de eklenir.
"""
import asyncio
import logging
import os
import re
import socket
import subprocess
import time

import notifications
import system_info
from storage import mounted

log = logging.getLogger("health")

EVERY_S = 60
HOT_C = 80.0
IO_RE = re.compile(r"I/O error|failed command|exception Emask|hard resetting link|Medium Error|EXT4-fs error|exFAT-fs \(\w+\): error", re.I)
# disk çalışırken koptu (kablo / besleme): her kopma bir "disable device" satırı bırakır
DROP_LINE_RE = re.compile(r"ata\d+\.\d+: disable device", re.I)
REPEAT_S = 3600


def _free(path):
    st = os.statvfs(path)
    return st.f_bavail * st.f_frsize, st.f_blocks * st.f_frsize


def _online():
    for host, port in (("1.1.1.1", 443), ("8.8.8.8", 53)):
        try:
            socket.create_connection((host, port), timeout=3).close()
            return True
        except OSError:
            pass
    return False


def _io_errors():
    """(hata satırı sayısı, SATA diskin çalışırken kopma sayısı) — açılıştan beri, çekirdek kayıtlarından."""
    try:
        out = subprocess.run(["dmesg"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None, None
    lines = out.splitlines()
    return sum(1 for line in lines if IO_RE.search(line)), sum(1 for line in lines if DROP_LINE_RE.search(line))


class Health:
    def __init__(self):
        self.active = set()              # şu an açık duran geçici uyarı anahtarları
        self.last = {}                   # olay anahtarı -> son bildirim anı
        self.hot = 0
        self.offline = 0
        self.io_seen = None
        self.drops_seen = None
        self.status = {}

    def _warn(self, key, tkey, targs, body, action):
        title = tkey
        for k, v in targs.items():
            title = title.replace("{" + k + "}", str(v))
        notifications.add("warning", title, body, key=key, action=action, extra={"tkey": tkey, "targs": targs})
        log.warning("sağlık uyarısı: %s", title)

    def _state(self, key, on, tkey, targs, body, action):
        """Geçici durum: başlayınca bildir, bitince bildirimi kaldır."""
        if on and key not in self.active:
            self.active.add(key)
            self._warn(key, tkey, targs, body, action)
        elif not on and key in self.active:
            self.active.discard(key)
            notifications.remove_key(key)

    def _event(self, key, tkey, targs, body, action):
        """Olay: bildir, ama aynısını saatte bir kereden sık değil."""
        if time.monotonic() - self.last.get(key, -REPEAT_S) >= REPEAT_S:
            self.last[key] = time.monotonic()
            self._warn(key, tkey, targs, body, action)

    def check(self):
        # ---- diskler
        seen, rows = set(), []
        disks = [("Dahili hafıza", "/", "internal", False)]
        disks += [(n, v["path"], v.get("kind"), v.get("readonly")) for n, v in mounted().items() if not str(v.get("dev", "")).startswith("/dev/sr")]
        for name, path, kind, ro in disks:
            try:
                free, size = _free(path)
            except OSError:
                continue
            if not size:
                continue
            low = free < 2 * 1024 ** 3 if kind == "internal" else (free < 0.05 * size or free < 500 * 1024 ** 2)
            # düzelme eşiği biraz yukarıda: sınırda gidip gelirken bildirim açılıp kapanmasın
            if ("disk-full:" + name) in self.active and not low:
                low = free < 3 * 1024 ** 3 if kind == "internal" else free < 0.07 * size
            rows.append({"name": name, "kind": kind, "free": free, "size": size, "readonly": bool(ro), "low": bool(low)})
            key = "disk-full:" + name
            seen.add(key)
            self._state(key, low and not ro, "{a} dolmak üzere", {"a": name},
                        "Boş yer: %.1f GB. Gereksiz dosyaları sil; yer kalmazsa CD kopyalama ve kayıt durur." % (free / 1024 ** 3), "storage")
            if kind in ("ssd", "disk"):
                key = "disk-ro:" + name
                seen.add(key)
                self._state(key, bool(ro), "{a} salt okunur bağlandı", {"a": name},
                            "Dosya sisteminde hata olabilir: diske yazılamıyor. Diski bilgisayarda denetle (onar) ya da yeniden biçimlendir.", "storage")
        for key in [k for k in self.active if k.startswith(("disk-full:", "disk-ro:")) and k not in seen]:
            self.active.discard(key)                 # disk çıkarıldı
            notifications.remove_key(key)
        # ---- disk hataları (çekirdek kayıtları)
        n, drops = _io_errors()
        if drops is not None:
            if self.drops_seen is not None and drops > self.drops_seen:
                self._event("disk-drop", "Disk bağlantısı koptu", {},
                            "SATA diski çalışırken bir an ayrılıp yeniden bağlandı; o sırada yazılan veriler kaybolmuş olabilir. "
                            "Disk kablosunu ve beslemeyi denetle.", "storage")
            self.drops_seen = drops
        if n is not None:
            if self.io_seen is not None and n >= self.io_seen + 3:
                self._event("disk-io", "Diskte okuma / yazma hataları görülüyor", {},
                            "Çekirdek kayıtlarında %d yeni hata var. Kablo ve beslemeyi denetle; sürerse diskteki dosyaları yedekle." % (n - self.io_seen), "storage")
            if self.io_seen is None or n >= self.io_seen + 3 or n < self.io_seen:
                self.io_seen = n
        # ---- sıcaklık + besleme
        try:
            temp = system_info.cpu_temp_c()
        except (OSError, ValueError):
            temp = None
        self.hot = self.hot + 1 if temp is not None and temp >= HOT_C else 0
        if self.hot == 3:
            self._event("cpu-hot", "İşlemci çok ısındı: {a} °C", {"a": round(temp)},
                        "Cihaz kendini korumak için yavaşlar. Havalandırmayı ve soğutucuyu denetle.", "system")
        thr = system_info.throttled() or {}
        if "undervoltage" in (thr.get("now") or []):
            self._event("power-low", "Besleme gerilimi düşük", {},
                        "Güç kaynağı ya da kablo yetersiz: ses takılabilir, diskler kopabilir. Daha güçlü bir besleme kullan.", "system")
        # ---- internet
        online = _online()
        self.offline = 0 if online else self.offline + 1
        self._state("net-down", self.offline >= 3, "İnternet bağlantısı yok", {},
                    "Web radyo, Spotify ve güncellemeler çalışmaz. Wi-Fi ya da kabloyu denetle.", "wifi")
        self.status = {"temp": temp, "online": online, "io_errors": n, "disk_drops": drops, "active": sorted(self.active), "at": time.time(),
                       "disks": rows, "undervoltage_now": "undervoltage" in (thr.get("now") or []),
                       "undervoltage_past": "undervoltage" in (thr.get("since_boot") or []),
                       "throttled_past": bool(set(thr.get("since_boot") or []) & {"throttled", "soft_temp_limit"})}

    async def fresh(self, max_age=30):
        """Cihaz Sağlığı sayfası için: son denetim eskiyse şimdi bir kez daha bak."""
        if not self.status or time.time() - self.status.get("at", 0) > max_age:
            try:
                await asyncio.to_thread(self.check)
            except Exception as e:  # noqa: BLE001
                log.warning("sağlık denetimi yapılamadı: %s", e)
        return self.status

    async def run(self):
        await asyncio.sleep(90)                      # açılış: diskler bağlansın, ağ gelsin
        while True:
            try:
                await asyncio.to_thread(self.check)
            except Exception as e:  # noqa: BLE001
                log.warning("sağlık denetimi yapılamadı: %s", e)
            await asyncio.sleep(EVERY_S)
