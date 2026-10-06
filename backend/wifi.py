"""WiFi yönetimi: NetworkManager (nmcli) üzerinden tarama, bağlanma, IP ayarı (DHCP / sabit)."""
import ipaddress
import os
import re
import subprocess

IFACE = "wlan0"


class WifiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def _nmcli(*args, timeout=15, check=True):
    try:
        p = subprocess.run(["nmcli", *args], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise WifiError("İşlem zaman aşımına uğradı", 504)
    if check and p.returncode != 0:
        err = (p.stderr or p.stdout).strip()
        if re.search(r"not authori[sz]ed|insufficient privileges|permission denied", err, re.I):
            raise WifiError("Ağ ayarlarını değiştirme yetkisi yok (polkit izni gerekli)", 403)
        if re.search(r"secrets were required|802-1x|psk|password", err, re.I):
            raise WifiError("Şifre yanlış ya da eksik", 401)
        if re.search(r"no network with ssid", err, re.I):
            raise WifiError("Ağ bulunamadı", 404)
        raise WifiError(err.splitlines()[-1] if err else "nmcli hatası", 500)
    return p.stdout


def _split(line):
    """nmcli -t satırını ':' ile böler (\\: ve \\\\ kaçışlarını çözer)."""
    parts, cur, esc = [], "", False
    for ch in line:
        if esc:
            cur += ch
            esc = False
        elif ch == "\\":
            esc = True
        elif ch == ":":
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return parts


def _rows(out):
    return [_split(line) for line in out.splitlines() if line.strip()]


# ------------------------------------------------------------------ okuma
def _radio_enabled():
    return _nmcli("-t", "-f", "WIFI", "radio").strip() == "enabled"


def _active_connection():
    for dev, typ, state, conn in _rows(_nmcli("-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device")):
        if dev == IFACE:
            return conn if state.startswith("connected") and conn and conn != "--" else None
    return None


def _saved_wifi():
    """Kayıtlı WiFi bağlantıları: {ssid: bağlantı_adı}"""
    saved = {}
    for name, typ in _rows(_nmcli("-t", "-f", "NAME,TYPE", "connection", "show")):
        if typ == "802-11-wireless":
            ssid = _nmcli("-g", "802-11-wireless.ssid", "connection", "show", name, check=False).strip()
            saved[ssid or name] = name
    return saved


def status():
    enabled = _radio_enabled()
    conn = _active_connection() if enabled else None
    result = {"enabled": enabled, "connected": bool(conn), "connection": conn,
              "ssid": None, "signal": None, "rate": None, "security": None,
              "ip": None, "prefix": None, "gateway": None, "dns": [], "method": None,
              "band": None, "channel": None, "link_mbps": None}
    if not conn:
        return result

    for active, ssid, signal, rate, security in _rows(
            _nmcli("-t", "-f", "ACTIVE,SSID,SIGNAL,RATE,SECURITY", "device", "wifi", "list", "--rescan", "no")):
        if active == "yes":
            result.update(ssid=ssid, signal=int(signal or 0), rate=rate, security=security or None)
            break

    for key, val in (_split(l) for l in _nmcli("-t", "-f", "IP4.ADDRESS,IP4.GATEWAY,IP4.DNS",
                                                "device", "show", IFACE).splitlines() if l):
        if key.startswith("IP4.ADDRESS") and not result["ip"]:
            ip, _, prefix = val.partition("/")
            result["ip"], result["prefix"] = ip, int(prefix or 24)
        elif key == "IP4.GATEWAY":
            result["gateway"] = val or None
        elif key.startswith("IP4.DNS"):
            result["dns"].append(val)

    method = _nmcli("-g", "ipv4.method", "connection", "show", conn, check=False).strip()
    result["method"] = "manual" if method == "manual" else "auto"
    # bant (2.4 / 5 GHz), kanal ve gerçek bağlantı hızı: iw'den
    try:
        out = subprocess.run(["iw", "dev", IFACE, "link"], capture_output=True, text=True, timeout=3).stdout
        freq = re.search(r"^\s*freq: (\d+)", out, re.M)
        if freq:
            f = int(freq.group(1))
            result["band"] = "5 GHz" if f > 4000 else "2.4 GHz"
            result["channel"] = (f - 5000) // 5 if f > 4000 else 14 if f == 2484 else (f - 2407) // 5
        tx = re.search(r"^\s*tx bitrate: ([\d.]+) MBit/s", out, re.M)
        if tx:
            result["link_mbps"] = round(float(tx.group(1)))
    except (OSError, subprocess.TimeoutExpired, ValueError):
        pass
    return result


def status_with_ethernet():
    result = status()
    result["ethernet"] = ethernet()
    return result


def _iw_unescape(text):
    """iw, ASCII dışı SSID karakterlerini \\xNN olarak yazar (ör. Kal\\xc4\\xb1psan -> Kalıpsan)."""
    raw = re.sub(r"\\x([0-9a-fA-F]{2})", lambda m: chr(int(m.group(1), 16)), text)
    try:
        return raw.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


def ethernet(iface="eth0"):
    """Kablolu bağlantı: kablo takılı mı, IP, hız (sysfs + tek 'ip' çağrısı; hafif)."""
    base = f"/sys/class/net/{iface}"
    result = {"present": os.path.isdir(base), "cable": False, "connected": False, "ip": None, "speed": None,
              "mac": None, "gateway": None}
    if not result["present"]:
        return result
    try:
        result["mac"] = open(f"{base}/address").read().strip().upper()
    except OSError:
        pass
    try:
        result["cable"] = open(f"{base}/carrier").read().strip() == "1"
    except OSError:
        pass                                    # arayüz kapalıyken carrier okunamaz
    if result["cable"]:
        try:
            speed = int(open(f"{base}/speed").read().strip())
            result["speed"] = f"{speed // 1000} Gb/s" if speed >= 1000 else f"{speed} Mb/s" if speed > 0 else None
        except (OSError, ValueError):
            pass
        try:
            out = subprocess.run(["ip", "-4", "-o", "addr", "show", iface], capture_output=True, text=True, timeout=3).stdout
            m = re.search(r"inet (\d+\.\d+\.\d+\.\d+)", out)
            if m:
                result.update(connected=True, ip=m.group(1))
                gw = subprocess.run(["ip", "-4", "route", "show", "default", "dev", iface], capture_output=True, text=True, timeout=3).stdout
                g = re.search(r"default via (\d+\.\d+\.\d+\.\d+)", gw)
                result["gateway"] = g.group(1) if g else None
        except (OSError, subprocess.TimeoutExpired):
            pass
    return result


def summary():
    """Ana sayfa için hafif durum: tek nmcli + tek iw çağrısı (sık sorgulanabilir) + kablolu bağlantı."""
    enabled = _radio_enabled()
    result = {"enabled": enabled, "connected": False, "ssid": None, "dbm": None, "band": None,
              "ethernet": ethernet()}
    if not enabled:
        return result
    try:
        out = subprocess.run(["iw", "dev", IFACE, "link"], capture_output=True, text=True, timeout=3).stdout
    except (OSError, subprocess.TimeoutExpired):
        return result
    ssid = re.search(r"^\s*SSID: (.*)$", out, re.M)
    dbm = re.search(r"^\s*signal: (-?\d+) dBm", out, re.M)
    freq = re.search(r"^\s*freq: (\d+)", out, re.M)
    if ssid:
        result.update(connected=True, ssid=_iw_unescape(ssid.group(1)),
                      dbm=int(dbm.group(1)) if dbm else None,
                      band=("5 GHz" if int(freq.group(1)) > 4000 else "2.4 GHz") if freq else None)
    return result


def networks(rescan=False):
    """Çevredeki ağlar (SSID başına en güçlü sinyal). Tarama izni yoksa son tarama sonucu döner."""
    scanned = True
    if rescan:
        try:
            _nmcli("device", "wifi", "rescan", "ifname", IFACE, timeout=20)
        except WifiError:
            scanned = False
    saved = _saved_wifi()
    found = {}
    for in_use, ssid, signal, security in _rows(
            _nmcli("-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "no")):
        if not ssid:
            continue  # gizli ağlar
        n = found.setdefault(ssid, {"ssid": ssid, "signal": 0, "secured": False,
                                     "connected": False, "saved": ssid in saved})
        n["signal"] = max(n["signal"], int(signal or 0))
        n["secured"] = n["secured"] or bool(security and security != "--")
        n["connected"] = n["connected"] or in_use == "*"
    items = sorted(found.values(), key=lambda n: (not n["connected"], -n["signal"]))
    return {"networks": items, "rescanned": rescan and scanned}


# ------------------------------------------------------------------ değiştirme
def set_enabled(on):
    _nmcli("radio", "wifi", "on" if on else "off")
    return status()


def connect(ssid, password=None, hidden=False):
    ssid = (ssid or "").strip()
    if not ssid:
        raise WifiError("Ağ adı boş olamaz")
    saved = _saved_wifi()
    if ssid in saved and not password:
        _nmcli("--wait", "30", "connection", "up", "id", saved[ssid], timeout=40)
    else:
        if ssid in saved:
            # Şifre değişmiş olabilir: eski kaydı silip yeniden oluştur
            _nmcli("connection", "delete", "id", saved[ssid], check=False)
        args = ["--wait", "30", "device", "wifi", "connect", ssid, "ifname", IFACE]
        if password:
            args += ["password", password]
        if hidden:
            args += ["hidden", "yes"]
        _nmcli(*args, timeout=40)
    return status()


def disconnect():
    _nmcli("device", "disconnect", IFACE)
    return status()


def set_ip(mode, address=None, prefix=24, gateway=None, dns=None):
    conn = _active_connection()
    if not conn:
        raise WifiError("Önce bir WiFi ağına bağlanın")

    if mode == "auto":
        _nmcli("connection", "modify", conn, "ipv4.method", "auto",
               "ipv4.addresses", "", "ipv4.gateway", "", "ipv4.dns", "")
    elif mode == "manual":
        try:
            iface = ipaddress.IPv4Interface(f"{address}/{int(prefix)}")
            gw = ipaddress.IPv4Address(gateway)
            dns_list = [str(ipaddress.IPv4Address(d)) for d in (dns or []) if str(d).strip()]
        except (ValueError, TypeError):
            raise WifiError("IP, maske, ağ geçidi veya DNS geçersiz")
        if gw not in iface.network:
            raise WifiError(f"Ağ geçidi {gw}, {iface.network} ağında değil")
        if iface.ip in (iface.network.network_address, iface.network.broadcast_address) or iface.ip == gw:
            raise WifiError("Bu IP adresi kullanılamaz")
        _nmcli("connection", "modify", conn, "ipv4.method", "manual",
               "ipv4.addresses", str(iface), "ipv4.gateway", str(gw),
               "ipv4.dns", " ".join(dns_list or [str(gw)]))
    else:
        raise WifiError("mode 'auto' ya da 'manual' olmalı")

    # Yeni ayarların geçerli olması için bağlantıyı yeniden kur (birkaç saniye kopar)
    _nmcli("--wait", "30", "connection", "up", conn, timeout=40)
    return status()
