"""Ağ izleyici: Ethernet kablosu takıldı / çıkarıldı, Wi-Fi bağlandı / koptu, internet kesildi / geri geldi.

Ekrandaki animasyonlu kartlar için (frontend/src/app/connect-anim.js): durum DEĞİŞİNCE hub "net_event" yayınlanır
({kind: "eth" | "wifi" | "internet", up: bool, name}). Açılıştaki ilk durum yayınlanmaz.
Kablo ve Wi-Fi 5 sn'de bir /sys'ten okunur (süreç başlatmaz); Wi-Fi adı yalnız değişince nmcli ile alınır.
İnternet 10 sn'de bir (bağlantı değişince hemen) iki ayrı sunucuya kısa TCP bağlantısıyla yoklanır; kesildi demeden önce
iki ardışık başarısızlık beklenir (anlık takılma kart göstermesin).
"""
import asyncio
import logging
import socket
import subprocess

import hub

log = logging.getLogger("netwatch")

PROBES = [("1.1.1.1", 53), ("8.8.8.8", 53), ("9.9.9.9", 53)]


def _read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return ""


def _eth_up():
    return _read("/sys/class/net/eth0/carrier") == "1"


def _wifi_up():
    return _read("/sys/class/net/wlan0/operstate") == "up"


def _ssid():
    try:
        out = subprocess.run(["nmcli", "-t", "-f", "GENERAL.CONNECTION", "dev", "show", "wlan0"],
                             capture_output=True, text=True, timeout=5).stdout
        return out.split(":", 1)[1].strip() if ":" in out else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _online():
    for host, port in PROBES:
        try:
            with socket.create_connection((host, port), timeout=2.5):
                return True
        except OSError:
            continue
    return False


class NetWatch:
    def __init__(self):
        self.eth = None
        self.wifi = None
        self.ssid = ""
        self.internet = None

    def state(self):
        return {"eth": self.eth, "wifi": self.wifi, "ssid": self.ssid, "internet": self.internet}

    async def run(self):
        self.eth, self.wifi = _eth_up(), _wifi_up()
        self.ssid = await asyncio.to_thread(_ssid) if self.wifi else ""
        self.internet = await asyncio.to_thread(_online)
        fails, tick = 0, 0
        while True:
            await asyncio.sleep(5)
            tick += 1
            changed = False
            eth = _eth_up()
            if eth != self.eth:
                self.eth, changed = eth, True
                hub.publish("net_event", {"kind": "eth", "up": eth})
                log.info("ağ kablosu %s", "takıldı" if eth else "çıkarıldı")
            wifi = _wifi_up()
            if wifi != self.wifi:
                self.wifi, changed = wifi, True
                old = self.ssid
                self.ssid = await asyncio.to_thread(_ssid) if wifi else ""
                hub.publish("net_event", {"kind": "wifi", "up": wifi, "name": self.ssid or old})
                log.info("Wi-Fi %s (%s)", "bağlandı" if wifi else "koptu", self.ssid or old)
            if changed or tick % 2 == 0:                     # 10 sn'de bir (bağlantı değişince hemen)
                if changed:
                    await asyncio.sleep(3)                   # yeni bağlantı adres alsın
                ok = await asyncio.to_thread(_online)
                if ok:
                    fails = 0
                    if self.internet is False:
                        self.internet = True
                        hub.publish("net_event", {"kind": "internet", "up": True})
                        log.info("internet geri geldi")
                    self.internet = True
                else:
                    fails += 1
                    if fails >= 2 and self.internet:
                        self.internet = False
                        hub.publish("net_event", {"kind": "internet", "up": False})
                        log.info("internet kesildi")
