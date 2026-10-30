"""Bluetooth: telefondan müzik (A2DP alıcı) + şarkı bilgisi ve kontroller (AVRCP).

BlueZ ile D-Bus üzerinden konuşur (dbus-fast). Ses: bluealsa servisi telefondan gelen akışı alır;
bu modül akış başlayınca radyoyu durdurup `bluealsa-aplay` ile sesi DAC'a verir.
Tek ses kaynağı kuralı: son başlatılan kazanır (radyo başlarsa telefona "duraklat" gider).

Eşleşme onay kodsuz ("just works"): ajan her isteği kabul eder, eşleşen cihaz güvenilir işaretlenir.
Pi sadece "keşfedilebilir" açıkken yeni cihazlara görünür.
"""
import asyncio
import logging
import os
import signal

from dbus_fast import BusType, Message, MessageType, Variant
from dbus_fast.aio import MessageBus
from dbus_fast.service import ServiceInterface, method

import hub
import settings_store

log = logging.getLogger("bt")

BLUEZ = "org.bluez"
ADAPTER, DEVICE, PLAYER, TRANSPORT = "org.bluez.Adapter1", "org.bluez.Device1", "org.bluez.MediaPlayer1", "org.bluez.MediaTransport1"
PROPS, OBJMGR = "org.freedesktop.DBus.Properties", "org.freedesktop.DBus.ObjectManager"
AGENT_PATH = "/mediahub/agent"
AUDIO_SOURCE_UUID = "0000110a-0000-1000-8000-00805f9b34fb"   # telefon: ses kaynağı
AUDIO_SINK_UUID = "0000110b-0000-1000-8000-00805f9b34fb"     # hoparlör / kulaklık / alıcı aparat: ses alıcısı
DAC_STATUS = "/proc/asound/Pro/pcm0p/sub0/status"
IDLE_RELEASE_S = 5          # akış bu kadar süre boşta kalırsa DAC bırakılır
SPEAKER_RETRY_S = (10, 20, 40, 60, 120, 300)   # kopan hoparlöre yeniden bağlanma aralıkları (sonuncusu tekrar eder)
CODECS = {0x00: "SBC", 0x01: "MP3", 0x02: "AAC", 0xFF: "Vendor"}


def unwrap(v):
    if isinstance(v, Variant):
        return unwrap(v.value)
    if isinstance(v, dict):
        return {k: unwrap(x) for k, x in v.items()}
    if isinstance(v, list):
        return [unwrap(x) for x in v]
    return v


class Agent(ServiceInterface):
    """Onay kodsuz eşleşme: tüm istekleri kabul eder (sadece keşfedilebilirken yeni cihaz gelebilir)."""

    def __init__(self, on_paired):
        super().__init__("org.bluez.Agent1")
        self.on_paired = on_paired

    @method()
    def Release(self):
        pass

    @method()
    def RequestPinCode(self, device: "o") -> "s":
        return "0000"

    @method()
    def DisplayPinCode(self, device: "o", pincode: "s"):
        pass

    @method()
    def RequestPasskey(self, device: "o") -> "u":
        return 0

    @method()
    def DisplayPasskey(self, device: "o", passkey: "u", entered: "q"):
        pass

    @method()
    def RequestConfirmation(self, device: "o", passkey: "u"):
        log.info("eşleşme onaylandı: %s (%06d)", device, passkey)
        self.on_paired(device)

    @method()
    def RequestAuthorization(self, device: "o"):
        self.on_paired(device)

    @method()
    def AuthorizeService(self, device: "o", uuid: "s"):
        pass

    @method()
    def Cancel(self):
        pass


class Bluetooth:
    def __init__(self, radio):
        self.on_change = []             # cihaz listesi / bağlantı değişince çağrılır (ör. ses çıkışı seçimi)
        self.radio = radio
        self.bus = None
        self.objects = {}           # yol -> {arayüz: özellikler}
        self.adapter = None         # adaptör yolu
        self.aplay = None           # bluealsa-aplay süreci
        self.levels = None          # main.py bağlar: VU metre kanalı (levels.py)
        self.yield_until_idle = False   # radyo başladı: telefon susana kadar DAC'ı geri alma
        self._idle_task = None
        self._pub_task = None
        self._taking = False        # _take_dac sürüyor: ikinci kez başlatma (üst üste gelen sinyaller)
        self.error = None
        self.ready = False          # ilk cihaz listesi okundu: o zamana kadar "hoparlör yok" sayılmaz (ses DAC'a kaçmasın)
        self.want_speaker = lambda: False   # main.py bağlar: ses çıkışı Bluetooth seçili mi (kopan hoparlöre yeniden bağlan)
        self._speaker_task = None
        self._speaker_off = False   # kullanıcı hoparlörün bağlantısını kendisi kesti: yeniden bağlanma

    # ---------------------------------------------------------------- D-Bus yardımcıları
    async def _call(self, path, interface, member, signature="", body=None, destination=BLUEZ):
        reply = await self.bus.call(Message(destination=destination, path=path, interface=interface,
                                            member=member, signature=signature, body=body or []))
        if reply.message_type == MessageType.ERROR:
            raise RuntimeError(reply.body[0] if reply.body else reply.error_name)
        return reply.body

    async def _set(self, path, interface, name, sig, value):
        await self._call(path, PROPS, "Set", "ssv", [interface, name, Variant(sig, value)])

    def _props(self, path, interface):
        return self.objects.get(path, {}).get(interface, {})

    def _devices(self):
        return {p: i[DEVICE] for p, i in self.objects.items() if DEVICE in i}

    # ---------------------------------------------------------------- başlatma
    async def start(self):
        await self._kill_strays()          # önceki çalıştırmadan kalan ses süreçleri (ayrı oturumda: backend'le kapanmaz)
        try:
            self.bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
        except Exception as e:  # noqa: BLE001
            self.error = f"D-Bus bağlantısı yok: {e}"
            log.warning(self.error)
            self.ready = True
            self._publish()
            return
        self.bus.add_message_handler(self._on_message)
        await self._call("/org/freedesktop/DBus", "org.freedesktop.DBus", "AddMatch", "s",
                         ["type='signal',sender='org.bluez'"], destination="org.freedesktop.DBus")
        self.bus.export(AGENT_PATH, Agent(self._trust_later))
        try:
            await self._call("/org/bluez", "org.bluez.AgentManager1", "RegisterAgent", "os", [AGENT_PATH, "NoInputNoOutput"])
            await self._call("/org/bluez", "org.bluez.AgentManager1", "RequestDefaultAgent", "o", [AGENT_PATH])
        except RuntimeError as e:
            log.warning("eşleşme ajanı kaydedilemedi: %s", e)
        await self._setup_adapter()
        self.ready = True
        self._watch_speaker()
        self._publish()

    async def _setup_adapter(self):
        """Adaptörü bul ve kayıtlı ayarlarla yapılandır (açılışta ya da adaptör sonradan takılınca)."""
        await self._reload()
        if not self.adapter:
            self.error = "Bluetooth adaptörü bulunamadı"
            log.warning(self.error)
            self._publish()
            return
        self.error = None
        cfg = settings_store.get("bt")
        if cfg["powered"]:
            # sistem yeni/açılıştaki Bluetooth'u yazılımsal engelli başlatabiliyor (rfkill)
            try:
                proc = await asyncio.create_subprocess_exec("rfkill", "unblock", "bluetooth")
                await asyncio.wait_for(proc.wait(), 3)
                await asyncio.sleep(0.5)
            except (OSError, asyncio.TimeoutError) as e:
                log.warning("rfkill kaldırılamadı: %s", e)
        try:
            await self._set(self.adapter, ADAPTER, "Powered", "b", cfg["powered"])
            await self._set(self.adapter, ADAPTER, "Alias", "s", cfg["alias"])
            await self._set(self.adapter, ADAPTER, "Pairable", "b", True)
            await self._set(self.adapter, ADAPTER, "PairableTimeout", "u", 0)
            await self._set(self.adapter, ADAPTER, "DiscoverableTimeout", "u", 0)
            await self._set(self.adapter, ADAPTER, "Discoverable", "b", cfg["discoverable"] and cfg["powered"])
        except RuntimeError as e:
            log.warning("adaptör ayarlanamadı: %s", e)
        await self._reload()
        log.info("Bluetooth hazır: %s", self._props(self.adapter, ADAPTER).get("Alias"))
        self._check_transports()
        self._publish()

    async def _reload(self):
        body = await self._call("/", OBJMGR, "GetManagedObjects")
        self.objects = {p: {i: unwrap(v) for i, v in ifaces.items()} for p, ifaces in body[0].items()}
        self.adapter = next((p for p, i in self.objects.items() if ADAPTER in i), None)

    # ---------------------------------------------------------------- olaylar
    def _on_message(self, msg):
        if msg.message_type != MessageType.SIGNAL:
            return
        if msg.member == "PropertiesChanged" and msg.interface == PROPS:
            iface, changed, invalidated = msg.body
            props = self.objects.setdefault(msg.path, {}).setdefault(iface, {})
            was = props.get("Status")
            props.update(unwrap(changed))
            # telefonda "oynat"a basıldı (radyo DAC'ı almış olsa bile): yeni istek, ses telefona geçsin
            if iface == PLAYER and props.get("Status") == "playing" and was not in (None, "playing") and self.yield_until_idle:
                log.info("telefonda oynat'a basıldı: DAC Bluetooth'a geri veriliyor")
                self.yield_until_idle = False
            for name in invalidated:
                props.pop(name, None)
            if iface == DEVICE and changed.get("Paired") and unwrap(changed["Paired"]):
                self._trust_later(msg.path)
        elif msg.member == "InterfacesAdded":
            path, ifaces = msg.body
            self.objects.setdefault(path, {}).update({i: unwrap(v) for i, v in ifaces.items()})
            if ADAPTER in ifaces and not self.adapter:
                asyncio.get_running_loop().create_task(self._setup_adapter())   # adaptör sonradan takıldı
        elif msg.member == "InterfacesRemoved":
            path, ifaces = msg.body
            for i in ifaces:
                self.objects.get(path, {}).pop(i, None)
            if not self.objects.get(path):
                self.objects.pop(path, None)
            if path == self.adapter:
                self.adapter = None
        else:
            return
        self._check_transports()
        self._watch_speaker()
        self._publish()

    def _trust_later(self, device_path):
        async def trust():
            try:
                await self._set(device_path, DEVICE, "Trusted", "b", True)   # sonraki seferlerde kendiliğinden bağlansın
            except RuntimeError as e:
                log.warning("güvenilir işaretlenemedi: %s", e)
        asyncio.get_running_loop().create_task(trust())

    # ---------------------------------------------------------------- hoparlöre yeniden bağlanma
    def _watch_speaker(self):
        """Hoparlör bağlıysa adresini sakla; koptuysa (kapandı, kapsama dışı, arka uç yeniden başladı) ve ses çıkışı
        Bluetooth seçiliyse arka planda aralıklarla yeniden bağlanmayı dene."""
        sp = self.speaker()
        if sp:
            self._speaker_off = False
            if settings_store.get("bt").get("speaker") != sp["address"]:
                settings_store.put("bt", {"speaker": sp["address"]})
            return
        if self.ready and not self._speaker_off and (not self._speaker_task or self._speaker_task.done()):
            try:
                self._speaker_task = asyncio.get_running_loop().create_task(self._reconnect_speaker())
            except RuntimeError:
                pass

    async def _reconnect_speaker(self):
        for n in range(10 ** 6):
            await asyncio.sleep(SPEAKER_RETRY_S[min(n, len(SPEAKER_RETRY_S) - 1)])
            if self.speaker() or self._speaker_off or not self.adapter:
                return
            if not self.want_speaker() or not self._props(self.adapter, ADAPTER).get("Powered"):
                continue
            addr = settings_store.get("bt").get("speaker")
            try:
                path = self._device_path(addr) if addr else None
            except ValueError:
                return                              # hoparlör kaldırıldı
            if not path or not self._props(path, DEVICE).get("Paired"):
                return
            try:
                await self._call(path, DEVICE, "Connect")
                log.info("Bluetooth hoparlöre yeniden bağlanıldı: %s", addr)
                return
            except RuntimeError as e:
                if n == 0:
                    log.info("Bluetooth hoparlör bağlanamadı, tekrar denenecek (%s)", str(e)[:80])

    # ---------------------------------------------------------------- ses akışı -> DAC
    def _transport_states(self):
        # yalnız bize ses GÖNDEREN cihazlar (telefon). Bizim ses gönderdiğimiz hoparlörün aktarımı sayılmaz:
        # yoksa hoparlöre çalarken "telefon çalıyor" sanıp radyoyu durdurur ve DAC'ı almaya çalışır.
        # Aktarımın UUID'si BİZİM rolümüzü söyler: 110a = biz kaynağız (hoparlöre gönderiyoruz), 110b = biz alıcıyız.
        return [i[TRANSPORT].get("State") for i in self.objects.values()
                if TRANSPORT in i and str(i[TRANSPORT].get("UUID", "")).lower() != AUDIO_SOURCE_UUID]

    def _check_transports(self):
        states = self._transport_states()
        streaming = any(s in ("active", "pending") for s in states)
        if not streaming:
            self.yield_until_idle = False
            if self.aplay and (not self._idle_task or self._idle_task.done()):
                self._idle_task = asyncio.get_running_loop().create_task(self._release_after_idle())
            return
        if self._idle_task and not self._idle_task.done():
            self._idle_task.cancel()
        if not self.yield_until_idle and not self.aplay:
            asyncio.get_running_loop().create_task(self._take_dac())

    async def _release_after_idle(self):
        await asyncio.sleep(IDLE_RELEASE_S)
        if not any(s in ("active", "pending") for s in self._transport_states()):
            await self._stop_aplay()
            self._publish()

    @staticmethod
    async def _wait_dac_free(timeout=3.0):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while loop.time() < deadline:
            try:
                with open(DAC_STATUS) as f:
                    if f.read().strip() == "closed":
                        return True
            except OSError:
                return True
            await asyncio.sleep(0.05)
        return False

    async def _take_dac(self):
        """Telefon çalmaya başladı: radyoyu durdur, DAC'ı telefona ver."""
        if self.aplay or self._taking:
            return
        self._taking = True                 # bu sırada gelen ikinci sinyal ikinci bir aplay başlatmasın
        try:
            log.info("telefondan ses geliyor: radyo durduruluyor, DAC Bluetooth'a geçiyor")
            try:
                await self.radio.stop_any()
            except Exception as e:  # noqa: BLE001
                log.warning("radyo durdurulamadı: %s", e)
            airplay = getattr(self, "airplay", None)
            if airplay:                          # AirPlay çalıyorsa bırak: DAC'ı iki kaynak birden açamaz
                try:
                    await airplay.release_dac()
                except Exception as e:  # noqa: BLE001
                    log.info("AirPlay bırakılamadı: %s", e)
            spc = getattr(self, "spconnect", None)
            if spc:
                try:
                    await spc.release_dac()
                except Exception as e:  # noqa: BLE001
                    log.info("Spotify Connect bırakılamadı: %s", e)
            await self._kill_strays()
            if getattr(self, "dac_keeper", None):
                await self.dac_keeper.release(hold=6.0)     # DAC'ı uyanık tutan sessizlik çalarını çek
            await self._wait_dac_free()
            self.aplay = await asyncio.create_subprocess_exec(
                "bluealsa-aplay", f"--pcm={self._pcm()}", "--single-audio",
                stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL, start_new_session=True)
        finally:
            self._taking = False
        hub.publish("bt_audio", {"active": True})
        self._publish()

    @staticmethod
    async def _kill_strays():
        """Önceki sürümün çift başlatmasından kalmış (sahipsiz) bluealsa-aplay süreçlerini kapatır."""
        try:
            proc = await asyncio.create_subprocess_exec("pgrep", "-f", "^bluealsa-aplay --pcm=mediahub_bt",
                                                        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL)
            out, _ = await proc.communicate()
        except OSError:
            return
        for pid in out.split():
            try:
                os.kill(int(pid), signal.SIGTERM)
                log.info("sahipsiz bluealsa-aplay kapatıldı (pid %s)", int(pid))
            except (ProcessLookupError, ValueError):
                pass

    def _pcm(self):
        """Bluetooth sesinin çalınacağı ALSA aygıtı: VU metre kanalı hazırsa kopya alan aygıt (EQ'lu/EQ'suz)."""
        tap_installed = False
        try:
            with open("/etc/asound.conf") as f:
                tap_installed = "mediahub_bt_eq" in f.read()
        except OSError:
            pass
        if not tap_installed or not (self.levels and self.levels.ready("bt")):
            return "default"                    # kanalı okuyan yoksa kopya aygıtı sesi takar: kullanma
        return "mediahub_bt_eq" if settings_store.get("audio")["eq_enabled"] else "mediahub_bt"

    async def _stop_aplay(self):
        proc, self.aplay = self.aplay, None
        if proc and proc.returncode is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                await asyncio.wait_for(proc.wait(), 2)
            except (ProcessLookupError, asyncio.TimeoutError):
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        await self._kill_strays()
        if proc:
            await self._wait_dac_free()

    async def restart_audio(self):
        """EQ açılıp kapandı: çalıyorsa sesi yeni yoldan (varsayılan çıkış) yeniden başlat."""
        if not self.aplay:
            return
        await self._stop_aplay()
        if any(s in ("active", "pending") for s in self._transport_states()) and not self.yield_until_idle:
            await self._take_dac()

    async def release_dac(self, pause_phone=True):
        """Radyo/bekleme başlıyor: telefonu duraklat, DAC'ı bırak."""
        if pause_phone:
            player = self._player_path()
            if player:
                try:
                    await self._call(player, PLAYER, "Pause")
                except RuntimeError:
                    pass
        if any(s in ("active", "pending") for s in self._transport_states()):
            self.yield_until_idle = True        # telefon duraklatmasa bile DAC'ı geri kapma
        await self._stop_aplay()
        self._publish()

    # ---------------------------------------------------------------- durum
    def _player_path(self):
        connected = {p for p, d in self._devices().items() if d.get("Connected")}
        for path, ifaces in self.objects.items():
            if PLAYER in ifaces and any(path.startswith(d + "/") for d in connected):
                return path
        return None

    def state(self):
        ad = self._props(self.adapter, ADAPTER) if self.adapter else {}
        devices = []
        for path, d in self._devices().items():
            if not d.get("Name") and not d.get("Paired"):
                continue                        # adı olmayan tarama sonuçlarını gösterme
            devices.append({
                "path": path, "address": d.get("Address"), "name": d.get("Alias") or d.get("Name") or d.get("Address"),
                "paired": bool(d.get("Paired")), "connected": bool(d.get("Connected")),
                "trusted": bool(d.get("Trusted")), "rssi": d.get("RSSI"), "icon": d.get("Icon"),
                "audio": AUDIO_SOURCE_UUID in (d.get("UUIDs") or []),
                "sink": AUDIO_SINK_UUID in (d.get("UUIDs") or []),      # buna ses gönderilebilir
            })
        devices.sort(key=lambda x: (not x["connected"], not x["paired"], -(x["rssi"] or -999)))

        now = None
        player = self._player_path()
        if player:
            p = self.objects[player][PLAYER]
            track = p.get("Track") or {}
            dev = self._props(player.rsplit("/", 1)[0], DEVICE)
            codec = next((i[TRANSPORT].get("Codec") for path, i in self.objects.items()
                          if TRANSPORT in i and path.startswith(player.rsplit("/", 1)[0])), None)
            now = {"device": dev.get("Alias") or dev.get("Name"), "status": p.get("Status"),
                   "title": track.get("Title"), "artist": track.get("Artist"), "album": track.get("Album"),
                   "duration_ms": track.get("Duration"), "position_ms": p.get("Position"),
                   "codec": CODECS.get(codec, None) if codec is not None else None}
        return {
            "available": bool(self.adapter), "error": self.error,
            "powered": bool(ad.get("Powered")), "discoverable": bool(ad.get("Discoverable")),
            "discovering": bool(ad.get("Discovering")), "alias": ad.get("Alias"), "address": ad.get("Address"),
            "devices": devices, "now": now, "streaming": bool(self.aplay),
            "speaker_volume": self.speaker_volume(),
        }

    def _speaker_transport(self):
        """Bağlı hoparlöre / alıcıya giden ses aktarımı (biz kaynağız: UUID 110a) ve onun cihazı; uzaktan ses
        (AVRCP mutlak ses) destekleniyorsa aktarımda "Volume" (0-127) bulunur."""
        connected = {p for p, d in self._devices().items() if d.get("Connected") and AUDIO_SINK_UUID in (d.get("UUIDs") or [])}
        for path, i in self.objects.items():
            t = i.get(TRANSPORT)
            if t and str(t.get("UUID", "")).lower() == AUDIO_SOURCE_UUID and "Volume" in t:
                dev = next((d for d in connected if path.startswith(d + "/")), None)
                if dev:
                    return path, dev
        return None, None

    def speaker_volume(self):
        """Hoparlörün / alıcı modülün kendi ses düzeyi: {"pct", "name"} ya da None (bağlı değil / desteklemiyor)."""
        path, dev = self._speaker_transport()
        if not path:
            return None
        d = self._props(dev, DEVICE)
        return {"pct": round(int(self.objects[path][TRANSPORT]["Volume"]) * 100 / 127),
                "name": d.get("Alias") or d.get("Name") or d.get("Address")}

    async def set_speaker_volume(self, pct):
        path, _ = self._speaker_transport()
        if not path:
            raise RuntimeError("Uzaktan ses ayarını destekleyen bağlı bir Bluetooth alıcı yok")
        await self._set(path, TRANSPORT, "Volume", "q", max(0, min(127, round(float(pct) * 127 / 100))))
        return self.state()

    def speaker(self):
        """Bağlı Bluetooth ses alıcısı (hoparlör): {"address", "name"} ya da None."""
        for d in self._devices().values():
            if d.get("Connected") and AUDIO_SINK_UUID in (d.get("UUIDs") or []):
                return {"address": d.get("Address"), "name": d.get("Alias") or d.get("Name") or d.get("Address")}
        return None

    def _publish(self):
        # çok sık gelen D-Bus olaylarını birleştir (tarama sırasında saniyede onlarca olur)
        if self._pub_task and not self._pub_task.done():
            return

        async def later():
            await asyncio.sleep(0.15)
            hub.publish("bt", self.state())
            for fn in self.on_change:
                try:
                    await fn()
                except Exception as e:  # noqa: BLE001
                    log.warning("bt dinleyici: %s", e)

        try:
            self._pub_task = asyncio.get_running_loop().create_task(later())
        except RuntimeError:
            pass

    # ---------------------------------------------------------------- komutlar
    def _need_adapter(self):
        if not self.adapter:
            raise RuntimeError(self.error or "Bluetooth adaptörü bulunamadı")

    async def set_powered(self, on):
        self._need_adapter()
        await self._set(self.adapter, ADAPTER, "Powered", "b", bool(on))
        settings_store.put("bt", {"powered": bool(on)})
        if on and settings_store.get("bt")["discoverable"]:
            await self._set(self.adapter, ADAPTER, "Discoverable", "b", True)
        return self.state()

    async def set_discoverable(self, on):
        self._need_adapter()
        await self._set(self.adapter, ADAPTER, "Discoverable", "b", bool(on))
        settings_store.put("bt", {"discoverable": bool(on)})
        return self.state()

    async def set_alias(self, name):
        self._need_adapter()
        name = (name or "").strip()[:40]
        if not name:
            raise ValueError("Cihaz adı boş olamaz")
        await self._set(self.adapter, ADAPTER, "Alias", "s", name)
        settings_store.put("bt", {"alias": name})
        return self.state()

    async def scan(self, on):
        self._need_adapter()
        try:
            await self._call(self.adapter, ADAPTER, "StartDiscovery" if on else "StopDiscovery")
        except RuntimeError as e:
            if "InProgress" not in str(e) and "NotReady" not in str(e):
                raise
        if on:
            async def stop_later():
                await asyncio.sleep(20)
                try:
                    await self._call(self.adapter, ADAPTER, "StopDiscovery")
                except RuntimeError:
                    pass
            asyncio.get_running_loop().create_task(stop_later())
        return self.state()

    def _device_path(self, address):
        for path, d in self._devices().items():
            if d.get("Address", "").upper() == address.upper():
                return path
        raise ValueError("Cihaz bulunamadı")

    async def device_action(self, address, action):
        self._need_adapter()
        path = self._device_path(address)
        if action == "connect":
            if not self._props(path, DEVICE).get("Paired"):
                await self._call(path, DEVICE, "Pair")
                self._trust_later(path)
            await self._call(path, DEVICE, "Connect")
        elif action == "disconnect":
            if self._props(path, DEVICE).get("Address") == (self.speaker() or {}).get("address"):
                self._speaker_off = True            # kullanıcı kesti: kendiliğinden yeniden bağlanma
            await self._call(path, DEVICE, "Disconnect")
        elif action == "remove":
            await self._call(self.adapter, ADAPTER, "RemoveDevice", "o", [path])
        else:
            raise ValueError("Bilinmeyen işlem")
        return self.state()

    async def player(self, command):
        if command not in ("Play", "Pause", "Next", "Previous"):
            raise ValueError("Bilinmeyen komut")
        path = self._player_path()
        if not path:
            raise RuntimeError("Bağlı telefon yok")
        if command == "Play":
            self.yield_until_idle = False       # kullanıcı telefonu buradan başlattı: DAC telefona
        await self._call(path, PLAYER, command)
        return self.state()
