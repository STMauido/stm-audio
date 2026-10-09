"""DLNA / UPnP ses alıcısı (MediaRenderer): ağdaki telefon ya da bilgisayar bu cihaza şarkı gönderir.

Hazır bir servis (upmpdcli, gmediarender) yerine arka ucun içinde: şarkıyı MPD çalar, böylece ekolayzır, spektrum,
LED halka ve Müzik Çalar ekranı olduğu gibi çalışır; ek paket ve root gerekmez.

Parçalar:
  SSDP      UDP 239.255.255.250:1900 — cihazı ağda duyurur, aramalara (M-SEARCH) yanıt verir.
  HTTP      /dlna/desc.xml (cihaz tanımı), /dlna/scpd/<servis>.xml, /dlna/ctl/<servis> (SOAP komutları),
            /dlna/evt/<servis> (SUBSCRIBE / UNSUBSCRIBE — durum bildirimleri). FastAPI yönlendiricisi: router.
  Servisler AVTransport (çal / duraklat / ara), RenderingControl (ses), ConnectionManager (desteklenen biçimler).

Kumanda (BubbleUPnP, Windows "Cihaza yayınla"...) şarkının adresini (http://telefon/...) ve bilgisini (DIDL-Lite)
yollar; MPD o adresten çalar. Çalan adres music.DLNA_URIS'e yazılır: Müzik Çalar onu kendi şarkısı gibi gösterir.
Ayar: settings "dlna" {enabled, name}.
"""
import asyncio
import logging
import socket
import struct
import time
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

from fastapi import APIRouter, Request, Response

import hub
import music as music_mod
import settings_store

log = logging.getLogger("dlna")

SSDP_ADDR, SSDP_PORT = "239.255.255.250", 1900
SERVER = "Linux UPnP/1.0 STMaudio/1.0"
MAX_AGE = 1800
DEVICE_TYPE = "urn:schemas-upnp-org:device:MediaRenderer:1"
SERVICES = {"AVTransport": "urn:schemas-upnp-org:service:AVTransport:1",
            "RenderingControl": "urn:schemas-upnp-org:service:RenderingControl:1",
            "ConnectionManager": "urn:schemas-upnp-org:service:ConnectionManager:1"}
MIMES = ["audio/mpeg", "audio/mp3", "audio/flac", "audio/x-flac", "audio/wav", "audio/x-wav", "audio/wave", "audio/L16",
         "audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac", "audio/x-aac", "audio/aacp", "audio/ogg", "audio/x-ogg",
         "application/ogg", "audio/opus", "audio/aiff", "audio/x-aiff", "audio/x-ms-wma", "audio/x-ape", "audio/x-dsd",
         "audio/dsd", "audio/x-scpls", "audio/x-mpegurl"]
SINK = ",".join(["http-get:*:audio/mpeg:DLNA.ORG_PN=MP3", "http-get:*:audio/L16;rate=44100;channels=2:DLNA.ORG_PN=LPCM",
                 "http-get:*:audio/L16;rate=48000;channels=2:DLNA.ORG_PN=LPCM", "http-get:*:audio/mp4:DLNA.ORG_PN=AAC_ISO_320",
                 "http-get:*:audio/x-ms-wma:DLNA.ORG_PN=WMABASE"] + ["http-get:*:%s:*" % m for m in MIMES])

# ---------------------------------------------------------------- servis tanımları (SCPD)
# eylem -> [(argüman, yön, ilgili durum değişkeni)]
_AVT = {
    "SetAVTransportURI": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("CurrentURI", "in", "AVTransportURI"),
                          ("CurrentURIMetaData", "in", "AVTransportURIMetaData")],
    "SetNextAVTransportURI": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("NextURI", "in", "NextAVTransportURI"),
                              ("NextURIMetaData", "in", "NextAVTransportURIMetaData")],
    "GetMediaInfo": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("NrTracks", "out", "NumberOfTracks"),
                     ("MediaDuration", "out", "CurrentMediaDuration"), ("CurrentURI", "out", "AVTransportURI"),
                     ("CurrentURIMetaData", "out", "AVTransportURIMetaData"), ("NextURI", "out", "NextAVTransportURI"),
                     ("NextURIMetaData", "out", "NextAVTransportURIMetaData"), ("PlayMedium", "out", "PlaybackStorageMedium"),
                     ("RecordMedium", "out", "RecordStorageMedium"), ("WriteStatus", "out", "RecordMediumWriteStatus")],
    "GetTransportInfo": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("CurrentTransportState", "out", "TransportState"),
                         ("CurrentTransportStatus", "out", "TransportStatus"), ("CurrentSpeed", "out", "TransportPlaySpeed")],
    "GetPositionInfo": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Track", "out", "CurrentTrack"),
                        ("TrackDuration", "out", "CurrentTrackDuration"), ("TrackMetaData", "out", "CurrentTrackMetaData"),
                        ("TrackURI", "out", "CurrentTrackURI"), ("RelTime", "out", "RelativeTimePosition"),
                        ("AbsTime", "out", "AbsoluteTimePosition"), ("RelCount", "out", "RelativeCounterPosition"),
                        ("AbsCount", "out", "AbsoluteCounterPosition")],
    "GetDeviceCapabilities": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("PlayMedia", "out", "PossiblePlaybackStorageMedia"),
                              ("RecMedia", "out", "PossibleRecordStorageMedia"), ("RecQualityModes", "out", "PossibleRecordQualityModes")],
    "GetTransportSettings": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("PlayMode", "out", "CurrentPlayMode"),
                             ("RecQualityMode", "out", "CurrentRecordQualityMode")],
    "GetCurrentTransportActions": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Actions", "out", "CurrentTransportActions")],
    "Stop": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
    "Play": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Speed", "in", "TransportPlaySpeed")],
    "Pause": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
    "Seek": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Unit", "in", "A_ARG_TYPE_SeekMode"), ("Target", "in", "A_ARG_TYPE_SeekTarget")],
    "Next": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
    "Previous": [("InstanceID", "in", "A_ARG_TYPE_InstanceID")],
}
_AVT_VARS = [("TransportState", "string"), ("TransportStatus", "string"), ("PlaybackStorageMedium", "string"),
             ("RecordStorageMedium", "string"), ("PossiblePlaybackStorageMedia", "string"), ("PossibleRecordStorageMedia", "string"),
             ("CurrentPlayMode", "string"), ("TransportPlaySpeed", "string"), ("RecordMediumWriteStatus", "string"),
             ("CurrentRecordQualityMode", "string"), ("PossibleRecordQualityModes", "string"), ("NumberOfTracks", "ui4"),
             ("CurrentTrack", "ui4"), ("CurrentTrackDuration", "string"), ("CurrentMediaDuration", "string"),
             ("CurrentTrackMetaData", "string"), ("CurrentTrackURI", "string"), ("AVTransportURI", "string"),
             ("AVTransportURIMetaData", "string"), ("NextAVTransportURI", "string"), ("NextAVTransportURIMetaData", "string"),
             ("RelativeTimePosition", "string"), ("AbsoluteTimePosition", "string"), ("RelativeCounterPosition", "i4"),
             ("AbsoluteCounterPosition", "i4"), ("CurrentTransportActions", "string"), ("LastChange", "string", True),
             ("A_ARG_TYPE_SeekMode", "string"), ("A_ARG_TYPE_SeekTarget", "string"), ("A_ARG_TYPE_InstanceID", "ui4")]
_RCS = {
    "ListPresets": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("CurrentPresetNameList", "out", "PresetNameList")],
    "SelectPreset": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("PresetName", "in", "A_ARG_TYPE_PresetName")],
    "GetMute": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Channel", "in", "A_ARG_TYPE_Channel"), ("CurrentMute", "out", "Mute")],
    "SetMute": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Channel", "in", "A_ARG_TYPE_Channel"), ("DesiredMute", "in", "Mute")],
    "GetVolume": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Channel", "in", "A_ARG_TYPE_Channel"), ("CurrentVolume", "out", "Volume")],
    "SetVolume": [("InstanceID", "in", "A_ARG_TYPE_InstanceID"), ("Channel", "in", "A_ARG_TYPE_Channel"), ("DesiredVolume", "in", "Volume")],
}
_RCS_VARS = [("PresetNameList", "string"), ("LastChange", "string", True), ("Mute", "boolean"), ("Volume", "ui2"),
             ("A_ARG_TYPE_Channel", "string"), ("A_ARG_TYPE_InstanceID", "ui4"), ("A_ARG_TYPE_PresetName", "string")]
_CM = {
    "GetProtocolInfo": [("Source", "out", "SourceProtocolInfo"), ("Sink", "out", "SinkProtocolInfo")],
    "GetCurrentConnectionIDs": [("ConnectionIDs", "out", "CurrentConnectionIDs")],
    "GetCurrentConnectionInfo": [("ConnectionID", "in", "A_ARG_TYPE_ConnectionID"), ("RcsID", "out", "A_ARG_TYPE_RcsID"),
                                 ("AVTransportID", "out", "A_ARG_TYPE_AVTransportID"), ("ProtocolInfo", "out", "A_ARG_TYPE_ProtocolInfo"),
                                 ("PeerConnectionManager", "out", "A_ARG_TYPE_ConnectionManager"),
                                 ("PeerConnectionID", "out", "A_ARG_TYPE_ConnectionID"), ("Direction", "out", "A_ARG_TYPE_Direction"),
                                 ("Status", "out", "A_ARG_TYPE_ConnectionStatus")],
}
_CM_VARS = [("SourceProtocolInfo", "string", True), ("SinkProtocolInfo", "string", True), ("CurrentConnectionIDs", "string", True),
            ("A_ARG_TYPE_ConnectionStatus", "string"), ("A_ARG_TYPE_ConnectionManager", "string"), ("A_ARG_TYPE_Direction", "string"),
            ("A_ARG_TYPE_ProtocolInfo", "string"), ("A_ARG_TYPE_ConnectionID", "i4"), ("A_ARG_TYPE_AVTransportID", "i4"),
            ("A_ARG_TYPE_RcsID", "i4")]
_SCPD = {"AVTransport": (_AVT, _AVT_VARS), "RenderingControl": (_RCS, _RCS_VARS), "ConnectionManager": (_CM, _CM_VARS)}


def _scpd(name):
    actions, variables = _SCPD[name]
    out = ['<?xml version="1.0" encoding="utf-8"?>', '<scpd xmlns="urn:schemas-upnp-org:service-1-0">',
           "<specVersion><major>1</major><minor>0</minor></specVersion>", "<actionList>"]
    for act, args in actions.items():
        out.append("<action><name>%s</name><argumentList>" % act)
        for arg, direction, var in args:
            out.append("<argument><name>%s</name><direction>%s</direction><relatedStateVariable>%s</relatedStateVariable></argument>"
                       % (arg, direction, var))
        out.append("</argumentList></action>")
    out.append("</actionList><serviceStateTable>")
    for v in variables:
        extra = ""
        if v[0] == "Volume":
            extra = "<allowedValueRange><minimum>0</minimum><maximum>100</maximum><step>1</step></allowedValueRange>"
        out.append('<stateVariable sendEvents="%s"><name>%s</name><dataType>%s</dataType>%s</stateVariable>'
                   % ("yes" if len(v) > 2 else "no", v[0], v[1], extra))
    out.append("</serviceStateTable></scpd>")
    return "".join(out)


class UpnpError(Exception):
    def __init__(self, code, text):
        super().__init__(text)
        self.code, self.text = code, text


def _hms(seconds):
    s = int(max(0, seconds or 0))
    return "%d:%02d:%02d" % (s // 3600, s % 3600 // 60, s % 60)


def _seconds(text):
    """"H:MM:SS(.fff)" -> saniye."""
    try:
        parts = [float(p) for p in (text or "").split(":")]
    except ValueError:
        return None
    while len(parts) < 3:
        parts.insert(0, 0.0)
    return parts[0] * 3600 + parts[1] * 60 + parts[2]


def _parse_didl(xml):
    """Kumandanın yolladığı şarkı bilgisi (DIDL-Lite): ad, sanatçı, albüm, kapak adresi, süre, biçim."""
    info = {"title": "", "artist": "", "album": "", "art": "", "duration": None, "mime": ""}
    if not xml:
        return info
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        return info

    def text(tag):
        el = root.find(".//{*}" + tag)
        return (el.text or "").strip() if el is not None and el.text else ""
    info["title"] = text("title")
    info["artist"] = text("artist") or text("creator")
    info["album"] = text("album")
    info["art"] = text("albumArtURI")
    res = root.find(".//{*}res")
    if res is not None:
        info["duration"] = _seconds(res.get("duration"))
        proto = (res.get("protocolInfo") or "").split(":")
        if len(proto) > 2:
            info["mime"] = proto[2].split(";")[0]
    return info


_FORMATS = {"mpeg": "MP3", "mp3": "MP3", "flac": "FLAC", "x-flac": "FLAC", "wav": "WAV", "x-wav": "WAV", "wave": "WAV", "l16": "PCM",
            "mp4": "AAC", "x-m4a": "AAC", "m4a": "AAC", "aac": "AAC", "x-aac": "AAC", "aacp": "AAC", "ogg": "OGG", "x-ogg": "OGG",
            "opus": "OPUS", "aiff": "AIFF", "x-aiff": "AIFF", "x-ms-wma": "WMA", "x-ape": "APE", "x-dsd": "DSD", "dsd": "DSD"}


def _probe_file(uri):
    """Şarkının başından birkaç MB indirip gömülü etiketleri oku (bazı telefon uygulamaları kapak / sanatçı yollamıyor).
    Döner: {"art": (mime, bytes) | None, "title", "artist", "album"}."""
    import io
    out = {"art": None, "title": "", "artist": "", "album": ""}
    try:
        import mutagen
        req = urllib.request.Request(uri, headers={"Range": "bytes=0-4194303"})
        with urllib.request.urlopen(req, timeout=8) as r:
            data = r.read(4 * 1024 * 1024)
        f = mutagen.File(io.BytesIO(data))
    except Exception as e:  # noqa: BLE001
        log.info("DLNA etiketleri okunamadı: %s", e)
        return out
    if f is None:
        return out
    tags = f.tags or {}

    def first(*keys):
        for k in keys:
            v = tags.get(k) if hasattr(tags, "get") else None
            if v:
                v = v[0] if isinstance(v, list) else getattr(v, "text", [v])[0] if hasattr(v, "text") else v
                return str(v).strip()
        return ""
    try:
        out["title"] = first("TIT2", "title", "\xa9nam")
        out["artist"] = first("TPE1", "artist", "\xa9ART", "TPE2", "albumartist", "aART")
        out["album"] = first("TALB", "album", "\xa9alb")
        pics = getattr(f, "pictures", None) or []
        if pics:                                              # FLAC
            out["art"] = (pics[0].mime or "image/jpeg", pics[0].data)
        elif hasattr(tags, "getall") and tags.getall("APIC"):  # MP3 (ID3)
            p = tags.getall("APIC")[0]
            out["art"] = (p.mime or "image/jpeg", p.data)
        elif tags.get("covr"):                                # M4A
            c = tags["covr"][0]
            out["art"] = ("image/png" if getattr(c, "imageformat", 13) == 14 else "image/jpeg", bytes(c))
    except Exception as e:  # noqa: BLE001
        log.info("DLNA etiketleri çözülemedi: %s", e)
    return out


class Dlna:
    def __init__(self, radio, music, port=8000):
        self.radio, self.music, self.port = radio, music, port
        self.udn = "uuid:" + str(uuid.uuid5(uuid.NAMESPACE_DNS, "stm-audio-" + self._machine_id()))
        self.uri, self.meta_xml, self.meta = "", "", _parse_didl("")
        self.next_uri, self.next_meta_xml = "", ""
        self.state = "NO_MEDIA_PRESENT"          # STOPPED | PLAYING | PAUSED_PLAYBACK | TRANSITIONING | NO_MEDIA_PRESENT
        self.controller = None                   # son komutu yollayan kumandanın IP'si
        self.subs = {}                           # sid -> {url, service, seq, expires, fails}
        self.enabled, self.name = False, "STM.audio"
        self._transport = None                   # SSDP soketi
        self._tasks = []
        self._saved_modes = None                 # DLNA çalarken kapatılan tekrar / karışık / tek modları (bitince geri açılır)
        self._last_vol = None
        self._art = (None, None)                 # (adres, (mime, bytes) | None)
        self._probes = {}                        # adres -> gömülü etiketleri okuyan görev (kapak / sanatçı kumandadan gelmezse)
        self._loading_until = 0.0
        music.dlna = self
        radio.listeners.append(self._on_mpd)

    @staticmethod
    def _machine_id():
        try:
            with open("/etc/machine-id") as f:
                return f.read().strip()
        except OSError:
            return socket.gethostname()

    # ---------------------------------------------------------------- Müzik Çalar için
    def owns(self, file):
        return bool(file) and file in (self.uri, self.next_uri)

    def song(self, s):
        """MPD şarkısı -> Müzik Çalar şarkısı: adlar kumandanın yolladığı bilgiden gelir."""
        f = s.get("file", "")
        m = self.meta if f == self.uri else _parse_didl(self.next_meta_xml)
        e = self._probed(f)
        m = {**m, "artist": m["artist"] or e["artist"], "album": m["album"] or e["album"]}
        title = m["title"] or e["title"] or s.get("title") or s.get("name") or "DLNA"
        if isinstance(title, list):
            title = title[0]
        fmt = _FORMATS.get(m["mime"].split("/")[-1].lower(), "") if m["mime"] else ""
        return {"file": f, "pos": int(s["pos"]) if "pos" in s else None, "title": title, "artist": m["artist"] or s.get("artist") or "",
                "album": m["album"] or s.get("album") or "", "duration": music_mod._float(s.get("duration") or s.get("time")) or m["duration"],
                "format": fmt or "DLNA"}

    def _probed(self, uri):
        t = self._probes.get(uri)
        return t.result() if t and t.done() and not t.cancelled() and not t.exception() else {"art": None, "title": "", "artist": "", "album": ""}

    def _probe(self, uri):
        """Gömülü etiketleri arka planda oku; bitince ekranı yenile (sanatçı / albüm sonradan gelir)."""
        if not uri or uri in self._probes:
            return
        for old in [u for u in self._probes if not self.owns(u)]:
            self._probes.pop(old).cancel()

        async def run():
            info = await asyncio.to_thread(_probe_file, uri)
            return info
        task = self._probes[uri] = asyncio.ensure_future(run())

        def done(_t):
            if self.owns(uri) and getattr(self.music, "publish", None):
                asyncio.ensure_future(self.music.publish())
        task.add_done_callback(done)

    async def cover(self, file):
        """Kapak: kumandanın verdiği adresten (telefon / sunucu); vermediyse dosyaya gömülü resimden."""
        url = (self.meta if file == self.uri else _parse_didl(self.next_meta_xml))["art"]
        art = None
        if url:
            if self._art[0] == url:
                art = self._art[1]
            else:
                def fetch():
                    with urllib.request.urlopen(url, timeout=6) as r:
                        return r.headers.get_content_type() or "image/jpeg", r.read(4 * 1024 * 1024)
                try:
                    art = await asyncio.to_thread(fetch)
                except Exception as e:  # noqa: BLE001
                    log.info("DLNA kapağı alınamadı (%s): %s", url, e)
                self._art = (url, art)
        if not art:
            self._probe(file)
            task = self._probes.get(file)
            if task:
                try:
                    art = (await asyncio.wait_for(asyncio.shield(task), 10))["art"]
                except Exception:  # noqa: BLE001
                    art = None
        return art

    # ---------------------------------------------------------------- yaşam döngüsü
    async def run(self):
        await self.apply()
        while True:
            await asyncio.sleep(3600)

    async def apply(self):
        """Ayar değişti (ya da açılış): servisi başlat / durdur / adını değiştir."""
        cfg = settings_store.get("dlna")
        enabled, name = bool(cfg["enabled"]), (cfg["name"] or "").strip() or "STM.audio"
        if self.enabled and (not enabled or name != self.name):
            await self._stop_service()
        self.name = name
        if enabled and not self.enabled:
            await self._start_service()
        self.publish()

    async def _start_service(self):
        loop = asyncio.get_running_loop()
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            except (AttributeError, OSError):
                pass
            sock.bind(("", SSDP_PORT))
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 4)
            sock.setblocking(False)
            self._transport, _ = await loop.create_datagram_endpoint(lambda: _Ssdp(self), sock=sock)
        except OSError as e:
            log.warning("DLNA başlatılamadı (SSDP): %s", e)
            self._transport = None
            return
        self.enabled = True
        self._joined = set()
        self._tasks = [asyncio.create_task(self._announce_loop()), asyncio.create_task(self._volume_loop())]
        log.info("DLNA alıcısı açık: %s (%s)", self.name, self.udn)

    async def _stop_service(self):
        self.enabled = False
        for t in self._tasks:
            t.cancel()
        self._tasks = []
        if self.owns(self.radio.last_song.get("file")):
            try:
                await self.radio._mpd("stop")
            except Exception:  # noqa: BLE001
                pass
        self._notify_ssdp("ssdp:byebye")
        if self._transport:
            self._transport.close()
            self._transport = None
        self.subs.clear()
        self._forget()

    def _forget(self):
        self.uri = self.meta_xml = self.next_uri = self.next_meta_xml = ""
        self.meta = _parse_didl("")
        music_mod.DLNA_URIS.clear()
        self.state = "NO_MEDIA_PRESENT"

    # ---------------------------------------------------------------- SSDP
    def _ips(self):
        """Bu cihazın yerel IPv4 adresleri (Wi-Fi / kablolu)."""
        out = []
        try:
            import fcntl
            for _i, name in socket.if_nameindex():
                if name == "lo":
                    continue
                s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                try:
                    ip = socket.inet_ntoa(fcntl.ioctl(s.fileno(), 0x8915, struct.pack("256s", name[:15].encode()))[20:24])   # SIOCGIFADDR
                    out.append(ip)
                except OSError:
                    pass
                finally:
                    s.close()
        except Exception:  # noqa: BLE001
            pass
        return out

    def _ip_for(self, peer):
        """Karşı tarafın bize ulaşacağı adres (çok arayüzlü cihazda doğru olanı)."""
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect((peer, 9))
            return s.getsockname()[0]
        except OSError:
            ips = self._ips()
            return ips[0] if ips else "127.0.0.1"
        finally:
            s.close()

    def _join(self):
        """Çok noktaya yayın grubuna katıl; ağ sonradan gelirse / IP değişirse yeniden."""
        if not self._transport:
            return
        sock = self._transport.get_extra_info("socket")
        for ip in self._ips():
            if ip in self._joined:
                continue
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_ADD_MEMBERSHIP, socket.inet_aton(SSDP_ADDR) + socket.inet_aton(ip))
                self._joined.add(ip)
            except OSError as e:
                if e.errno == 98:                # zaten üye
                    self._joined.add(ip)

    def _targets(self):
        return ["upnp:rootdevice", self.udn, DEVICE_TYPE] + list(SERVICES.values())

    def _usn(self, nt):
        return self.udn if nt == self.udn else self.udn + "::" + nt

    def _notify_ssdp(self, nts):
        if not self._transport:
            return
        sock = self._transport.get_extra_info("socket")
        for ip in self._ips():
            try:
                sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(ip))
            except OSError:
                continue
            for nt in self._targets():
                lines = ["NOTIFY * HTTP/1.1", "HOST: %s:%d" % (SSDP_ADDR, SSDP_PORT), "NT: " + nt, "NTS: " + nts, "USN: " + self._usn(nt)]
                if nts == "ssdp:alive":
                    lines += ["CACHE-CONTROL: max-age=%d" % MAX_AGE, "LOCATION: http://%s:%d/dlna/desc.xml" % (ip, self.port), "SERVER: " + SERVER]
                try:
                    self._transport.sendto(("\r\n".join(lines) + "\r\n\r\n").encode(), (SSDP_ADDR, SSDP_PORT))
                except OSError:
                    pass

    async def _announce_loop(self):
        n = 0
        while True:
            self._join()
            self._notify_ssdp("ssdp:alive")
            n += 1
            await asyncio.sleep(3 if n < 3 else 120)     # açılışta birkaç kez, sonra iki dakikada bir
            self._expire_subs()

    def on_search(self, data, addr):
        """M-SEARCH (ağda cihaz arayan kumanda): bizi arıyorsa adresimizi yolla."""
        try:
            text = data.decode("utf-8", "replace")
        except Exception:  # noqa: BLE001
            return
        if not text.startswith("M-SEARCH"):
            return
        st = ""
        for line in text.split("\r\n")[1:]:
            k, _, v = line.partition(":")
            if k.strip().upper() == "ST":
                st = v.strip()
        targets = self._targets() if st == "ssdp:all" else [st] if st in self._targets() else []
        if not targets:
            return
        ip = self._ip_for(addr[0])
        for nt in targets:
            lines = ["HTTP/1.1 200 OK", "CACHE-CONTROL: max-age=%d" % MAX_AGE, "EXT:", "LOCATION: http://%s:%d/dlna/desc.xml" % (ip, self.port),
                     "SERVER: " + SERVER, "ST: " + nt, "USN: " + self._usn(nt), "DATE: " + time.strftime("%a, %d %b %Y %H:%M:%S GMT", time.gmtime())]
            try:
                self._transport.sendto(("\r\n".join(lines) + "\r\n\r\n").encode(), addr)
            except OSError:
                pass

    # ---------------------------------------------------------------- cihaz tanımı
    def description(self):
        services = "".join(
            "<service><serviceType>%s</serviceType><serviceId>urn:upnp-org:serviceId:%s</serviceId><SCPDURL>/dlna/scpd/%s.xml</SCPDURL>"
            "<controlURL>/dlna/ctl/%s</controlURL><eventSubURL>/dlna/evt/%s</eventSubURL></service>" % (st, n, n, n, n)
            for n, st in SERVICES.items())
        return ('<?xml version="1.0" encoding="utf-8"?><root xmlns="urn:schemas-upnp-org:device-1-0" xmlns:dlna="urn:schemas-dlna-org:device-1-0">'
                "<specVersion><major>1</major><minor>0</minor></specVersion><device><deviceType>%s</deviceType>"
                "<friendlyName>%s</friendlyName><manufacturer>STM.audio</manufacturer><manufacturerURL>https://github.com/STMauido</manufacturerURL>"
                "<modelDescription>STM.audio ağ müzik çalar</modelDescription><modelName>CM5 Media Hub</modelName><modelNumber>1</modelNumber>"
                "<UDN>%s</UDN><dlna:X_DLNADOC>DMR-1.50</dlna:X_DLNADOC><serviceList>%s</serviceList></device></root>"
                % (DEVICE_TYPE, escape(self.name), self.udn, services))

    # ---------------------------------------------------------------- durum
    def _mpd_state(self, status, song):
        if not self.uri:
            return "NO_MEDIA_PRESENT"
        if self.owns((song or {}).get("file")):
            st = (status or {}).get("state")
            if st == "play":
                return "PLAYING"
            if st == "pause":
                return "PAUSED_PLAYBACK"
        if time.monotonic() < self._loading_until:
            return "TRANSITIONING"
        return "STOPPED"

    async def _on_mpd(self, status, song):
        """MPD değişti: şarkı sıradakine geçtiyse / bittiyse / başka biri (radyo, müzik) devraldıysa durumu güncelle."""
        if not self.enabled:
            return
        f = (song or {}).get("file")
        changed = False
        if self.next_uri and f == self.next_uri:                 # sıradaki şarkıya geçildi
            self.uri, self.meta_xml, self.meta = self.next_uri, self.next_meta_xml, _parse_didl(self.next_meta_xml)
            self.next_uri = self.next_meta_xml = ""
            music_mod.DLNA_URIS.clear()
            music_mod.DLNA_URIS.add(self.uri)
            changed = True
        if (status or {}).get("state") == "play" and self.owns(f):
            self._loading_until = 0.0
        new = self._mpd_state(status, song)
        if new != self.state:
            self.state, changed = new, True
        if new in ("STOPPED", "NO_MEDIA_PRESENT") and self._saved_modes is not None and time.monotonic() >= self._loading_until:
            await self._restore_modes()
        if changed:
            self._event_avt()
            self.publish()

    async def _restore_modes(self):
        modes, self._saved_modes = self._saved_modes, None
        if not modes:
            return
        try:
            for k, v in modes.items():
                await self.radio._mpd(k, v)
        except Exception as e:  # noqa: BLE001
            log.info("çalma modları geri alınamadı: %s", e)

    def snapshot(self):
        cfg = settings_store.get("dlna")
        ips = self._ips()
        active = self.state in ("PLAYING", "PAUSED_PLAYBACK", "TRANSITIONING")
        return {"enabled": bool(cfg["enabled"]), "running": self.enabled, "name": self.name, "ip": ips[0] if ips else None,
                "state": self.state, "playing": self.state == "PLAYING", "controller": self.controller,
                "title": self.meta["title"] if active else None, "artist": self.meta["artist"] if active else None,
                "subscribers": len({s["url"].split("/")[2].split(":")[0] for s in self.subs.values()})}

    def publish(self):
        hub.publish("dlna", self.snapshot())

    # ---------------------------------------------------------------- çalma
    async def _load(self, uri):
        """Adresi MPD'ye yükle ve çal: radyo / müzik / telefon susar (son başlayan sesi alır)."""
        if self.radio.before_play:
            await self.radio.before_play()
        self.radio.release_for_music()
        self._loading_until = time.monotonic() + 15
        self.radio.slow_until = time.monotonic() + 20
        status = await self.radio._mpd("status")
        if self._saved_modes is None:
            # tek şarkılık kuyruk: "tekrar" açıksa şarkı sonsuza dek döner — DLNA çalarken kapat, bitince geri aç
            self._saved_modes = {k: status.get(k, "0") for k in ("repeat", "random", "single") if status.get(k, "0") not in ("0", None)}
        music_mod.DLNA_URIS.clear()
        music_mod.DLNA_URIS.add(uri)

        async def run(c):
            for k in ("repeat", "random", "single"):
                await getattr(c, k)(0)
            await c.clear()
            await c.add(uri)
            await c.play(0)
        await self.radio._locked(run)

    async def _queue_next(self):
        """Sıradaki şarkıyı kuyruğa ekle: MPD şarkı bitince kesintisiz geçer."""
        if not self.next_uri or not self.owns(self.radio.last_song.get("file")):
            return
        music_mod.DLNA_URIS.add(self.next_uri)

        async def run(c):
            items = await c.playlistinfo()
            for it in items[1:]:
                await c.deleteid(it["id"])
            await c.add(self.next_uri)
        try:
            await self.radio._locked(run)
        except Exception as e:  # noqa: BLE001
            log.info("sıradaki şarkı eklenemedi: %s", e)

    # ---------------------------------------------------------------- SOAP eylemleri
    async def action(self, service, name, args, peer):
        if peer:
            self.controller = peer
        if service == "ConnectionManager":
            if name == "GetProtocolInfo":
                return {"Source": "", "Sink": SINK}
            if name == "GetCurrentConnectionIDs":
                return {"ConnectionIDs": "0"}
            if name == "GetCurrentConnectionInfo":
                return {"RcsID": "0", "AVTransportID": "0", "ProtocolInfo": "", "PeerConnectionManager": "", "PeerConnectionID": "-1",
                        "Direction": "Input", "Status": "OK"}
        elif service == "RenderingControl":
            if name == "GetVolume":
                return {"CurrentVolume": str(await self._volume())}
            if name == "SetVolume":
                try:
                    v = int(float(args.get("DesiredVolume", "")))
                except ValueError:
                    raise UpnpError(402, "Invalid Args")
                await self.radio.set_volume(v, source="dlna")
                return {}
            if name == "GetMute":
                return {"CurrentMute": "1" if self.radio.muted else "0"}
            if name == "SetMute":
                want = str(args.get("DesiredMute", "0")).lower() in ("1", "true", "yes")
                if want != bool(self.radio.muted):
                    await self.radio.toggle_mute(source="dlna")
                return {}
            if name == "ListPresets":
                return {"CurrentPresetNameList": "FactoryDefaults"}
            if name == "SelectPreset":
                return {}
        elif service == "AVTransport":
            return await self._avt(name, args)
        raise UpnpError(401, "Invalid Action")

    async def _volume(self):
        v = self.radio.volume_target
        if v is None:
            v = await self.radio._current_volume()
        return int(v or 0)

    async def _avt(self, name, a):
        if name == "SetAVTransportURI":
            uri = (a.get("CurrentURI") or "").strip()
            if not uri:
                if self.owns(self.radio.last_song.get("file")):
                    await self.radio._mpd("stop")
                self._forget()
                self._event_avt()
                self.publish()
                return {}
            was_playing = self.state in ("PLAYING", "TRANSITIONING")
            self.uri, self.meta_xml, self.meta = uri, a.get("CurrentURIMetaData") or "", _parse_didl(a.get("CurrentURIMetaData") or "")
            self.next_uri = self.next_meta_xml = ""
            self._art = (None, None)
            log.info("DLNA: %s — %s (%s)", self.meta["artist"], self.meta["title"], uri[:120])
            if not (self.meta["art"] and self.meta["artist"]):
                self._probe(uri)
            if was_playing:                       # çalarken yeni şarkı gelirse hemen ona geçilir
                await self._load(uri)
                self.state = "TRANSITIONING"
            else:
                self.state = "STOPPED"
            self._event_avt()
            self.publish()
            return {}
        if name == "SetNextAVTransportURI":
            self.next_uri, self.next_meta_xml = (a.get("NextURI") or "").strip(), a.get("NextURIMetaData") or ""
            self._probe(self.next_uri)
            await self._queue_next()
            self._event_avt()
            return {}
        if name == "Play":
            if not self.uri:
                raise UpnpError(716, "Resource not found")
            song, status = self.radio.last_song, self.radio.last_status
            if self.owns(song.get("file")) and status.get("state") == "pause":
                await self.radio._mpd("pause", 0)
            elif not (self.owns(song.get("file")) and status.get("state") == "play"):
                await self._load(self.uri)
                await self._queue_next()
                self.state = "TRANSITIONING"
                self._event_avt()
            return {}
        if name == "Pause":
            if self.owns(self.radio.last_song.get("file")) and self.radio.last_status.get("state") == "play":
                await self.radio._mpd("pause", 1)
            return {}
        if name == "Stop":
            self._loading_until = 0.0
            if self.owns(self.radio.last_song.get("file")):
                await self.radio._mpd("stop")
            elif self.state != "STOPPED" and self.uri:
                self.state = "STOPPED"
                self._event_avt()
            return {}
        if name == "Seek":
            unit, target = a.get("Unit", ""), a.get("Target", "")
            if unit not in ("REL_TIME", "ABS_TIME"):
                raise UpnpError(710, "Seek mode not supported")
            pos = _seconds(target)
            if pos is None:
                raise UpnpError(711, "Illegal seek target")
            if self.owns(self.radio.last_song.get("file")):
                await self.radio._mpd("seekcur", str(pos))
            return {}
        if name in ("Next", "Previous"):
            if name == "Next" and self.next_uri and self.owns(self.radio.last_song.get("file")):
                await self.radio._mpd("next")
                return {}
            raise UpnpError(701, "Transition not available")
        if name == "GetTransportInfo":
            return {"CurrentTransportState": self.state, "CurrentTransportStatus": "OK", "CurrentSpeed": "1"}
        if name == "GetPositionInfo":
            elapsed, duration = await self._position()
            return {"Track": "1" if self.uri else "0", "TrackDuration": _hms(duration), "TrackMetaData": self.meta_xml or "NOT_IMPLEMENTED",
                    "TrackURI": self.uri, "RelTime": _hms(elapsed), "AbsTime": _hms(elapsed), "RelCount": "2147483647", "AbsCount": "2147483647"}
        if name == "GetMediaInfo":
            _e, duration = await self._position()
            return {"NrTracks": "1" if self.uri else "0", "MediaDuration": _hms(duration), "CurrentURI": self.uri,
                    "CurrentURIMetaData": self.meta_xml or "NOT_IMPLEMENTED", "NextURI": self.next_uri, "NextURIMetaData": self.next_meta_xml,
                    "PlayMedium": "NETWORK" if self.uri else "NONE", "RecordMedium": "NOT_IMPLEMENTED", "WriteStatus": "NOT_IMPLEMENTED"}
        if name == "GetDeviceCapabilities":
            return {"PlayMedia": "NETWORK", "RecMedia": "NOT_IMPLEMENTED", "RecQualityModes": "NOT_IMPLEMENTED"}
        if name == "GetTransportSettings":
            return {"PlayMode": "NORMAL", "RecQualityMode": "NOT_IMPLEMENTED"}
        if name == "GetCurrentTransportActions":
            return {"Actions": self._actions()}
        raise UpnpError(401, "Invalid Action")

    def _actions(self):
        return {"PLAYING": "Pause,Stop,Seek" + (",Next" if self.next_uri else ""), "PAUSED_PLAYBACK": "Play,Stop,Seek",
                "STOPPED": "Play", "TRANSITIONING": "Stop"}.get(self.state, "")

    async def _position(self):
        """(geçen süre, toplam süre) saniye: çalan bizim şarkımızsa MPD'den taze okunur."""
        duration = self.meta["duration"]
        if not self.owns(self.radio.last_song.get("file")):
            return 0, duration
        try:
            status = await self.radio._mpd("status")
        except Exception:  # noqa: BLE001
            status = self.radio.last_status
        return music_mod._float(status.get("elapsed")) or 0, music_mod._float(status.get("duration")) or duration

    # ---------------------------------------------------------------- bildirimler (GENA)
    def subscribe(self, service, callback, sid, timeout):
        if sid:                                   # yenileme
            if sid not in self.subs:
                return None
            self.subs[sid]["expires"] = time.monotonic() + timeout
            return sid
        url = callback.strip().lstrip("<").split(">")[0]
        if not url.startswith("http://"):
            return None
        sid = "uuid:" + str(uuid.uuid4())
        self.subs[sid] = {"url": url, "service": service, "seq": 0, "expires": time.monotonic() + timeout, "fails": 0}
        asyncio.get_running_loop().call_later(0.3, lambda: asyncio.ensure_future(self._send_event(sid, self._full_state(service))))
        self.publish()
        return sid

    def unsubscribe(self, sid):
        self.subs.pop(sid, None)
        self.publish()

    def _expire_subs(self):
        now = time.monotonic()
        for sid in [s for s, v in self.subs.items() if v["expires"] < now]:
            self.subs.pop(sid, None)

    def _avt_vars(self):
        return {"TransportState": self.state, "TransportStatus": "OK", "CurrentPlayMode": "NORMAL", "TransportPlaySpeed": "1",
                "NumberOfTracks": "1" if self.uri else "0", "CurrentTrack": "1" if self.uri else "0",
                "CurrentTrackDuration": _hms(self.meta["duration"]), "CurrentMediaDuration": _hms(self.meta["duration"]),
                "CurrentTrackMetaData": self.meta_xml, "CurrentTrackURI": self.uri, "AVTransportURI": self.uri,
                "AVTransportURIMetaData": self.meta_xml, "NextAVTransportURI": self.next_uri, "NextAVTransportURIMetaData": self.next_meta_xml,
                "CurrentTransportActions": self._actions()}

    def _last_change(self, ns, variables, channel=False):
        inner = "".join('<%s %sval="%s"/>' % (k, 'channel="Master" ' if channel else "", escape(str(v), {'"': "&quot;"}))
                        for k, v in variables.items())
        return {"LastChange": '<Event xmlns="urn:schemas-upnp-org:metadata-1-0/%s/"><InstanceID val="0">%s</InstanceID></Event>' % (ns, inner)}

    def _full_state(self, service):
        if service == "AVTransport":
            return self._last_change("AVT", self._avt_vars())
        if service == "RenderingControl":
            return self._last_change("RCS", {"Volume": self._last_vol if self._last_vol is not None else 0,
                                             "Mute": 1 if self.radio.muted else 0}, channel=True)
        return {"SourceProtocolInfo": "", "SinkProtocolInfo": SINK, "CurrentConnectionIDs": "0"}

    def _event(self, service, props):
        for sid, sub in list(self.subs.items()):
            if sub["service"] == service:
                asyncio.ensure_future(self._send_event(sid, props))

    def _event_avt(self):
        self._event("AVTransport", self._last_change("AVT", self._avt_vars()))

    async def _send_event(self, sid, props):
        sub = self.subs.get(sid)
        if not sub:
            return
        body = ('<?xml version="1.0" encoding="utf-8"?><e:propertyset xmlns:e="urn:schemas-upnp-org:event-1-0">'
                + "".join("<e:property><%s>%s</%s></e:property>" % (k, escape(str(v)), k) for k, v in props.items())
                + "</e:propertyset>").encode()
        seq, sub["seq"] = sub["seq"], sub["seq"] + 1
        try:
            rest = sub["url"][7:]
            hostport, _, path = rest.partition("/")
            host, _, port = hostport.partition(":")
            reader, writer = await asyncio.wait_for(asyncio.open_connection(host, int(port or 80)), 3)
            head = ("NOTIFY /%s HTTP/1.1\r\nHOST: %s\r\nCONTENT-TYPE: text/xml; charset=\"utf-8\"\r\nNT: upnp:event\r\nNTS: upnp:propchange\r\n"
                    "SID: %s\r\nSEQ: %d\r\nCONTENT-LENGTH: %d\r\nCONNECTION: close\r\n\r\n" % (path, hostport, sid, seq, len(body)))
            writer.write(head.encode() + body)
            await asyncio.wait_for(writer.drain(), 3)
            try:
                await asyncio.wait_for(reader.read(256), 3)
            except asyncio.TimeoutError:
                pass
            writer.close()
            sub["fails"] = 0
        except Exception:  # noqa: BLE001 - kumanda kapanmış / ağdan çıkmış
            sub["fails"] += 1
            if sub["fails"] >= 3:
                self.subs.pop(sid, None)

    async def _volume_loop(self):
        """Ses / sessiz değişince (düğme, ekran, kumanda) abonelere bildir."""
        last = None
        while True:
            await asyncio.sleep(1.5)
            try:
                cur = (await self._volume(), bool(self.radio.muted))
            except Exception:  # noqa: BLE001
                continue
            self._last_vol = cur[0]
            if cur != last:
                last = cur
                self._event("RenderingControl", self._last_change("RCS", {"Volume": cur[0], "Mute": 1 if cur[1] else 0}, channel=True))


class _Ssdp(asyncio.DatagramProtocol):
    def __init__(self, owner):
        self.owner = owner

    def datagram_received(self, data, addr):
        try:
            self.owner.on_search(data, addr)
        except Exception:  # noqa: BLE001
            log.exception("SSDP")

    def error_received(self, exc):
        pass


# ---------------------------------------------------------------- HTTP uçları
def make_router(dlna):
    router = APIRouter()
    xml_type = 'text/xml; charset="utf-8"'

    def off():
        return Response(status_code=404)

    @router.get("/dlna/desc.xml")
    def desc():
        return Response(dlna.description(), media_type=xml_type) if dlna.enabled else off()

    @router.get("/dlna/scpd/{name}.xml")
    def scpd(name: str):
        return Response(_scpd(name), media_type=xml_type) if dlna.enabled and name in _SCPD else off()

    @router.post("/dlna/ctl/{service}")
    async def control(service: str, request: Request):
        if not dlna.enabled or service not in SERVICES:
            return off()
        body = await request.body()
        try:
            root = ET.fromstring(body)
            act = root.find("{http://schemas.xmlsoap.org/soap/envelope/}Body")[0]
            name = act.tag.split("}")[-1]
            args = {c.tag.split("}")[-1]: (c.text or "") for c in act}
        except Exception:  # noqa: BLE001
            return _fault(401, "Invalid Action")
        try:
            out = await dlna.action(service, name, args, request.client.host if request.client else None)
        except UpnpError as e:
            return _fault(e.code, e.text)
        except Exception as e:  # noqa: BLE001
            log.warning("DLNA %s.%s: %s", service, name, e)
            return _fault(501, "Action Failed")
        inner = "".join("<%s>%s</%s>" % (k, escape(str(v)), k) for k, v in out.items())
        xml = ('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
               's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:%sResponse xmlns:u="%s">%s</u:%sResponse></s:Body></s:Envelope>'
               % (name, SERVICES[service], inner, name))
        return Response(xml, media_type=xml_type, headers={"EXT": "", "SERVER": SERVER})

    def _fault(code, text):
        xml = ('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
               's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><s:Fault><faultcode>s:Client</faultcode>'
               "<faultstring>UPnPError</faultstring><detail><UPnPError xmlns=\"urn:schemas-upnp-org:control-1-0\"><errorCode>%d</errorCode>"
               "<errorDescription>%s</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>" % (code, escape(text)))
        return Response(xml, status_code=500, media_type=xml_type)

    @router.api_route("/dlna/evt/{service}", methods=["SUBSCRIBE", "UNSUBSCRIBE"])
    async def events(service: str, request: Request):
        if not dlna.enabled or service not in SERVICES:
            return off()
        h = request.headers
        sid = h.get("sid")
        if request.method == "UNSUBSCRIBE":
            dlna.unsubscribe(sid)
            return Response(status_code=200)
        try:
            timeout = int((h.get("timeout") or "Second-1800").split("-")[-1])
        except ValueError:
            timeout = 1800
        timeout = max(300, min(3600, timeout))
        got = dlna.subscribe(service, h.get("callback") or "", sid, timeout)
        if not got:
            return Response(status_code=412)
        return Response(status_code=200, headers={"SID": got, "TIMEOUT": "Second-%d" % timeout, "SERVER": SERVER})

    return router
