"""CM5 Media Hub - backend sunucusu.

frontend/ klasörünü sunar ve /api altında sistem, ayarlar, WiFi ve radyo API'lerini verir.
Canlı durum (çalan şarkı, ses seviyesi) /ws WebSocket'inden anında gönderilir.
"""
import asyncio
import signal
import logging
import re
import os
import socket
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

log = logging.getLogger("main")

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import clock
import hub
import android_app
import services
import settings_store
import system_info
import wifi
from audio_dsp import AudioDSP
from bt import Bluetooth
from webapps import WebApps
from ui_sound import ui_sound
from updater import updater
import notifications
from input_devices import InputController
from levels import Levels
from music import MusicError, MusicPlayer
from relay import PowerButtonRelay
from remote import Remote
from cec import Cec
from hid_remote import HidRemote
from remote_access import COOKIE, pairing
from tailnet import Tailnet
from radio import RadioError, load_stations, public_station, radio
from sleep_timer import SleepTimer
from screen import Screen
from standby import Standby
from leds import Leds
import lyrics as lyrics_mod
from storage import Storage, StorageError, browse as browse_dir, search as search_dir
from disc import DiscManager, set_speed as set_cd_speed
from dlna import Dlna, make_router as dlna_router
import https_server
import backup
from airplay import AirPlay
from spconnect import SpotifyConnect
import station_dir
import hls_proxy
import kb_history
import remote_design
import wallpapers as wallpapers_mod
from playback import Playback
from radio_history import RadioHistory
from listening import Listening, dac_params, track_info
from recorder import Recorder, RecorderError
from rec_editor import EditorError, RecEditor
from kiosk_guard import KioskGuard
from edge_gesture import EdgeGesture
from fm_radio import fm
import nightly_check
from display import Display
from tv_player import TvPlayer
from netwatch import NetWatch
from health import Health
from room import Room
from dac_keeper import DacKeeper
import files as file_ops
import remote_fw
from video import VideoLibrary

ROOT = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT / "frontend"
LOGOS_DIR = ROOT / "data" / "logos"

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
# Spektrum ve radyo olaylari kalici dosyaya da (sistem kaydi her acilista siliniyor): uzun calmada spektrumun sesten
# kopmasi gibi sorunlar sonradan incelenebilsin. 256 KB'ta bir onceki saklanip yenisine baslanir.
try:
    import logging.handlers as _lh
    _spec_log = _lh.RotatingFileHandler(Path(__file__).resolve().parent.parent / "data" / "spektrum.log",
                                        maxBytes=256 * 1024, backupCount=1, encoding="utf-8")
    _spec_log.setFormatter(logging.Formatter("%(asctime)s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S"))
    _spec_log.setLevel(logging.INFO)
    for _n in ("levels", "radio"):
        logging.getLogger(_n).addHandler(_spec_log)
except OSError as _e:
    logging.getLogger("levels").warning("spektrum kayıt dosyası açılamadı: %s", _e)


@asynccontextmanager
async def lifespan(_app):
    # kapanış sinyali (uvicorn'un kendi işleyicisinden önce): radyo aktarma akışlarını bitir, yoksa kapanış onları bekleyip takılır
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        prev = signal.getsignal(sig)
        if callable(prev):
            def _on_exit(s, f, prev=prev):
                loop.call_soon_threadsafe(hls_proxy.close_all)
                prev(s, f)
            signal.signal(sig, _on_exit)
    tasks = [asyncio.create_task(radio.watch()), asyncio.create_task(inputs.run()),
             asyncio.create_task(audio.restore()), asyncio.create_task(bluetooth.start()),
             asyncio.create_task(webapps.cleanup_orphans()), asyncio.create_task(screen.run()),
             asyncio.create_task(storage.run()), asyncio.create_task(levels.run()),
             asyncio.create_task(remote.run()), asyncio.create_task(updater.run()),
             asyncio.create_task(disc.run()), asyncio.create_task(dac_keeper.run()),
             asyncio.create_task(leds.run()), asyncio.create_task(dlna.run()),
             asyncio.create_task(https_server.run(app)), asyncio.create_task(airplay.run()),
             asyncio.create_task(spconnect.run()), asyncio.create_task(playback.run()), asyncio.create_task(hw_health.run()),
             asyncio.create_task(recorder.run()), asyncio.create_task(kiosk_guard.run()),
             asyncio.create_task(backup.auto_loop()), asyncio.create_task(nightly_check.loop()),
             asyncio.create_task(display.loop()), asyncio.create_task(netwatch.run()),
             asyncio.create_task(cec.run()), asyncio.create_task(hid_remote.run()),
             asyncio.create_task(edge_gesture.run()), asyncio.create_task(fm.run()),
             asyncio.create_task(listening.run())]
    wallpapers_mod.ensure_dir()                 # ~/Pictures/Arka Planlar (kullanıcının kendi resimleri)
    await asyncio.to_thread(ui_sound.prepare)   # tuş sesi (ogg -> wav, ilk açılışta bir kez)
    relay.set(not standby.active)               # açılış: güç butonu kilitli (bekleme ekranında değilsek)
    yield
    for task in tasks:
        task.cancel()
    relay.close()                               # backend kapanıyor: buton serbest kalsın


standby = Standby(radio)
display = Display()
netwatch = NetWatch()                  # kablo / Wi-Fi / internet değişince ekranda kart (connect-anim.js)
standby.display = display
tv_player = TvPlayer(display)
display.tv_player = tv_player
tv_player.cleanup()
standby.tv_player = tv_player
relay = PowerButtonRelay()
standby.relay = relay
audio = AudioDSP(radio)
audio.display = display               # "Video sesi: TV hoparlörü" -> uygulama sesi HDMI
display.audio = audio
bluetooth = Bluetooth(radio)
standby.bt = bluetooth
audio.on_route_change.append(bluetooth.restart_audio)
audio.bt = bluetooth
bluetooth.on_change.append(audio.on_bt_change)
bluetooth.want_speaker = lambda: audio.preferred == "bt"   # kopan hoparlöre yeniden bağlanılsın mı
radio.volume_listeners.append(audio.on_volume)          # Bluetooth çıkışında uygulama sesi radyo sesini izler
webapps = WebApps(radio, bluetooth)
standby.webapps = webapps
sleep_timer = SleepTimer(radio, standby)
webapps.sleep_timer = sleep_timer
standby.sleep_timer = sleep_timer
inputs = InputController(radio, standby)
inputs.webapps = webapps
screen = Screen(radio, standby)
screen.bt = bluetooth
screen.webapps = webapps
standby.screen = screen
storage = Storage(radio)
disc = DiscManager(radio, storage)
file_jobs = file_ops.FileJobs(storage)
dac_keeper = DacKeeper(radio)
dac_keeper.bt = bluetooth
radio.dac_keeper = dac_keeper
bluetooth.dac_keeper = dac_keeper
airplay = AirPlay(radio, audio, bluetooth, dac_keeper)
bluetooth.airplay = airplay
spconnect = SpotifyConnect(radio, audio, bluetooth, dac_keeper)
audio.on_output_change += [airplay.apply, spconnect.apply]   # hoparlör sonradan bağlanınca onlar da Bluetooth'a geçsin
spconnect.airplay = airplay
airplay.spconnect = spconnect
webapps.receivers = (airplay, spconnect)


async def _before_play():
    """Radyo / müzik / DLNA başlıyor: telefon (Bluetooth) ve AirPlay susar, DAC boşalır; arkadaki (küçültülmüş) uygulama kapanır."""
    if webapps.current and webapps.minimized:
        await webapps.close()
    await bluetooth.release_dac(pause_phone=True)
    await airplay.release_dac()
    await spconnect.release_dac()
radio.before_play = _before_play
music = MusicPlayer(radio, storage)
dlna = Dlna(radio, music)
playback = Playback(music)
radio_history = RadioHistory(radio)
listening = Listening(radio, bluetooth, airplay, spconnect)   # Ses Yolu > Bugün
recorder = Recorder(radio, storage)
webapps.recorder = recorder
rec_editor = RecEditor(radio, music, storage)
kiosk_guard = KioskGuard()                 # ekrandaki arayüz çökerse / donarsa / yüklenemezse toparlar
edge_gesture = EdgeGesture(webapps, kiosk_guard)   # alttan çek + bekle: ana ekran (donmuş sayfadan da çıkar)
hw_health = Health()
room = Room(radio, audio)
leds = Leds(radio, music, bluetooth, ROOT / "data" / "logos", webapps)
leds.spconnect = spconnect
videos = VideoLibrary(radio, storage)
levels = Levels()
recorder.levels = levels            # uygulama kaydı: uygulama sesi spektrum kanalından
remote = Remote(radio, standby)
remote.music, remote.bt, remote.webapps = music, bluetooth, webapps
remote.sleep_timer = sleep_timer
cec = Cec(remote)                     # HDMI-CEC: TV kumandasıyla kontrol (backend/cec.py)
hid_remote = HidRemote(remote)        # Bluetooth / USB kumandalar ve klavyeler (backend/hid_remote.py)
bluetooth.levels = levels
screen.levels = levels
videos.bt = bluetooth
videos.webapps = webapps
screen.videos = videos
app = FastAPI(title="CM5 Media Hub", lifespan=lifespan)
app.include_router(remote_design.router)     # /api/remote-designs: ekrandan çizilen kumanda sayfaları
app.include_router(dlna_router(dlna))     # /dlna/*: ağdaki DLNA kumandaları (eşleşme istemez)


@app.middleware("http")
async def lan_auth(request, call_next):
    """Ağdaki cihazlar (telefon / bilgisayar) API'yi ancak eşleştikten sonra kullanır. Cihazın kendisi serbest."""
    path = request.url.path
    # arayüz dili herkese açık: eşleşme ekranı da seçili dilde görünsün
    public = (path.startswith("/api/pair/") or path == "/api/hello"
              or (path == "/api/settings/general" and request.method == "GET"))
    if path.startswith("/api/") and not public:
        host = request.client.host if request.client else ""
        if not pairing.allowed(host, request.cookies.get(COOKIE)):
            return JSONResponse({"error": "Eşleştirme gerekli", "pair": True}, status_code=401)
        # kumanda kontrolü kapalı: ESP32 kumandanın komutları reddedilir (okuma ve durum bildirimi serbest)
        if (request.method != "GET" and not path.startswith(HANDSET_FREE) and request.cookies.get(COOKIE) in _esp_tokens
                and not settings_store.get("handset")["control"]):
            return JSONResponse({"error": "Kumanda kontrolü kapalı", "locked": True}, status_code=423)
    return await call_next(request)


@app.middleware("http")
async def no_stale_html(request, call_next):
    """index.html güncellenince Chromium eski sürümü önbellekten göstermesin."""
    response = await call_next(request)
    # web kumandanın ayrı yüklediği betikler (/src/i18n/en.js, /src/shell/i18n.js) de: telefon eski sözlüğü önbellekten
    # kullanınca yeni eklenen çeviriler görünmüyordu. no-cache = her seferinde sorar, değişmediyse yeniden indirmez.
    path = request.url.path
    if response.headers.get("content-type", "").startswith("text/html") or (path.startswith(("/src/", "/m/")) and path.endswith(".js")):
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/system")
def system():
    return system_info.snapshot()


@app.get("/api/system/updates")
def system_updates():
    return system_info.updates()


@app.get("/api/system/power")
def system_power_permissions():
    return system_info.power_permissions()


class PowerBody(BaseModel):
    action: str


@app.post("/api/system/power")
async def system_power(body: PowerBody):
    if body.action not in ("reboot", "poweroff"):
        raise HTTPException(400, "action: reboot ya da poweroff")
    relay.set(False)                            # kapanırken güç butonu serbest: sonra açabilmek için
    result = await system_info.power(body.action)
    if not result["ok"]:
        return JSONResponse({"error": "Yeniden başlatma/kapatma izni yok (polkit kuralı gerekli)", **result}, status_code=403)
    return result


# ------------------------------------------------------------------ LED halka (backend/leds.py)
@app.get("/api/leds")
def leds_state():
    return leds.state()


@app.post("/api/leds/preview")
async def leds_preview():
    """Ayar sayfası açıkken ~10 sn'de bir çağrılır: o sürede kareler "leds" olayıyla yayınlanır (önizleme halkası)."""
    return leds.preview()


class LedViewBody(BaseModel):
    view: Optional[str] = None


@app.post("/api/leds/view")
async def leds_view(body: LedViewBody):
    """Cihaz ekranı açık sayfayı bildirir: FM Radyo / AUX / Video gibi kapağı olmayan sayfalarda halka o sayfanın rengini alır."""
    await leds.set_view(body.view)
    return {"ok": True}


@app.post("/api/leds/test")
async def leds_test():
    return leds.test()


# ------------------------------------------------------------------ ayarlar
# ------------------------------------------------------------------ oda düzeltme (backend/room.py)
@app.get("/api/room")
def room_state():
    return {**room.state(), "result": room.result(), "https_port": https_server.PORT}


@app.get("/api/room/noise.wav")
async def room_noise():
    return Response(await asyncio.to_thread(room.noise), media_type="audio/wav")


class RoomFitBody(BaseModel):
    range: Optional[str] = None
    target: Optional[str] = None


@app.post("/api/room/{action}")
async def room_action(action: str, request: Request):
    try:
        if action == "play":
            return await room.play()
        if action == "stop":
            return await room.stop()
        if action == "analyze":
            q = request.query_params
            data = await request.body()
            if not 48000 <= len(data) <= 12 * 1024 * 1024:
                raise ValueError("Kayıt boyutu geçersiz")
            return await asyncio.to_thread(room.analyze_bytes, data, int(q.get("rate", 48000)), float(q.get("ambient", 0)))
        if action == "fit":
            body = RoomFitBody(**(await request.json()))
            return await asyncio.to_thread(room.refit, body.range, body.target)
        if action == "apply":
            return await room.apply()
        if action == "undo":
            return await room.undo()
    except (ValueError, RuntimeError) as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    raise HTTPException(404, "Bilinmeyen işlem")


# ------------------------------------------------------------------ yedekleme (backend/backup.py)
@app.get("/api/backup")
async def backup_state():
    return {"summary": await asyncio.to_thread(backup.summary), "targets": await asyncio.to_thread(backup.targets),
            "backups": await asyncio.to_thread(backup.found),
            "auto": dict(backup.auto_state(), enabled=settings_store.get("backup").get("auto", True))}


@app.get("/api/backup/download")
async def backup_download():
    data, name = await asyncio.to_thread(backup.make)
    return Response(data, media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="%s"' % name})


class BackupBody(BaseModel):
    target: Optional[str] = None        # yedeğin yazılacağı disk (bağlama yolu)
    path: Optional[str] = None          # geri yüklenecek, diskteki yedek dosyası


@app.post("/api/backup/save")
async def backup_save(body: BackupBody):
    try:
        return await asyncio.to_thread(backup.save_to, body.target or "")
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@app.post("/api/backup/restore")
async def backup_restore(request: Request):
    """Geri yükle: gövde ya yedek dosyasının kendisi (web kumandadan yükleme) ya da {"path": diskteki yedek}.
    Dosyalar yerine konduktan sonra arka uç yeniden başlar (ayarlar açılışta okunur)."""
    try:
        if request.headers.get("content-type", "").startswith("application/json"):
            body = BackupBody(**(await request.json()))
            data = await asyncio.to_thread(backup.read_from, body.path or "")
        else:
            data = await request.body()
        info = await asyncio.to_thread(backup.restore, data)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    asyncio.get_running_loop().call_later(1.5, lambda: os._exit(0))      # systemd yeniden başlatır
    return {**info, "restarting": True}


@app.post("/api/backup/inspect")
async def backup_inspect(request: Request):
    """Yüklenmeden önce yedeğin ne olduğunu göster (sürüm, tarih)."""
    try:
        return await asyncio.to_thread(backup.inspect, await request.body())
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@app.get("/api/airplay")
def airplay_state():
    return airplay.snapshot()


@app.get("/api/airplay/cover")
def airplay_cover():
    if not airplay.art:
        raise HTTPException(404, "Kapak yok")
    return Response(airplay.art[1], media_type=airplay.art[0], headers={"Cache-Control": "no-cache"})


@app.post("/api/airplay/{action}")
async def airplay_action(action: str, request: Request):
    """shairport-sync'in çalma başı / sonu bildirimi (yalnız cihazın kendisinden)."""
    if request.client and request.client.host not in ("127.0.0.1", "::1"):
        raise HTTPException(403, "Yalnız cihaz içinden")
    if action == "begin":
        await airplay.begin()
    elif action == "end":
        await airplay.end()
    else:
        raise HTTPException(404, "Bilinmeyen işlem")
    return {"ok": True}


@app.get("/api/playback")
async def playback_state():
    """Çalma ayarları + kütüphanede kaç şarkının ses düzeyi ölçülmüş."""
    return await playback.refresh()


@app.post("/api/playback/{action}")
async def playback_action(action: str):
    """scan: ölçülmemiş şarkıları ölç ve etiketle; clear: etiketleri sil; stop: süren işi durdur."""
    try:
        if action == "stop":
            playback.stop()
        else:
            playback.start(action)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return playback.snapshot()


@app.get("/api/spconnect")
def spconnect_state():
    return spconnect.snapshot()


@app.post("/api/spconnect/install")
async def spconnect_install():
    """Spotify Connect alıcısını (go-librespot) indir ve başlat; ilerleme "spconnect" kanalında."""
    try:
        asyncio.create_task(spconnect.install())
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return {"ok": True}


@app.post("/api/spconnect/{action}")
async def spconnect_action(action: str):
    try:
        await spconnect.control(action)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    return {"ok": True}


@app.get("/api/dlna")
def dlna_state():
    return dlna.snapshot()


@app.exception_handler(wallpapers_mod.WallpaperError)
def wallpaper_error(_request, exc: wallpapers_mod.WallpaperError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


@app.get("/api/wallpapers")
def wallpapers():
    """Ana ekran arka plan resimleri: yazılımla gelenler + ~/Pictures/Arka Planlar (backend/wallpapers.py)."""
    return {"items": wallpapers_mod.items(), "folder": "Resimler / Arka Planlar"}


@app.get("/api/wallpapers/u/{name}")
async def wallpaper_user(name: str, size: str = "full"):
    path = await asyncio.to_thread(wallpapers_mod.rendered, name, size)
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=31536000"})


@app.post("/api/wallpapers/upload")
async def wallpaper_upload(request: Request, name: str = "resim.jpg"):
    """Telefondan / bilgisayardan resim yükle (gövde: dosyanın kendisi)."""
    data = await request.body()
    item = await asyncio.to_thread(wallpapers_mod.save_upload, name, data)
    hub.publish("wallpapers", {"t": time.time()})
    return item


@app.delete("/api/wallpapers/u/{name}")
async def wallpaper_delete(name: str):
    res = await asyncio.to_thread(wallpapers_mod.delete, name)
    if settings_store.get("home").get("wallpaper") == res["id"]:     # ekrandaki resim silindi: varsayılan renklere dön
        saved = settings_store.put("home", {"wallpaper": ""})
        hub.publish("settings", {"section": "home", "values": saved})
    hub.publish("wallpapers", {"t": time.time()})
    return res


@app.get("/api/settings/{section}")
def get_settings(section: str):
    if section not in settings_store.DEFAULTS:
        raise HTTPException(404, "Bilinmeyen ayar bölümü")
    return settings_store.get(section)


@app.put("/api/settings/{section}")
async def put_settings(section: str, values: dict):
    if section not in settings_store.DEFAULTS:
        raise HTTPException(404, "Bilinmeyen ayar bölümü")
    saved = settings_store.put(section, values)
    hub.publish("settings", {"section": section, "values": saved})   # açık ekranlar hemen uygulasın
    if section == "screen":
        screen.apply()
    if section == "dlna":
        await dlna.apply()
    if section == "airplay":
        await airplay.apply()
    if section == "spconnect":
        await spconnect.apply()
    if section == "playback":
        await playback.apply()
    if section == "apps":
        await webapps.apply_float()
    if section == "handset":
        _publish_remote()
    if section == "fm":
        hub.publish("fm", fm.state())                # hafızalar değişti: kumanda listesi / ileri-geri
    if section == "display":
        await display.apply("ayar")
    return saved


class BrightnessPreview(BaseModel):
    pct: Optional[int] = None       # kaydırıcı sürüklenirken gösterilecek parlaklık; yoksa önizleme biter


class AwakeBody(BaseModel):
    on: bool


@app.post("/api/screen/awake")
async def screen_awake(body: AwakeBody):              # async: parlaklık geçişi olay döngüsünde çalışır
    """Ekran koruyucu açık (birkaç sn'de bir tekrarlanır): ekran kısılmasın."""
    screen.keep_awake(body.on)
    return {"on": body.on}


@app.post("/api/screen/preview")
async def screen_preview(body: BrightnessPreview):
    if body.pct is None:
        screen.end_preview()
    else:
        screen.preview(max(0, min(100, body.pct)))
    return screen.state()


# ------------------------------------------------------------------ WiFi
@app.exception_handler(wifi.WifiError)
def wifi_error(_request, exc: wifi.WifiError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


class ConnectBody(BaseModel):
    ssid: str
    password: Optional[str] = None
    hidden: bool = False


class EnableBody(BaseModel):
    enabled: bool


class IpBody(BaseModel):
    mode: str
    address: Optional[str] = None
    prefix: int = 24
    gateway: Optional[str] = None
    dns: list[str] = []


@app.get("/api/wifi/status")
def wifi_status():
    return wifi.status_with_ethernet()


@app.get("/api/wifi/summary")
def wifi_summary():
    return wifi.summary()


@app.get("/api/wifi/networks")
def wifi_networks(rescan: bool = False):
    return wifi.networks(rescan)


@app.post("/api/wifi/enable")
def wifi_enable(body: EnableBody):
    return wifi.set_enabled(body.enabled)


@app.post("/api/wifi/connect")
def wifi_connect(body: ConnectBody):
    return wifi.connect(body.ssid, body.password, body.hidden)


class ForgetBody(BaseModel):
    ssid: str


@app.post("/api/wifi/forget")
def wifi_forget(body: ForgetBody, request: Request):
    """Kayıtlı ağı unut. Yalnız cihazın kendi ekranından: ağdan gelen istek bağlantıyı koparıp cihazı erişilmez bırakabilir."""
    if request.client and request.client.host not in ("127.0.0.1", "::1"):
        raise HTTPException(403, "Yalnız cihaz ekranından")
    return wifi.forget(body.ssid)


@app.post("/api/wifi/disconnect")
def wifi_disconnect():
    return wifi.disconnect()


@app.post("/api/wifi/ip")
def wifi_ip(body: IpBody):
    return wifi.set_ip(body.mode, body.address, body.prefix, body.gateway, body.dns)


# ------------------------------------------------------------------ radyo
# ------------------------------------------------------------------ müzik çalar
@app.exception_handler(MusicError)
def music_error(_request, exc: MusicError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


class FolderBody(BaseModel):
    path: str
    file: Optional[str] = None


class MusicPlayBody(BaseModel):
    pos: Optional[int] = None


class SeekBody(BaseModel):
    seconds: float


class OptionBody(BaseModel):
    on: bool


class SongFavBody(BaseModel):
    file: str
    on: bool


@app.get("/api/music")
async def music_state():
    return music.last or await music.publish()


@app.get("/api/music/folders")
async def music_folders():
    out = await music.folders()
    out["playlists"] = await music.playlists_list()
    try:                                                    # sürücüde ses CD'si varsa: klasör listesinin başında seçenek
        d = (await disc.info()).get("disc")
        if d and d.get("kind") == "audio" and not d.get("demo"):
            out["cd"] = {"album": d.get("album"), "artist": d.get("artist"), "tracks": len(d.get("tracks") or []),
                         "duration": d.get("duration")}
    except Exception as e:  # noqa: BLE001
        log.info("CD bilgisi okunamadı: %s", e)
    return out


@app.get("/api/music/library/artists")
async def music_artists():
    """Sanatçılar (şarkı etiketlerinden): ad, şarkı ve albüm sayısı."""
    return await music.artists()


@app.get("/api/music/library/albums")
async def music_albums():
    """Albümler (en az 2 şarkılı): ad, sanatçı, yıl, kapak dosyası."""
    return await music.albums()


@app.get("/api/remote/hid")
def remote_hid():
    """Bağlı Bluetooth / USB kumandalar ve klavyeler."""
    return hid_remote.state()


class ShareBody(BaseModel):
    url: str


@app.post("/api/share")
async def share(body: ShareBody):
    """Telefonun "Paylaş" menüsünden gelen bağlantı: YouTube / YouTube Music / Spotify / SoundCloud bağlantısı ekranda
    ilgili uygulamada açılır (Android uygulaması). Radyo / müzik çalıyorsa durur."""
    try:
        return await webapps.open_url(body.url)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


UPLOAD_MAX = 1024 * 1024 * 1024          # tek dosya en çok 1 GB
UPLOAD_EXT = {".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wav", ".aiff", ".aif", ".wma", ".alac", ".dsf", ".dff"}


@app.post("/api/music/upload")
async def music_upload(request: Request, name: str):
    """Telefondan şarkı yükleme (Android uygulaması): gövde dosyanın kendisi. "Telefondan" klasörüne yazılır: önce SSD,
    yoksa USB bellek, yoksa dahili hafıza. Bitince kütüphane taranır; aynı adda dosya varsa "ad (2).uzantı" olur."""
    base = os.path.basename(name or "").strip()
    if not base or base.startswith(".") or os.path.splitext(base)[1].lower() not in UPLOAD_EXT:
        raise HTTPException(400, "Desteklenmeyen dosya türü")
    roots = [r for r in file_ops.roots() if r.get("writable")]
    if not roots:
        raise HTTPException(507, "Yazılabilir disk yok")
    root = roots[0]
    if root["id"] == "internal":
        folder, mpd_path = Path.home() / "Music" / "Telefondan", "Telefondan"
    else:
        folder, mpd_path = Path(root["id"]) / "Telefondan", root["name"] + "/Telefondan"
    folder.mkdir(parents=True, exist_ok=True)
    stem, ext = os.path.splitext(base)
    target, n = folder / base, 2
    while target.exists():
        target, n = folder / f"{stem} ({n}){ext}", n + 1
    tmp, size = target.with_name("." + target.name + ".part"), 0
    try:
        with open(tmp, "wb") as f:
            async for chunk in request.stream():
                size += len(chunk)
                if size > UPLOAD_MAX:
                    raise HTTPException(413, "Dosya çok büyük (en çok 1 GB)")
                f.write(chunk)
        if not size:
            raise HTTPException(400, "Boş dosya")
        tmp.replace(target)
    finally:
        if tmp.exists():
            tmp.unlink()
    await storage._update_db(mpd_path)
    return {"ok": True, "file": mpd_path + "/" + target.name, "disk": root["name"], "size": size}


class CallBody(BaseModel):
    active: bool


_call_volume = None


@app.post("/api/call")
async def phone_call(body: CallBody):
    """Telefonda arama başladı / bitti (Android uygulaması): ses kısılır (en çok %8), bitince eski seviyeye döner."""
    global _call_volume
    cur = radio.volume_state()
    if body.active:
        if _call_volume is None and not cur.get("muted") and (cur.get("volume") or 0) > 8:
            _call_volume = cur["volume"]
            await radio.set_volume(8, source="mobile")
    elif _call_volume is not None:
        v, _call_volume = _call_volume, None
        await radio.set_volume(v, source="mobile")
    return {"active": body.active, "restore": _call_volume}


@app.get("/api/services")
def services_list():
    """Dış servis adresleri (Ayarlar > Sistem > Dış servisler): ad, açıklama, şu anki ve varsayılan adres."""
    return services.listing()


class ServiceTestBody(BaseModel):
    id: str
    value: str = ""


@app.post("/api/services/test")
async def services_test(body: ServiceTestBody):
    """Adrese küçük bir istek atar: çalışıyor mu, kaç ms sürdü."""
    try:
        return await asyncio.to_thread(services.test, body.id, body.value)
    except KeyError:
        raise HTTPException(404, "Bilinmeyen servis")


@app.get("/api/music/library/genres")
async def music_genres():
    """Türler: ad, şarkı sayısı, kapak dosyası."""
    return await music.genres()


@app.get("/api/music/library/years")
async def music_years():
    """Yıllar (yeniden eskiye): yıl, on yıl, şarkı sayısı."""
    return await music.years()


@app.get("/api/music/library/recent")
async def music_recent():
    """Yeni eklenen albümler."""
    return await music.recent()


@app.get("/api/music/library/set")
async def music_lib_set(key: str):
    """Tür / yıl sayfası: şarkılar."""
    try:
        return await music.set_detail(key)
    except MusicError as e:
        raise HTTPException(e.status, str(e))


@app.get("/api/music/library/artist")
async def music_lib_artist(name: str):
    """Sanatçı sayfası: albümleri ve tek şarkıları (single). (/api/music/artist = sanatçı bilgisi, lyrics.py)"""
    try:
        return await music.artist(name)
    except MusicError as e:
        raise HTTPException(e.status, str(e))


@app.get("/api/music/queue")
async def music_queue():
    return await music.queue()


@app.post("/api/music/folder")
async def music_folder(body: FolderBody):
    await _close_app_for_playback()
    r = await music.play_folder(body.path, body.file)
    hub.publish("play_request", {"src": "music", "t": time.time()})     # ekran Müzik Çalar'a geçsin (app/follow-source.js)
    return r


@app.post("/api/music/play")
async def music_play(body: MusicPlayBody):
    await _close_app_for_playback()
    r = await music.play(body.pos)
    hub.publish("play_request", {"src": "music", "t": time.time()})
    return r


@app.post("/api/music/pause")
async def music_pause():
    return await music.pause()


@app.post("/api/music/toggle")
async def music_toggle():
    if music.last and music.last.get("state") != "play":     # devam ettiriliyor (duraklatma değil)
        await _close_app_for_playback()
    return await music.toggle()


@app.post("/api/music/next")
async def music_next():
    await _close_app_for_playback()
    return await music.step(1)


@app.post("/api/music/prev")
async def music_prev():
    await _close_app_for_playback()
    return await music.step(-1)


@app.post("/api/music/seek")
async def music_seek(body: SeekBody):
    return await music.seek(body.seconds)


class CdPlayBody(BaseModel):
    track: Optional[int] = None


@app.post("/api/music/cd")
async def music_cd(body: Optional[CdPlayBody] = None):
    """Sürücüdeki ses CD'sini doğrudan çal (kopyalamadan)."""
    if disc.job and disc.job.get("running"):
        # sürücüyü aynı anda iki program okuyamaz: kopyalama sürerken çalma "Bad track number" hatası veriyordu
        return JSONResponse({"error": "CD kopyalanıyor; doğrudan çalmak için kopyalamanın bitmesini bekle"}, status_code=409)
    info = await disc.info()
    await asyncio.to_thread(set_cd_speed)
    try:
        return await music.play_cd(info.get("disc"), body.track if body else None)
    except MusicError as e:
        return JSONResponse({"error": str(e)}, status_code=getattr(e, "status", 400))


class RemoveBody(BaseModel):
    pos: int
    file: str


class PlaylistBody(BaseModel):
    name: Optional[str] = None
    files: Optional[list[str]] = None       # yeni liste: ilk şarkılar
    add: Optional[list[str]] = None
    remove: Optional[list[str]] = None


@app.get("/api/music/playlists")
async def music_playlists():
    return {"playlists": await music.playlists_list()}


@app.post("/api/music/playlists")              # {option} yolundan önce olmalı
def music_playlist_create(body: PlaylistBody):
    return music.pl_create(body.name, body.files)


@app.put("/api/music/playlists/{pid}")
def music_playlist_update(pid: str, body: PlaylistBody):
    return music.pl_update(pid, body.name, body.add, body.remove)


@app.delete("/api/music/playlists/{pid}")
def music_playlist_delete(pid: str):
    return music.pl_delete(pid)


@app.post("/api/music/remove")                 # {option} yolundan önce olmalı
async def music_remove(body: RemoveBody):
    return await music.remove(body.pos, body.file)


@app.post("/api/music/{option}")
async def music_option(option: str, body: OptionBody):
    return await music.set_option(option, body.on)


@app.put("/api/music/favorite")
def music_favorite(body: SongFavBody):
    return music.set_favorite(body.file, body.on)


@app.get("/api/music/lyrics")
async def music_lyrics(file: str, title: str = "", artist: str = "", duration: float = 0):
    """Şarkı sözleri: .lrc / gömülü etiket, yoksa internetten (backend/lyrics.py)."""
    return await lyrics_mod.lyrics(file, title, artist, duration)


@app.get("/api/music/artist")
async def music_artist(name: str, alt: str = ""):
    return await lyrics_mod.artist(name, alt)


@app.get("/api/music/cover")
async def music_cover(file: str):
    art = await music.cover(file)
    if not art:
        raise HTTPException(404, "Kapak yok")
    return Response(art[1], media_type=art[0], headers={"Cache-Control": "max-age=86400"})


@app.get("/api/music/thumb")
async def music_thumb(file: str):
    data = await music.thumb(file)
    if not data:
        raise HTTPException(404, "Kapak yok")
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "max-age=604800"})


# ------------------------------------------------------------------ ESP32 kumanda: kapak / logo
def _rgb565(data, size, fit):
    """Resim -> tam size x size ham RGB565 (kucuk-endian, LVGL'nin bellekteki bicimi). fit: kare kirp (kapak);
    degilse kirpmadan ortala, kenarlar koyu zemin (istasyon logosu)."""
    import io
    import numpy as np
    from PIL import Image, ImageOps
    img = Image.open(io.BytesIO(data)).convert("RGBA")
    if fit:
        img = ImageOps.fit(img.convert("RGB"), (size, size), Image.LANCZOS)
    else:
        img.thumbnail((size, size), Image.LANCZOS)
        bg = Image.new("RGB", (size, size), (37, 42, 49))            # EEZ liste zemini 0x252a31
        bg.paste(img, ((size - img.width) // 2, (size - img.height) // 2), img)
        img = bg
    a = np.asarray(img, dtype=np.uint16)
    px = ((a[..., 0] >> 3) << 11) | ((a[..., 1] >> 2) << 5) | (a[..., 2] >> 3)
    return px.astype("<u2").tobytes()


@app.get("/api/remote/firmware")
async def remote_firmware_info():
    """Kumanda (ESP32) için yayındaki yazılım (Kumanda klasöründeki en yüksek sürüm): {version, size, md5, date, file, bad}."""
    return await asyncio.to_thread(remote_fw.info)


@app.get("/api/remote/firmware.bin")
async def remote_firmware_bin():
    p = await asyncio.to_thread(remote_fw.path)
    if not p:
        raise HTTPException(404, "Yayında kumanda yazılımı yok")
    return FileResponse(p, media_type="application/octet-stream")


@app.post("/api/remote/firmware")
async def remote_firmware_upload(request: Request):
    """Web kumandasından yazılım yükle (gövde: firmware.bin): Kumanda klasörüne kumanda-v<sürüm>.bin olarak yazılır."""
    try:
        out = await asyncio.to_thread(remote_fw.save, await request.body())
    except remote_fw.FirmwareError as e:
        return JSONResponse({"error": str(e)}, status_code=400)
    hub.publish("remote_fw", out)
    return out


@app.get("/api/remote/cover")
async def remote_cover(kind: str, size: int = 104, file: str = "", id: str = ""):
    """Kumanda (ESP32) icin kapak: kind=music&file=... (sarki kapagi), kind=radio&id=... (istasyon logosu) ya da
    kind=fm&id=<istasyon adi> (Web Radyo listesinden ada uyan logo).
    Yanit: size x size ham RGB565 (kumanda JPEG cozmez); resim yoksa 204."""
    size = max(16, min(320, size))
    data, fit = None, kind == "music"
    if kind == "music" and file:
        art = await music.cover(file)
        data = art[1] if art else None
    elif kind == "radio" and id:
        st = next((x for x in load_stations() if x["id"] == id), None)
        if st and st.get("logo") and (LOGOS_DIR / st["logo"]).is_file():
            data = (LOGOS_DIR / st["logo"]).read_bytes()
    elif kind == "fm" and id:                    # id: FM istasyon adı (RDS / hafıza) -> Web Radyo logosu
        logo = _fm_logo(id)
        if logo and (LOGOS_DIR / logo).is_file():
            data = (LOGOS_DIR / logo).read_bytes()
    if not data:
        return Response(status_code=204)
    try:
        raw = await asyncio.to_thread(_rgb565, data, size, fit)
    except Exception as e:  # noqa: BLE001 - bozuk resim
        log.info("kumanda kapagi hazirlanamadi: %s", e)
        return Response(status_code=204)
    return Response(raw, media_type="application/octet-stream", headers={"Cache-Control": "no-store"})


# ------------------------------------------------------------------ video
class VideoIdBody(BaseModel):
    id: str


class VideoPosBody(BaseModel):
    id: str
    position: float
    duration: Optional[float] = None


@app.get("/api/video/list")
async def video_list():
    return await videos.list()


@app.get("/api/video/file/{vid:path}")
def video_file(vid: str):
    path = videos.path_of(vid)
    if not path:
        raise HTTPException(404, "Video bulunamadı")
    return FileResponse(path)          # Range destekli: ileri-geri sarma


@app.get("/api/video/thumb/{vid:path}")
async def video_thumb(vid: str):
    jpg = await videos.thumb(vid)
    if not jpg:
        raise HTTPException(404, "Önizleme yok")
    return FileResponse(jpg, media_type="image/jpeg", headers={"Cache-Control": "max-age=604800"})


@app.post("/api/video/start")
async def video_start(body: VideoIdBody):
    return await videos.start(body.id)


@app.post("/api/video/stop")
def video_stop():
    return videos.stop()


@app.put("/api/video/position")
def video_position(body: VideoPosBody):
    return videos.set_position(body.id, body.position, body.duration)


# ------------------------------------------------------------------ VU metre / spektrum
class VizBody(BaseModel):
    on: bool


@app.post("/api/viz")
def viz(body: VizBody):
    """Ekranda gösterge açık (her birkaç sn'de tekrarlanır) / kapandı: seviye yayını buna göre."""
    levels.keepalive() if body.on else levels.release()
    return {"on": body.on}


# ------------------------------------------------------------------ kumanda
class LearnBody(BaseModel):
    func: str


@app.get("/api/remote")
def remote_state():
    return remote.state()


@app.post("/api/remote/learn")
async def remote_learn(body: LearnBody):
    """Bir sonraki kumanda tuşunu bu işleve öğret (en çok ~12 sn bekler)."""
    try:
        return await remote.learn(body.func)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/remote/cancel")
def remote_cancel():
    return remote.cancel_learn()


class TypingBody(BaseModel):
    on: bool


@app.get("/api/ui/homefx.jpg")
def ui_homefx():
    """Alttan çekme hareketi: kapanan uygulamanın son ekran görüntüsü (kiosk küçültüp kaybeder)."""
    if not edge_gesture.snap:
        raise HTTPException(404, "yok")
    return Response(edge_gesture.snap, media_type="image/jpeg", headers={"Cache-Control": "no-store"})


@app.get("/api/keyboard/history")
def keyboard_history():
    """Ekran klavyesi önerileri: önceki e-posta adresleri / aramalar (Ayarlar > Klavye > Öneriler kapalıysa boş)."""
    return kb_history.items() if settings_store.get("keyboard").get("suggest", True) else []


@app.post("/api/keyboard/history")
def keyboard_history_add(entry: dict):
    if settings_store.get("keyboard").get("suggest", True):
        kb_history.add(entry)
    return {"ok": True}


@app.delete("/api/keyboard/history")
def keyboard_history_clear():
    kb_history.clear()
    return {"ok": True}


@app.post("/api/ui/click")
async def ui_click():
    """Ekran klavyesi tuş sesi (Ayarlar > Klavye > Tuş Sesi açıksa çalar)."""
    await ui_sound.click()
    return {"ok": True}


@app.post("/api/remote/typing")
def remote_typing(body: TypingBody):
    """Ana arayüz: ekran klavyesi açık/kapalı (açıkken kumanda rakamları yazı yazar)."""
    remote.typing = body.on
    return {"typing": remote.typing}


@app.post("/api/remote/press")
async def remote_press(body: LearnBody):
    """Kumanda tuşuna basılmış gibi yap (deneme / hata ayıklama)."""
    if body.func not in remote.state()["functions"]:
        raise HTTPException(400, "Bilinmeyen tuş")
    hub.publish("input", {"event": "remote", "key": body.func, "code": None})
    await remote.act(body.func)
    return {"ok": True}


@app.delete("/api/remote")
def remote_reset():
    return remote.reset()


# ------------------------------------------------------------------ saat
@app.exception_handler(clock.ClockError)
def clock_error(_request, exc: clock.ClockError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


class NtpBody(BaseModel):
    on: bool


class TzBody(BaseModel):
    timezone: str


class TimeBody(BaseModel):
    date: str
    time: str


@app.get("/api/clock")
async def clock_state():
    return await clock.state()


@app.put("/api/clock/ntp")
async def clock_ntp(body: NtpBody):
    return await clock.set_ntp(body.on)


@app.put("/api/clock/timezone")
async def clock_tz(body: TzBody):
    st = await clock.set_timezone(body.timezone)
    hub.publish("clock", st)            # ekranlar saati yeni dilime göre yazsın
    return st


@app.put("/api/clock/time")
async def clock_time(body: TimeBody):
    st = await clock.set_time(body.date, body.time)
    hub.publish("clock", st)
    return st


@app.exception_handler(StorageError)
def storage_error(_request, exc: StorageError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


class PartBody(BaseModel):
    part: str


@app.get("/api/relay")
def relay_state():
    return relay.state()


@app.get("/api/storage")
async def storage_state():
    return await storage.info()


async def _release_volume(vol):
    """Çıkarılacak birimden çalan müzik varsa durdur (dosya açıkken ayrılamaz)."""
    song = radio.last_song or {}
    if (song.get("file") or "").startswith(vol + "/"):
        await radio._mpd("stop")
    hub.publish("storage_eject", {"volume": vol})       # ekran: o birimden oynayan video durur


# ---------------------------------------------------------------- CD / DVD kopyalama (backend/disc.py)
class DiscStartBody(BaseModel):
    dest: str
    folder: Optional[str] = None
    format: str = "flac"
    tracks: Optional[list[int]] = None
    path: str = ""
    flat: bool = False                       # doğrudan seçilen klasöre (müzik çalardaki "indir")
    names: Optional[dict[str, str]] = None   # {parça no: dosya adı}


class DiscDemoBody(BaseModel):
    kind: Optional[str] = None


def _disc_err(e):
    return JSONResponse({"error": str(e)}, status_code=400)


@app.get("/api/disc")
async def disc_info():
    return await disc.info()


@app.post("/api/disc/start")
async def disc_start(body: DiscStartBody):
    try:
        await music.release_cd()        # CD çalıyorsa önce bırak: sürücüyü aynı anda iki program okuyamaz
    except Exception as e:  # noqa: BLE001
        log.info("CD çalma durdurulamadı: %s", e)
    try:
        return await disc.start(body.dest, body.folder, body.format, body.tracks, body.path, body.flat, body.names)
    except ValueError as e:
        return _disc_err(e)


@app.post("/api/disc/{action}")
async def disc_action(action: str, body: Optional[DiscDemoBody] = None):
    try:
        if action == "pause":
            return disc.pause()
        if action == "resume":
            return disc.resume()
        if action == "cancel":
            return disc.cancel()
        if action == "clear":
            disc.clear()
            return await disc.info()
        if action == "eject":
            try:
                await music.release_cd()        # CD çalıyorsa önce bırak: MPD sürücüyü tutarken tepsi açılmaz
            except Exception as e:  # noqa: BLE001
                log.info("CD çalma durdurulamadı: %s", e)
            return await disc.eject()
        if action == "demo":
            return await disc.set_demo(body.kind if body else None)
    except ValueError as e:
        return _disc_err(e)
    return JSONResponse({"error": "Bilinmeyen işlem"}, status_code=404)


# ---------------------------------------------------------------- FM radyo (backend/fm_radio.py, Si4703)
class FmBody(BaseModel):
    freq: float | None = None
    up: bool = True
    delta: int = 1
    on: bool = True
    mono: bool = False


def _fm_err(e):
    return JSONResponse({"error": str(e)}, status_code=409)


@app.get("/api/fm")
def fm_state():
    return fm.state()


@app.get("/api/fm/list")
def fm_list():
    """Kumanda (ESP32) FM listesi: hafızalar + taranmış istasyonlar."""
    return {"stations": fm.list_items()}


def _norm_station(s):
    """FM adı ile Web Radyo adını eşleştirmek için (fmradio.js'deki norm ile aynı)."""
    s = (s or "").lower().replace("İ", "i").replace("i̇", "i")
    for a, b in (("ç", "c"), ("ğ", "g"), ("ı", "i"), ("ö", "o"), ("ş", "s"), ("ü", "u")):
        s = s.replace(a, b)
    s = re.sub(r"[^a-z0-9]", "", s)
    s = re.sub(r"^(radyo|radio)", "", s)
    return re.sub(r"(fm|radyo|radio)$", "", s)


def _fm_logo(name):
    """FM istasyon adına (RDS / hafıza) uyan Web Radyo logosu: ad aynı ya da en çok 1 harf farklı uzunlukta."""
    n = _norm_station(name)
    if len(n) < 3:
        return None
    best, bd = None, 99
    for st in load_stations():
        if not st.get("logo"):
            continue
        m = _norm_station(st.get("name"))
        if m and (m.startswith(n) or n.startswith(m)) and abs(len(m) - len(n)) <= 1 and abs(len(m) - len(n)) < bd:
            best, bd = st["logo"], abs(len(m) - len(n))
    return best


@app.post("/api/fm/{action}")
async def fm_action(action: str, body: FmBody | None = None):
    b = body or FmBody()
    try:
        if action == "power":
            await asyncio.to_thread(fm.power, b.on)
        elif action == "tune" and b.freq is not None:
            await asyncio.to_thread(fm.tune, b.freq)
        elif action == "step":
            await asyncio.to_thread(fm.step, b.delta)
        elif action == "seek":
            await asyncio.to_thread(fm.seek, b.up)
        elif action == "preset":
            await asyncio.to_thread(fm.preset, b.delta)
        elif action == "mono":
            await asyncio.to_thread(fm.set_mono, b.mono)
        elif action == "scan":
            if fm.busy:
                return _fm_err("Alıcı meşgul")
            asyncio.get_running_loop().run_in_executor(None, _fm_scan_safe)
        elif action == "scan-stop":
            fm.scan_cancel = True
        elif action == "detect":
            await asyncio.to_thread(fm.detect)
        else:
            return JSONResponse({"error": "Bilinmeyen işlem"}, status_code=404)
    except (RuntimeError, OSError) as e:
        return _fm_err(e)
    return fm.state()


def _fm_scan_safe():
    try:
        fm.scan()
    except (RuntimeError, OSError) as e:
        logging.getLogger("fm").warning("FM tarama hatası: %s", e)


@app.get("/api/aux/status")
def aux_status():
    """AUX girişleri: ses kartı (TLV320AIC3104 ADC) takılı mı, girişlerde sinyal var mı (kart gelince doldurulacak)."""
    try:
        cards = Path("/proc/asound/cards").read_text().lower()
    except OSError:
        cards = ""
    present = "aic3" in cards or "tlv320" in cards
    return {"present": present, "signal": [False, False]}


# ---------------------------------------------------------------- dosya yöneticisi (backend/files.py)
class MkdirBody(BaseModel):
    root: str
    path: str = ""
    name: str


class RenameBody(BaseModel):
    root: str
    path: str
    name: str


class DeleteBody(BaseModel):
    root: str
    paths: list[str]


class TransferBody(BaseModel):
    op: str
    src_root: str
    paths: list[str]
    dst_root: str
    dst_path: str = ""


@app.get("/api/files/roots")
def files_roots():
    return file_ops.roots()


@app.post("/api/files/mkdir")
def files_mkdir(body: MkdirBody):
    return file_ops.mkdir(body.root, body.path, body.name)


@app.post("/api/files/rename")
def files_rename(body: RenameBody):
    return file_ops.rename(body.root, body.path, body.name)


@app.post("/api/files/delete")
def files_delete(body: DeleteBody):
    return file_ops.delete(body.root, body.paths)


@app.post("/api/files/transfer")
async def files_transfer(body: TransferBody):
    return await file_jobs.start(body.op, body.src_root, body.paths, body.dst_root, body.dst_path)


@app.get("/api/files/job")
def files_job():
    return {"job": file_jobs.job}


@app.post("/api/files/job/{action}")
def files_job_action(action: str):
    fn = {"pause": file_jobs.pause, "resume": file_jobs.resume, "cancel": file_jobs.cancel, "clear": file_jobs.clear}.get(action)
    if not fn:
        return JSONResponse({"error": "Bilinmeyen işlem"}, status_code=404)
    return {"job": fn()}


@app.get("/api/storage/browse")
def storage_browse(root: str, path: str = ""):
    return browse_dir(root, path)


@app.get("/api/storage/search")
async def storage_search(root: str, q: str, path: str = ""):
    """Dosya / klasör adına göre arama + müzik etiketlerine (şarkı adı, sanatçı, albüm) göre arama.
    Etiket araması MPD kütüphanesinden gelir: dosya adı başka olsa da şarkı adıyla bulunur."""
    out = await asyncio.to_thread(search_dir, root, path, q)
    try:
        out["results"] += await _tag_search(root, path, q, {(r["dir"], r["name"]) for r in out["results"]})
    except Exception as e:  # noqa: BLE001
        log.warning("etiket araması yapılamadı: %s", e)
    return out


async def _tag_search(root, path, q, have):
    words = [w for w in q.split() if w]
    if not words:
        return []
    args = []
    for w in words:
        args += ["any", w]
    from storage import MUSIC_DIR, mounted
    vols = {v["path"]: name for name, v in mounted().items()}
    if root == "internal":
        prefix, base = "", str(MUSIC_DIR)                  # dahili: ~/Music altındaki (diske bağlantı olmayan) dosyalar
        rel_base = "Music"
    elif root in vols:
        prefix, base, rel_base = vols[root] + "/", root, ""
    else:
        return []
    sub = (path or "").strip("/")
    found = []
    for song in (await radio._mpd("search", *args))[:300]:
        f = song.get("file", "")
        if "://" in f or not f.startswith(prefix):
            continue
        rel = f[len(prefix):]
        if root == "internal":
            if rel.split("/", 1)[0] in vols.values():
                continue                                    # ~/Music içindeki disk bağlantıları: o diskin kendi kökünde aranır
            rel = rel_base + "/" + rel
        if sub and not (rel + "/").startswith(sub + "/"):
            continue
        d, _, name = rel.rpartition("/")
        if (d, name) in have:
            continue
        full = os.path.join(base if root != "internal" else str(Path.home()), rel)
        try:
            st = os.stat(full)
        except OSError:
            continue
        title = song.get("title") if isinstance(song.get("title"), str) else None
        artist = song.get("artist") if isinstance(song.get("artist"), str) else None
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
        found.append({"name": name, "type": "audio", "ext": ext, "size": st.st_size, "mtime": st.st_mtime, "dir": d,
                      "tag": " — ".join(x for x in (title, artist) if x) or None})
    return found


class FormatBody(BaseModel):
    disk: str
    fs: str
    label: str = ""


@app.get("/api/storage/health")
async def storage_health():
    """Disk sağlığı (SMART): sağlık yüzdesi, yazılan veri, çalışma süresi, sıcaklık, hata sayaçları."""
    return await storage.health()


@app.get("/api/storage/format")
def storage_format_state():
    return {"ready": storage.format_ready(), "job": getattr(storage, "_fmt", None)}


@app.post("/api/storage/format")
async def storage_format(body: FormatBody):
    async def stop_playback(vol):
        song = radio.last_song or {}
        if (song.get("file") or "").startswith(vol + "/"):
            await radio._mpd("stop")
        hub.publish("storage_eject", {"volume": vol})
    try:
        return await storage.format_disk(body.disk, body.fs, body.label, before=stop_playback)
    except StorageError as e:
        return JSONResponse({"error": str(e)}, status_code=getattr(e, "status", 400))


@app.post("/api/storage/eject")
async def storage_eject(body: PartBody):
    return await storage.eject(body.part, before=_release_volume)


@app.post("/api/storage/mount")
async def storage_mount(body: PartBody):
    return await storage.mount(body.part)


@app.exception_handler(RadioError)
def radio_error(_request, exc: RadioError):
    return JSONResponse({"error": exc.message}, status_code=exc.status)


class PlayBody(BaseModel):
    id: Optional[str] = None


class FavoriteBody(BaseModel):
    id: str
    favorite: bool


class VolumeBody(BaseModel):
    volume: Optional[int] = None         # 0-100
    delta: Optional[int] = None          # göreli değişim, 0-100 ölçeğinde (ör. encoder/kumanda +2 / -2)
    source: str = "api"                  # encoder/button/remote: ses göstergesi açılır


class StationBody(BaseModel):
    name: str
    url: str
    genre: str = ""


@app.get("/api/radio/hls/{key}")
async def radio_hls(key: str, request: Request):
    """HLS aktarıcısı (hls_proxy.py): MPD bu adresten düz AAC akışı çeker. İstenirse ICY ile şarkı adı."""
    if not hls_proxy.session(key):
        raise HTTPException(404, "Bilinmeyen yayın")
    icy = request.headers.get("icy-metadata") == "1"
    headers = {"Cache-Control": "no-cache", "icy-name": "STM.audio HLS"}
    if icy:
        headers["icy-metaint"] = str(hls_proxy.ICY_METAINT)
    return StreamingResponse(hls_proxy.stream(key, icy), media_type="audio/aac", headers=headers)


@app.get("/api/radio/events")
def radio_events(lines: int = 200):
    """Kalıcı radyo olay kaydının son satırları (kopma, oturum yenileme...)."""
    try:
        return {"lines": hls_proxy.EVENTS.read_text(encoding="utf-8").splitlines()[-max(1, min(lines, 2000)):]}
    except OSError:
        return {"lines": []}


@app.get("/api/radio")
async def radio_all():
    return {"stations": [public_station(s) for s in load_stations()], "state": await radio.snapshot()}


async def _close_app_for_playback():
    """Radyo / müzik çalmaya başlarken açık uygulama (Spotify, YouTube Music...) kapanır: ikisi birden çalmasın ve ekran
    oynatıcı sayfasını gösterebilsin (uygulama penceresi ekranı kaplıyor)."""
    if webapps.current:
        await webapps.close()


@app.post("/api/radio/play")
async def radio_play(body: PlayBody):
    await _close_app_for_playback()
    r = await radio.play(body.id)
    hub.publish("play_request", {"src": "radio", "t": time.time()})     # ekran Web Radyo'ya geçsin (app/follow-source.js)
    return r


@app.post("/api/radio/stop")
async def radio_stop():
    sleep_timer.cancel()               # radyo elle durdurulunca uyku zamanlayıcısı da kapanır
    return await radio.stop()


@app.post("/api/radio/next")
async def radio_next():
    await _close_app_for_playback()
    return await radio.step(1)


@app.post("/api/radio/prev")
async def radio_prev():
    await _close_app_for_playback()
    return await radio.step(-1)


@app.post("/api/radio/favorite")
async def radio_favorite(body: FavoriteBody):
    # dizinden geçici çalınan istasyona kalp: önce listeye eklenir (logosuyla), sonra favori yapılır
    if body.id.startswith("dir:") and body.favorite:
        st = await asyncio.to_thread(station_dir.add, radio, body.id[4:])
        r = radio.set_favorite(st["id"], True)
        await radio._notify()
        return r
    return radio.set_favorite(body.id, body.favorite)


@app.post("/api/radio/stations")
def radio_add_station(body: StationBody):
    return radio.add_station(body.name, body.url, body.genre)


class DirectoryAdd(BaseModel):
    uuid: str
    play: bool = False


@app.get("/api/hardware-health")
async def hardware_health_state():
    """Donanım sağlığı özeti (sıcaklık, besleme, diskler, internet); 30 sn'den eskiyse yeniden denetlenir."""
    return await hw_health.fresh()


@app.get("/api/radio/history")
def radio_history_list(limit: int = 200):
    """Web radyoda çalan son şarkılar (en yeni önce)."""
    return radio_history.list(limit)


@app.delete("/api/radio/history")
def radio_history_clear():
    return radio_history.clear()


@app.exception_handler(RecorderError)
def recorder_error(_request, exc: RecorderError):
    return JSONResponse({"error": str(exc)}, status_code=exc.status)


@app.get("/api/recorder")
def recorder_state():
    """Radyo kaydı: sürüyor mu, kayıt yapılabilecek diskler."""
    return recorder.snapshot()


@app.post("/api/recorder/{action}")
async def recorder_action(action: str):
    if action == "start":
        return await recorder.start()
    if action == "stop":
        return await recorder.stop()
    raise HTTPException(404, "Bilinmeyen işlem")


# ---------------------------------------------------------------- radyo kaydı düzenleyici (cihaz ekranı)
class RecFileBody(BaseModel):
    disk: str
    name: str


class RecPlayBody(RecFileBody):
    start: float = 0
    end: Optional[float] = None


class RecSaveBody(RecFileBody):
    keep: list
    new_name: Optional[str] = None


@app.exception_handler(EditorError)
def rec_editor_error(_request, exc: EditorError):
    return JSONResponse({"error": str(exc)}, status_code=exc.status)


@app.get("/api/nightly")
def nightly_state():
    """Gece kontrolü: açık mı, çalışıyor mu, sonraki çalışma, geçmiş (son 30)."""
    return nightly_check.state()


@app.delete("/api/nightly/history")
def nightly_clear():
    """Gece kontrolü geçmişini temizle (kontrol sürerken 409)."""
    if not nightly_check.clear_history():
        raise HTTPException(409, "Kontrol sürüyor")
    return nightly_check.state()


@app.post("/api/nightly/run")
async def nightly_run():
    """Şimdi kontrol et (arka planda; bitince Live 'nightly')."""
    if not nightly_check.state()["running"]:
        asyncio.get_running_loop().create_task(nightly_check.run_once(manual=True))
    await asyncio.sleep(0.1)
    return nightly_check.state()


@app.get("/api/receditor")
async def rec_editor_list():
    return await rec_editor.list()


@app.get("/api/receditor/peaks")
async def rec_editor_peaks(disk: str, name: str):
    """Ses dalgası özeti (saniyede 20 bayt); hazır değilse 202 (hesaplanıyor, bitince 'rec_peaks' yayınlanır)."""
    data = await rec_editor.peaks(disk, name)
    if data is None:
        return JSONResponse({"pending": True}, status_code=202)
    return Response(data, media_type="application/octet-stream", headers={"Cache-Control": "no-store"})


@app.post("/api/receditor/play")
async def rec_editor_play(body: RecPlayBody):
    return await rec_editor.play(body.disk, body.name, body.start, body.end)


@app.post("/api/receditor/stop")
async def rec_editor_stop():
    return await rec_editor.stop_preview()


@app.post("/api/receditor/save")
async def rec_editor_save(body: RecSaveBody):
    return await rec_editor.save(body.disk, body.name, body.keep, body.new_name)


class RecRenameBody(RecFileBody):
    new_name: Optional[str] = None
    artist: Optional[str] = None
    title: Optional[str] = None
    cover_url: Optional[str] = None
    cover_remove: bool = False


@app.post("/api/receditor/rename")
async def rec_editor_rename(body: RecRenameBody):
    return await rec_editor.rename(body.disk, body.name, body.new_name, body.artist, body.title, body.cover_url, body.cover_remove)


@app.get("/api/receditor/covers")
async def rec_editor_covers(artist: str = "", title: str = "", kind: str = "song"):
    """Kapak adayları (iTunes, Deezer)."""
    return {"items": await rec_editor.cover_search(artist, title, kind)}


@app.get("/api/receditor/browse")
async def rec_editor_browse(disk: str = "", path: str = ""):
    """Ses Düzenleyici > Gözat: diskler ya da bir klasörün alt klasörleri ve ses dosyaları."""
    return await rec_editor.browse(disk or None, path)


@app.get("/api/receditor/info")
async def rec_editor_info(disk: str, name: str):
    return await rec_editor.info(disk, name)


@app.get("/api/receditor/folder")
async def rec_editor_folder(disk: str, path: str = ""):
    """Klasöre kapak ekleme için: şarkı sayısı, kapaklı sayısı, sanatçı / albüm önerisi."""
    return await rec_editor.folder_info(disk, path)


class RecFolderCoverBody(BaseModel):
    disk: str
    path: str = ""
    cover_url: str


@app.post("/api/receditor/folder_cover")
async def rec_editor_folder_cover(body: RecFolderCoverBody):
    return await rec_editor.folder_cover(body.disk, body.path, body.cover_url)


@app.get("/api/receditor/cover")
async def rec_editor_cover(disk: str, name: str):
    c = await rec_editor.cover(disk, name)
    if not c:
        raise HTTPException(404, "Kapak yok")
    return Response(content=c[1], media_type=c[0], headers={"Cache-Control": "no-store"})


@app.get("/api/receditor/tags")
async def rec_editor_tags(disk: str, name: str):
    return await rec_editor.tags(disk, name)


@app.post("/api/receditor/delete")
async def rec_editor_delete(body: RecFileBody):
    return await rec_editor.delete(body.disk, body.name)


@app.get("/api/radio/directory")
async def radio_directory(q: str = "", country: str = "", tag: str = "", offset: int = 0):
    """İstasyon dizininde (radio-browser.info) arama."""
    return await asyncio.to_thread(station_dir.search, q, country, tag, offset)


@app.post("/api/radio/directory/add")
async def radio_directory_add(body: DirectoryAdd):
    st = await asyncio.to_thread(station_dir.add, radio, body.uuid)
    if body.play:
        await radio.play(st["id"])
    else:
        await radio._notify()              # geçici çalınan eklendiyse ekran listedeki kayda geçsin (kalp, logo)
    return st


@app.get("/api/radio/directory/countries")
async def radio_directory_countries():
    """İstasyon dizinindeki ülkeler (istasyon sayısıyla)."""
    return await asyncio.to_thread(station_dir.countries)


class DirectoryPlay(BaseModel):
    uuid: str


@app.post("/api/radio/directory/play")
async def radio_directory_play(body: DirectoryPlay):
    """Dizindeki istasyonu listeye EKLEMEDEN çal (listede zaten varsa listedeki kayıt çalar)."""
    it = await asyncio.to_thread(station_dir.lookup_for_play, body.uuid)
    await _close_app_for_playback()
    r = await (radio.play(it["id"]) if it.get("id") else radio.play_temp(it))
    hub.publish("play_request", {"src": "radio", "t": time.time()})
    return r


@app.delete("/api/radio/stations/{sid}")
def radio_delete_station(sid: str):
    radio.delete_station(sid)
    return {"ok": True}


class StationEditBody(BaseModel):
    name: Optional[str] = None
    url: Optional[str] = None
    genre: Optional[str] = None


class OrderBody(BaseModel):
    ids: list[str]


class LogoUrlBody(BaseModel):
    url: str


async def _refresh_now_playing():
    """Çalan istasyonun adı / logosu değiştiyse ekranlardaki "şimdi çalıyor" da güncellensin."""
    await radio._notify()


@app.put("/api/radio/stations/{sid}")
async def radio_edit_station(sid: str, body: StationEditBody):
    st = radio.update_station(sid, body.name, body.url, body.genre)
    await _refresh_now_playing()
    return st


@app.put("/api/radio/order")
def radio_order(body: OrderBody):
    return {"stations": radio.reorder(body.ids)}


MAX_LOGO = 8 * 1024 * 1024


@app.post("/api/radio/stations/{sid}/logo")
async def radio_logo_upload(sid: str, request: Request):
    """Gövde: resim dosyasının kendisi (fetch(url, {body: file})) — ek kütüphane gerekmez."""
    data = await request.body()
    if not data:
        raise HTTPException(400, "Resim gönderilmedi")
    if len(data) > MAX_LOGO:
        raise HTTPException(413, "Resim en fazla 8 MB olabilir")
    st = await asyncio.to_thread(radio.set_logo, sid, data)
    await _refresh_now_playing()
    return st


@app.post("/api/radio/stations/{sid}/logo-url")
async def radio_logo_from_url(sid: str, body: LogoUrlBody):
    """İnternetteki bir resim adresinden logo indirir."""
    import urllib.request
    url = body.url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(400, "Resim adresi http:// ya da https:// ile başlamalı")

    def fetch():
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 CM5MediaHub"})
        with urllib.request.urlopen(req, timeout=10) as r:
            return r.read(MAX_LOGO + 1)
    try:
        data = await asyncio.to_thread(fetch)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Resim indirilemedi: {e}")
    if len(data) > MAX_LOGO:
        raise HTTPException(413, "Resim en fazla 8 MB olabilir")
    st = await asyncio.to_thread(radio.set_logo, sid, data)
    await _refresh_now_playing()
    return st


@app.delete("/api/radio/stations/{sid}/logo")
async def radio_logo_delete(sid: str):
    st = radio.delete_logo(sid)
    await _refresh_now_playing()
    return st


# ------------------------------------------------------------------ ağdan erişim: eşleştirme
class PairRequestBody(BaseModel):
    name: str = ""


class PairConfirmBody(BaseModel):
    code: str


@app.get("/api/hello")
def hello():
    """Tanışma (eşleşme istemez): ağ taramasında / Android uygulamasında cihazı tanımak için. Gizli bilgi içermez."""
    import updater as _u
    return {"app": "STM.audio", "name": settings_store.get("dlna").get("name") or "STM.audio",
            "host": socket.gethostname().lower(), "version": _u.current_version(), "port": 8000}


@app.get("/api/pair/status")
def pair_status(request: Request):
    host = request.client.host if request.client else ""
    return {"paired": pairing.allowed(host, request.cookies.get(COOKIE)), "local": pairing.is_local(host)}


@app.post("/api/pair/request")
def pair_request(body: PairRequestBody):
    return pairing.request(body.name)


@app.post("/api/pair/confirm")
def pair_confirm(body: PairConfirmBody):
    token, err = pairing.confirm(body.code)
    if not token:
        return JSONResponse({"error": err}, status_code=403)
    resp = JSONResponse({"ok": True})
    resp.set_cookie(COOKIE, token, max_age=365 * 24 * 3600, httponly=True, samesite="lax")
    return resp


@app.post("/api/pair/cancel")
def pair_cancel(request: Request):
    host = request.client.host if request.client else ""
    if pairing.is_local(host):                      # sadece cihaz ekranından
        pairing.cancel()
    return {"ok": True}


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    """Tarayıcı sekme simgesi (yoksa her sayfa açılışında 404 kaydı düşüyordu)."""
    return FileResponse(FRONTEND_DIR / "icons" / "brand" / "stm-audio-logo.svg", media_type="image/svg+xml")


# ------------------------------------------------------------------ yazılım güncellemesi (GitHub) + bildirimler
@app.get("/api/version")
def app_version():
    """Güncelleyici yeni sürümün açıldığını bununla doğrular."""
    import updater as _u
    return {"version": _u.current_version()}


@app.get("/api/update")
def update_state():
    return updater.state()


@app.post("/api/update/check")
async def update_check():
    return await updater.check(manual=True)


async def _update_call(coro):
    try:
        return await coro
    except RuntimeError as e:
        raise HTTPException(409, str(e))


@app.post("/api/update/install")
async def update_install():
    return await _update_call(updater.install())


@app.post("/api/update/rollback")
async def update_rollback():
    return await _update_call(updater.rollback())


class TokenBody(BaseModel):
    token: str = ""


@app.put("/api/update/token")
def update_token(body: TokenBody):
    """Gizli depo için GitHub erişim anahtarı (boş = sil). Anahtar hiçbir yanıtta geri gönderilmez."""
    updater.set_token(body.token)
    return {"has_token": bool(updater.token())}


@app.get("/api/notifications")
def notifications_list():
    return notifications.state()


class ReadBody(BaseModel):
    ids: Optional[list[str]] = None


@app.post("/api/notifications/read")
def notifications_read(body: ReadBody):
    return notifications.mark_read(body.ids)


class TestNotifyBody(BaseModel):
    kind: str = "info"
    title: str = "Test bildirimi"


@app.post("/api/notifications/test")
def notifications_test(body: TestNotifyBody):
    """Geliştirme / deneme: balonu ve kontrol paneli bölümünü görmek için sahte bildirim."""
    kind = body.kind if body.kind in ("update", "installed", "error", "info", "warning") else "info"
    return notifications.add(kind, body.title[:120], key="test:" + kind)


@app.delete("/api/notifications")
def notifications_clear():
    return notifications.delete()


@app.delete("/api/notifications/{nid}")
def notifications_delete(nid: str):
    return notifications.delete(nid)


tailnet = Tailnet()


class TailnetBody(BaseModel):
    on: bool


@app.get("/api/tailnet")
async def tailnet_status():
    """İnternetten erişim (Tailscale) durumu: kurulu mu, açık mı, giriş bağlantısı, adres."""
    return await tailnet.status()


@app.post("/api/tailnet")
async def tailnet_set(body: TailnetBody):
    try:
        return await tailnet.set(body.on)
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.get("/api/tailnet/qr")
async def tailnet_qr():
    """Tailscale giriş bağlantısının karekodu (telefonla okutup hesapla onaylamak için)."""
    st = await tailnet.status()
    url = st.get("auth_url")
    if not url:
        raise HTTPException(404, "Giriş bağlantısı yok")
    try:
        return Response(Tailnet.qr_svg(url), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})
    except ImportError:
        raise HTTPException(501, "Karekod paketi kurulu değil")


@app.get("/api/android-app")
def android_app_info(refresh: bool = False):
    """Android uygulamasının son sürümü ve doğrudan indirme adresi (GitHub; cihaz APK'yı indirmez)."""
    return android_app.info(force=refresh)


@app.get("/api/android-app/qr")
def android_app_qr():
    """İndirme adresinin karekodu: telefonla okutulunca APK telefona iner."""
    try:
        return Response(Tailnet.qr_svg(android_app.info()["url"]), media_type="image/svg+xml", headers={"Cache-Control": "no-store"})
    except ImportError:
        raise HTTPException(501, "Karekod paketi kurulu değil")


@app.get("/api/remote-access")
def remote_access_info():
    """Telefon kumandasının adresleri (Ayarlar > Sistem > Uzaktan Erişim)."""
    import socket
    import subprocess
    try:
        ips = subprocess.run(["hostname", "-I"], capture_output=True, text=True, timeout=2).stdout.split()
    except (OSError, subprocess.SubprocessError):
        ips = []
    ips = [ip for ip in ips if ":" not in ip and not ip.startswith("100.")]   # IPv6 ve Tailscale (ayrı kartta) gösterilmez
    urls = [f"http://{socket.gethostname().lower()}.local:8000/m"] + [f"http://{ip}:8000/m" for ip in ips]
    return {"urls": urls, "clients": pairing.list()}


@app.get("/api/clients")
def clients_list(request: Request):
    return {"clients": pairing.list(request.cookies.get(COOKIE))}


@app.delete("/api/clients/{cid}")
def clients_remove(cid: str):
    return {"removed": pairing.unpair(cid)}


@app.post("/api/volume")
async def volume(body: VolumeBody):
    if body.delta is not None:
        return await radio.change_volume(body.delta, source=body.source)
    if body.volume is None:
        raise HTTPException(400, "volume ya da delta gerekli")
    return await radio.set_volume(body.volume, source=body.source)


# ------------------------------------------------------------------ canlı durum
# ESP32 kumanda (ağdan, ?only= ile bağlanan küçük istemci) bağlandı / koptu: ekranda "Kumanda aktif / pasif" kartı.
# Kopma 8 sn beklenir: kumanda yeniden bağlanırken (Wi-Fi titremesi, yeniden deneme) kart çıkmasın.
_remote_links = {}              # anahtar -> açık bağlantı sayısı
_remote_drop = {}               # anahtar -> bekleyen "koptu" görevi
_remote_shown = set()           # ekrana "bağlı" olarak bildirilmiş anahtarlar


# Kumandanın durumu (pil, Wi-Fi sinyali, sürüm): kumanda POST /api/remote/status ile gönderir, kontrol panelindeki
# kumanda kartı ve Genel Ayarlar > Kumanda gösterir. Pil %10'a inince ekranda bir kez "Kumanda pili zayıf" kartı.
HANDSET_FREE = ("/api/remote/status", "/api/pair/")
_esp_tokens = set()             # ESP32 kumanda olarak bağlanmış anahtarlar (telefondaki web kumanda değil)
_remote_status = {}             # anahtar -> son durum
_remote_low = set()             # pil zayıf kartı gösterilmiş anahtarlar


def remote_state():
    remotes = []
    for token in set(_remote_status) | _remote_shown:
        if not pairing.valid(token):
            continue
        st = _remote_status.get(token, {})
        remotes.append({"name": pairing.name(token) or "Kumanda", "connected": token in _remote_shown,
                        "battery": st.get("battery", -1), "charging": st.get("charging", False), "full": st.get("full", False),
                        "rssi": st.get("rssi"), "fw": st.get("fw", "")})
    return {"control": settings_store.get("handset")["control"], "remotes": remotes}


def _publish_remote():
    hub.publish("remote_status", remote_state())


def _remote_link(token, up):
    n = _remote_links.get(token, 0) + (1 if up else -1)
    _remote_links[token] = max(n, 0)
    if up:
        t = _remote_drop.pop(token, None)
        if t: t.cancel()
        if token not in _remote_shown:
            _remote_shown.add(token)
            hub.publish("remote_link", {"connected": True, "name": pairing.name(token) or "Kumanda"})
            _publish_remote()
        return
    if n > 0 or token not in _remote_shown:
        return

    async def drop():
        await asyncio.sleep(8)
        if _remote_links.get(token, 0) == 0 and token in _remote_shown:
            _remote_shown.discard(token)
            hub.publish("remote_link", {"connected": False, "name": pairing.name(token) or "Kumanda"})
            _publish_remote()
        _remote_drop.pop(token, None)
    _remote_drop[token] = asyncio.create_task(drop())


class RemoteStatusBody(BaseModel):
    battery: int = -1           # %; -1 = pil yok / ölçülemiyor
    charging: bool = False
    full: bool = False
    rssi: Optional[int] = None  # Wi-Fi sinyali (dBm)
    fw: str = ""
    design: str = ""            # üzerindeki Kumanda Tasarımı sürümü (remote_design.py)


@app.post("/api/remote/status")
async def remote_status_set(request: Request, body: RemoteStatusBody):
    """ESP32 kumanda durumunu bildirir (30 sn'de bir ve değişince). Yanıt: kumanda kontrolü açık mı."""
    token = request.cookies.get(COOKIE)
    if not token or not pairing.valid(token):
        return JSONResponse({"error": "Eşleştirme gerekli", "pair": True}, status_code=401)
    _esp_tokens.add(token)
    _remote_status[token] = body.model_dump()
    remote_design.delivered(body.design)
    pct = body.battery
    if 0 <= pct <= 10 and not body.charging and token not in _remote_low:
        _remote_low.add(token)
        hub.publish("remote_battery", {"low": True, "pct": pct, "name": pairing.name(token) or "Kumanda"})
    elif pct > 15 or body.charging:
        _remote_low.discard(token)
    _publish_remote()
    return {"control": settings_store.get("handset")["control"]}


@app.get("/api/remote/handset")
def remote_handset():
    """Kumandalar (bağlı / son bilinen durum) ve kumanda kontrolü."""
    return remote_state()


VIZ_BANDS = 20                       # ESP32: src/net/hub_client.h HUB_VIZ_BANDS ile aynı olmalı


def viz_packet(bands):
    """Bant seviyelerini kumandaya küçük paket yapar: "V" + bant başına 2 onaltılık hane (0-255)."""
    n = len(bands)
    out = []
    for i in range(VIZ_BANDS):
        part = bands[i * n // VIZ_BANDS:max(i * n // VIZ_BANDS + 1, (i + 1) * n // VIZ_BANDS)] if n else [0]
        v = 0.6 * max(part) + 0.4 * sum(part) / len(part)
        out.append("%02x" % max(0, min(255, round(v * 255))))
    return "V" + "".join(out)


@app.websocket("/ws")
async def ws(socket: WebSocket):
    """Bağlanan ekrana canlı olayları gönderir: radyo durumu, ses seviyesi, encoder/buton."""
    host = socket.client.host if socket.client else ""
    token = socket.cookies.get(COOKIE)
    if not pairing.allowed(host, token):
        await socket.close(code=4401)                   # ağdan eşleşmemiş cihaz
        return
    remote_client = not pairing.is_local(host)
    # ?only=radio,music,volume: yalnız bu türler gönderilir (ESP32 kumanda gibi küçük istemciler; spektrum seviyeleri
    # saniyede 40 mesajdır, onlara gitmesin)
    only = {t for t in (socket.query_params.get("only") or "").split(",") if t}
    await socket.accept()
    queue = hub.subscribe()
    remote_dev = remote_client and bool(only) and pairing.valid(token)     # ESP32 kumanda
    if remote_dev:
        _esp_tokens.add(token)
        _remote_link(token, True)

    viz = {"until": 0.0, "at": 0.0}                    # küçük istemci "viz" yazınca 5 sn boyunca sıkıştırılmış seviyeler gider

    async def sender():
        while True:
            msg = await queue.get()
            if remote_client and not pairing.valid(token):
                await socket.close(code=4401)           # cihaz ayarlardan kaldırıldı: bağlantıyı kes
                return
            if msg.get("type") == "levels" and "levels" not in only and only:     # kumandanın spektrum ekran koruyucusu
                now = time.monotonic()
                if now < viz["until"] and now - viz["at"] >= 0.035:
                    viz["at"] = now
                    await socket.send_text(viz_packet(msg["state"].get("bands") or []))
                continue
            if only and msg.get("type") not in only:
                continue
            await socket.send_json(msg)

    send_task = asyncio.create_task(sender())
    try:
        # ilk durum da kuyruktan gitsin: tek gönderici kuralı (eşzamanlı send_json çakışır)
        queue.put_nowait({"type": "radio", "state": await radio.snapshot()})
        queue.put_nowait({"type": "standby", "state": standby.state()})
        queue.put_nowait({"type": "music", "state": music.last or music.snapshot()})
        queue.put_nowait({"type": "sleep", "state": sleep_timer.state()})
        queue.put_nowait({"type": "display", "state": display.state()})
        queue.put_nowait({"type": "tv", "state": tv_player.state()})
        queue.put_nowait({"type": "bt", "state": bluetooth.state()})
        queue.put_nowait({"type": "storage", "state": storage.state()})   # USB takıldı kartı için başlangıç listesi
        queue.put_nowait({"type": "app", "state": webapps.state()})
        queue.put_nowait({"type": "update", "state": updater.state()})
        queue.put_nowait({"type": "notifications", "state": notifications.state()})
        queue.put_nowait({"type": "remote_status", "state": remote_state()})
        queue.put_nowait({"type": "hid_remote", "state": hid_remote.state()})
        queue.put_nowait({"type": "fm", "state": fm.state()})
        while True:
            text = await socket.receive_text()
            if text == "viz" and only:     # ESP32 kumanda: spektrum ekran koruyucusu açık (3 sn'de bir yineler)
                viz["until"] = time.monotonic() + 5
                levels.keepalive()
            elif text == "viz0":
                viz["until"] = 0.0
    except WebSocketDisconnect:
        pass
    finally:
        hub.unsubscribe(queue)
        send_task.cancel()
        if remote_dev:
            _remote_link(token, False)


# ------------------------------------------------------------------ ses ayarları (EQ + DAC)
class EqBody(BaseModel):
    enabled: Optional[bool] = None
    preset: Optional[str] = None
    bands: Optional[list[float]] = None
    preamp_auto: Optional[bool] = None
    preamp_db: Optional[float] = None
    save_preset: Optional[str] = None
    delete_preset: Optional[str] = None


class DacBody(BaseModel):
    filter: Optional[str] = None
    auto_mute: Optional[bool] = None
    gain: Optional[int] = None
    keepalive: Optional[bool] = None


def _audio_error(e):
    return JSONResponse({"error": str(e)}, status_code=400)


@app.get("/api/audio")
async def audio_state():
    return await audio.state()


@app.get("/api/audio/path")
def audio_path():
    """DAC'ın şu anki gerçek hızı ve biçimi (Ses Yolu: giriş = çıkış hızı mı)."""
    return dac_params()


@app.get("/api/listening/today")
async def listening_today():
    return listening.today()


@app.get("/api/music/track-info")
async def music_track_info():
    """Çalan dosyanın tür / yıl / besteci gibi etiketleri."""
    return track_info(radio)


@app.put("/api/audio/eq")
async def audio_eq(body: EqBody):
    try:
        return await audio.set_eq(body.enabled, body.preset, body.bands, body.preamp_auto, body.preamp_db,
                                  body.save_preset, body.delete_preset)
    except (RuntimeError, ValueError) as e:
        return _audio_error(e)


class OutputBody(BaseModel):
    output: str


@app.put("/api/audio/output")
async def audio_output(body: OutputBody):
    try:
        return await audio.set_output(body.output)
    except (RuntimeError, ValueError) as e:
        return _audio_error(e)


@app.post("/api/audio/reload")
async def audio_reload():
    try:
        return await audio.reload()
    except (RuntimeError, ValueError) as e:
        return _audio_error(e)


class PeqBody(BaseModel):
    enabled: Optional[bool] = None
    bands: Optional[list[dict]] = None
    band: Optional[dict] = None
    reset: Optional[bool] = None


@app.put("/api/audio/peq")
async def audio_peq(body: PeqBody):
    try:
        return await audio.set_peq(body.enabled, body.bands, body.band, body.reset)
    except (RuntimeError, ValueError, KeyError, TypeError) as e:
        return _audio_error(e)


@app.put("/api/audio/dac")
async def audio_dac(body: DacBody):
    try:
        return await audio.set_dac(body.filter, body.auto_mute, body.gain, body.keepalive)
    except (RuntimeError, ValueError) as e:
        return _audio_error(e)


# ------------------------------------------------------------------ Bluetooth
class OnBody(BaseModel):
    on: bool


class AliasBody(BaseModel):
    name: str


async def _bt(coro):
    try:
        return await coro
    except (RuntimeError, ValueError) as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@app.get("/api/bt")
async def bt_state():
    return bluetooth.state()


@app.post("/api/bt/power")
async def bt_power(body: OnBody):
    return await _bt(bluetooth.set_powered(body.on))


@app.post("/api/bt/discoverable")
async def bt_discoverable(body: OnBody):
    return await _bt(bluetooth.set_discoverable(body.on))


@app.post("/api/bt/scan")
async def bt_scan(body: OnBody):
    return await _bt(bluetooth.scan(body.on))


@app.put("/api/bt/alias")
async def bt_alias(body: AliasBody):
    return await _bt(bluetooth.set_alias(body.name))


@app.post("/api/bt/device/{address}/{action}")
async def bt_device(address: str, action: str):
    return await _bt(bluetooth.device_action(address, action))


class PctBody(BaseModel):
    pct: float


@app.post("/api/bt/speaker_volume")
async def bt_speaker_volume(body: PctBody):
    """Bağlı Bluetooth hoparlörün / alıcı modülün kendi ses düzeyi (AVRCP mutlak ses), yüzde."""
    return await _bt(bluetooth.set_speaker_volume(body.pct))


@app.post("/api/bt/player/{command}")
async def bt_player(command: str):
    return await _bt(bluetooth.player(command.capitalize()))


# ------------------------------------------------------------------ web uygulamaları (YouTube TV ...)
@app.get("/api/apps")
def apps_state():
    return webapps.state()


@app.post("/api/apps/{name}/open")
async def apps_open(name: str):
    try:
        return await webapps.open(name)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


class AppMediaBody(BaseModel):
    cmd: str


@app.post("/api/apps/media")
async def apps_media(body: AppMediaBody):
    """Açık uygulamada (Spotify, YouTube Music...) oynat / duraklat (toggle), sonraki (next), önceki (prev): web sayfası Çalıyor kartı."""
    if body.cmd not in ("toggle", "next", "prev"):
        raise HTTPException(400, "Bilinmeyen komut")
    if not webapps.current:
        raise HTTPException(409, "Açık uygulama yok")
    await webapps.media(body.cmd)
    return webapps.state()


@app.post("/api/apps/close")
async def apps_close():
    return await webapps.close()


@app.post("/api/apps/minimize")
async def apps_minimize():
    """Uygulama penceresini gizle (arkada çalmaya devam eder, kiosk menüsü görünür); geri getirmek: /api/apps/{ad}/open."""
    if not webapps.current:
        raise HTTPException(409, "Açık uygulama yok")
    return await webapps.minimize()


class ClearBody(BaseModel):
    mode: str = "signout"           # signout | all


class HiddenBody(BaseModel):
    hidden: bool


@app.get("/api/apps/info")
async def apps_info():
    """Ayarlar > Uygulamalar: her uygulamanın kapladığı alan, ana ekranda görünürlüğü."""
    return await webapps.info()


@app.post("/api/apps/{name}/clear")
async def apps_clear(name: str, body: ClearBody):
    try:
        return await webapps.clear(name, body.mode if body.mode in ("all", "cache") else "signout")
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


@app.put("/api/apps/{name}/hidden")
def apps_hidden(name: str, body: HiddenBody):
    try:
        return webapps.set_hidden(name, body.hidden)
    except ValueError as e:
        return JSONResponse({"error": str(e)}, status_code=400)


class SleepBody(BaseModel):
    minutes: int


@app.post("/api/apps/viz/close")
async def apps_viz_close():
    """Uygulama penceresinin üstündeki spektrum kapandı (viz.html): pencereyi kapat, uygulamaya dön."""
    await webapps.close_viz()
    return {"ok": True}


class TvCmdBody(BaseModel):
    cmd: str
    url: Optional[str] = None
    pos: Optional[float] = None


@app.post("/api/tv/cmd")
async def tv_cmd(body: TvCmdBody):
    """Video sayfası (TV vekili): load / play / pause / seek / stop."""
    try:
        return await tv_player.cmd(body.cmd, body.url, body.pos)
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/api/tv/state")
async def tv_state_report(body: dict):
    """tv.html'den oynatma durumu."""
    tv_player.report(body)
    return {"ok": True}


@app.get("/api/tv")
def tv_state():
    return tv_player.state()


@app.get("/api/display")
async def display_state():
    """Görüntü: dahili ekran ve TV (HDMI) durumu + ayarlar."""
    if not display.outputs:
        await display.scan()
    return display.state()


@app.get("/api/sleep")
def sleep_state():
    return sleep_timer.state()


# Not: hub/zamanlayıcı kullanan uçlar async olmalı (senkron uçlar ayrı iş parçacığında çalışır;
# orada asyncio görevi oluşturulamaz ve kuyruklar iş parçacığı güvenli değildir).
@app.post("/api/sleep")
async def sleep_set(body: SleepBody):
    return sleep_timer.set(body.minutes)


@app.post("/api/sleep/cycle")
async def sleep_cycle():
    return sleep_timer.cycle()


class StandbyBody(BaseModel):
    active: bool


@app.get("/api/standby")
def standby_state():
    return standby.state()


@app.post("/api/standby")
async def standby_set(body: StandbyBody):
    return await (standby.enter("api") if body.active else standby.exit("api"))


@app.get("/api/input")
def input_status():
    return {"devices": inputs.attached, "settings": settings_store.get("input")}


@app.post("/api/mute")
async def mute(source: str = "api"):
    return await radio.toggle_mute(source=source)


LOGOS_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/logos", StaticFiles(directory=LOGOS_DIR), name="logos")

# En sonda olmalı: /api dışındaki her isteği frontend dosyalarına yönlendirir
@app.get("/m/")
@app.get("/m/index.html")
def web_remote_page():
    """Web kumanda: ayrı yüklenen betiklere (sözlük, çevirici) dosya tarihini sürüm olarak ekle. Telefon tarayıcısı eski
    sözlüğü önbellekte tutunca yeni çeviriler görünmüyordu; adres değişince yenisini indirir."""
    page = (FRONTEND_DIR / "m" / "index.html").read_text(encoding="utf-8")
    for rel in ("src/i18n/en.js", "src/shell/i18n.js"):
        try:
            v = int((FRONTEND_DIR / rel).stat().st_mtime)
        except OSError:
            continue
        page = page.replace('src="/%s"' % rel, 'src="/%s?v=%d"' % (rel, v))
    return Response(page, media_type="text/html", headers={"Cache-Control": "no-cache"})


app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
