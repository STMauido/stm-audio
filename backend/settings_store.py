"""Kalıcı uygulama ayarları: data/settings.json (bölüm bölüm, varsayılanlarla birleştirilir)."""
import json
import threading
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
SETTINGS_FILE = DATA_DIR / "settings.json"

DEFAULTS = {
    # genel: arayüz dili (tr | en) — frontend/src/i18n/<dil>.js
    # setup_done: ilk açılış sihirbazı tamamlandı mı (app/setup-wizard.js); ayar dosyası olan cihazlar kurulmuş sayılır (_migrate)
    # accent: tema (vurgu) rengi #RRGGBB — frontend/src/shell/theme.js
    "general": {"language": "tr", "setup_done": False, "accent": "#F2A65A"},
    # dış servis adresleri (backend/services.py; boş = varsayılan)
    "services": {"saver_photo": "", "radio_dir": "", "lyrics": "", "wiki": "", "musicbrainz": "", "itunes": "", "deezer": "", "android_app": ""},
    # LED halka (WS2812B, backend/leds.py): mode cover (kapak / logo rengi) | fixed (sabit renk); color: sabit renk ve
    # kapakta canlı renk yokken kullanılan renk; offset: 1. LED'in halkadaki yeri; standby: off | dim | breath
    "leds": {"enabled": False, "count": 24, "gpio": 10, "order": "GRB", "brightness": 50, "mode": "cover",
             "color": "#F2A65A", "offset": 0, "reverse": False, "volume_arc": True, "mute_red": True, "standby": "breath"},
    # ana ekran: kutucukların sırası (kimlikler; basılı tutup sürükleyerek değiştirilir), boşsa varsayılan sıra
    "home": {"order": [], "wallpaper": "",
             # wall_mode: fixed (seçili resim) | order (sırayla değişir) | shuffle (rastgele değişir);
             # wall_interval_s: değişim süresi; wall_blur: bulanıklık (px, 0 = net)
             "wall_mode": "fixed", "wall_interval_s": 300, "wall_blur": 4,
             # menu_access: ayarlar menüsüne giriş — "button" (dişliye dokunarak) | "swipe" (alttan yukarı kaydırarak; dişli gizlenir)
             "menu_access": "button",
             # swipe_spectrum: bir şey çalarken ana ekranda sağdan sola uzun kaydırınca spektrum açılır (app/viz.js)
             "swipe_spectrum": True,
             # tile_style: ana ekran kutucukları — "cards" (büyük renkli kartlar) | "icons" (Android gibi simge + altında ad)
             "tile_style": "cards",
             # tile_reflect: kartların / simgelerin altında ayna gibi solan yansıma (app/home-style.js)
             "tile_reflect": True,
             # categories: ana ekranda "Uygulamalar" / "Yüklenenler" sekmeleri (app/home-cats.js)
             "categories": False},     # wallpaper: ana ekran arka plan resmi (frontend/wallpapers/<ad>.jpg), boşsa varsayılan renkler
    # AUX girişleri (ana ekrandaki iki kutucuk): kullanıcının verdiği adlar (TV, Telefon...); boşsa "AUX 1" / "AUX 2"
    # icons: aux | tv | pc | mobile (frontend/icons/home/aux_*.svg); gain: giriş kazancı dB (−12…+24), agc: otomatik kazanç,
    # balance: −10 (sol) … +10 (sağ). Ses kartı (TLV320AIC3104) takılınca uygulanır.
    # FM radyo (backend/fm_radio.py, Si4703): son frekans, hafızalar [{freq, name}], mono zorlama, görünüm, RST pini
    "fm": {"freq": 100.0, "presets": [], "mono": False, "layout": "modern", "rst_gpio": 23},
    "aux": {"names": ["", ""], "icons": ["aux", "aux"], "gain": [0.0, 0.0], "agc": [False, False], "balance": [0, 0],
            "layout": "play"},   # layout: play (çalıyor ekranı) | amp (hi-fi amfi)
    # güç butonu kilidi: GPIO'daki röle açıkken CM5 güç butonunun hattını keser (active_high: röle modülü
    # yüksek seviye tetiklemeli; düşük seviyeli modülde False)
    "relay": {"enabled": True, "gpio": 6, "active_high": True},
    # web uygulamaları: ana ekranda gizlenenler
    "apps": {"hidden": [], "float_btn": False},
    # görüntü (backend/display.py): dahili ekran ölçeği ("auto" ya da "1.5" gibi), TV (HDMI) kipi / çözünürlüğü / sesi
    "display": {"scale": "auto", "tv_mode": "mirror", "tv_res": "auto", "tv_audio": "dac", "rotate": "0"},   # rotate: 0 | 180 (ekran ters monte)
    "update": {"repo": "STMauido/stm-audio", "auto_check": True},     # GitHub Releases (updater.py)
    "keyboard": {"scale": 1.0, "sound": False, "soundLevel": "mid", "autoCap": True, "suggest": True, "keyPop": True},
    # counts_per_detent: encoder bir tıkta kaç geçiş üretiyor (çoğu encoder 4, bazıları 2)
    "input": {"counts_per_detent": 4, "volume_step": 2, "acceleration": True, "reverse": False,
              "long_press_ms": 700, "standby_hold_ms": 3000},
    # ses: sessizden çıkış/giriş geçiş süreleri + ses göstergesi (popup) görünümü
    "volume": {"fade_in_ms": 1500, "fade_out_ms": 250, "popup_enabled": True, "popup_shape": "bar",
               "popup_color": "#F2A65A", "popup_timeout_ms": 1800,
               "popup_unit": "percent"},      # gösterilen sayı: "percent" (0-100) ya da "db" (yüzde - 100: −100 … 0 dB)
    # ekran: parlaklıklar (%), karartma / otomatik bekleme süreleri (sn, 0 = asla), bekleme ekranı görünümü
    "screen": {"touch_brightness": 85, "idle_brightness": 30, "standby_brightness": 12, "always_on": False,
               "dim_after_s": 30, "standby_after_s": 300, "saver": "clock", "show_time": True, "show_date": True,
               # ekran koruyucu: ana ekranda boşta kalınca (çalan bir şey varken spektrum öncelikli)
               "saver_enabled": False, "saver_delay_s": 60, "saver_clock_size": 150, "saver_photo_interval_s": 60,
               "saver_show_time": True, "saver_show_date": True,
               # ekran koruyucuyu kapatma: "swipe" = yukarı kaydırarak (dokununca zıplar), "tap" = dokununca
               "saver_unlock": "swipe",
               # bekleme ekranı (show_time / show_date yukarıda): saatin boyutu (px)
               "standby_clock_size": 208,
               # bekleme ekranı saat stili (app/standby-clocks.js): classic | analog | flip | thin | vertical | vfd | nixie | vu | word
               "standby_clock_style": "classic"},
    # VU metre / spektrum: tema (mode), ne zaman açılsın (idle | always | standby), boşta bekleme süresi,
    # "bar" (spektrum çubukları) ayarları
    # DLNA alıcısı (backend/dlna.py): ağdaki telefon / bilgisayar bu cihaza şarkı gönderir; name: ağda görünen ad
    "dlna": {"enabled": True, "name": "STM.audio"},
    # AirPlay alıcısı (backend/airplay.py, shairport-sync): iPhone / iPad / Mac'ten ses; name: listede görünen ad
    "airplay": {"enabled": True, "name": "STM.audio"},
    # Çalma ayarları (backend/playback.py): şarkılar arası yumuşak geçiş (sn) ve ses düzeyi eşitleme (ReplayGain)
    # auto_measure: eşitleme açıkken ölçülmemiş şarkılar (yeni eklenenler) arka planda kendiliğinden ölçülür (playback.py)
    "playback": {"crossfade_s": 0, "normalize": False, "auto_measure": True},
    # Spotify Connect alıcısı (backend/spconnect.py, go-librespot): Spotify uygulamasından cihazı hoparlör olarak seçme
    "spconnect": {"enabled": True, "name": "STM.audio", "bitrate": 320, "normalise": False},
    # Müzik Çalar / Web Radyo: kapak görünümü (plain | stack | turntable | sleeve) — kapağa basılı tutunca seçilir
    "music": {"cover_style": "plain", "radio_cover_style": "plain",
              "player_layout": "classic",
              # klasörleri karışık çal: çalan klasör bitince rastgele başka bir klasöre geçilir (backend/music.py)
              "folder_shuffle": False},      # çalar düzeni: classic | side (solda büyük kapak) — app/player-layout.js
    # volume_follow: spektrum ses seviyesine hafif tepki verir, sessizde söner (app/viz-volume.js)
    "spectrum": {"enabled": True, "mode": "gold", "when": "idle", "delay_s": 30, "volume_follow": True,
                 # ana sayfadayken kendiliğinden açılsın mı (False: yalnız çalar sayfalarında)
                 "home_auto": True,
                 "bars": 48, "segments": 22, "fall_speed": 4, "side_meters": True,
                 # Buz Kristali modları (app/ice-viz.js): renk paleti, hassasiyet (0.5–2.5), 20 sn'de bir mod değiştir
                 "ice_palette": "ice", "ice_sens": 1.2, "ice_auto": False,
                 # Alev (app/fire-viz.js): hassasiyet (0.5–2.5), akış hızı (0.3–2.5), alev boyu (0.5–1.4), kıvılcımlar
                 "fire_sens": 1.2, "fire_speed": 1.0, "fire_height": 1.0, "fire_sparks": True,
                 # dokunma hareketleri: sağa / sola kaydırarak tema değiştir, basılı tutunca tema seçici
                 "swipe_change": True, "hold_picker": True},
    # saat: 12/24 saat, tarih biçimi (dmy | mdy | ymd) — ekranlardaki saat ve tarih buna göre yazılır
    "clock": {"hour_format": "24", "date_format": "dmy"},
    # bluetooth: adaptör açık/kapalı, keşfedilebilir, görünen ad
    "bt": {"powered": True, "discoverable": False, "alias": "CM5 Media Hub", "speaker": ""},
    # ESP32 kumanda: control False = kumanda bağlı kalır, durumunu gönderir ama komutları reddedilir (Genel Ayarlar > Kumanda)
    "handset": {"control": True},
    # yedekleme (backend/backup.py): auto = haftada bir takılı diske (SSD öncelikli) otomatik yedek
    "backup": {"auto": True},
    # gece kontrolü (backend/nightly_check.py): her gece 04:30'da kendini sınama
    "nightly": {"enabled": True, "time": "04:30"},     # time: "SS:DD" (Genel Ayarlar > Bakım)
    # radyo kaydı (backend/recorder.py): target: kayıt yapılacak diskin adı (/media/mediahub/<ad>; boşsa SSD, yoksa USB),
    # max_hours: en uzun kayıt süresi (saat); kayıt dahili hafızaya hiç yazılmaz
    "recorder": {"target": "", "max_hours": 4},
    # radyo: açılışta kendiliğinden devam etme (kapalı: radyo sayfası açılınca çalar)
    "radio": {"resume_on_boot": False, "autoplay_page": True},   # autoplay_page: Web Radyo sayfası açılınca son istasyonu çal
    # ses ayarları: ekolayzır + DAC Pro (PCM5242) donanım özellikleri
    "audio": {"eq_enabled": False, "eq_preset": "Düz", "eq_bands": [0.0] * 10,
              "eq_preamp_auto": True, "eq_preamp_db": 0.0, "eq_user_presets": [],
              "eq_engine": "mh", "peq_enabled": False, "peq_bands": [],
              "output": "dac",            # ses çıkışı: dac | bt (bağlı Bluetooth hoparlör)
              "dac_filter": "FIR interpolation with de-emphasis", "auto_mute": True, "analog_gain": 0,
              "dac_keepalive": False},    # DAC.ı uyanık tut (backend/dac_keeper.py): çalmaya başlarken "pat" olmasın
}

_lock = threading.Lock()


BACKUP_FILE = SETTINGS_FILE.with_name("settings.json.bak")


def _load_all():
    """Ayar dosyası bozuksa (ani elektrik kesintisi, SD kart hatası) önceki sağlam sürümden açılır — yoksa bütün ayarlar
    sessizce varsayılana dönerdi."""
    for p in (SETTINGS_FILE, BACKUP_FILE):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
    return {}


def get(section):
    with _lock:
        stored = _load_all().get(section, {})
    return {**DEFAULTS.get(section, {}), **stored}


def put(section, values):
    """Bilinen anahtarları (varsayılanlarda olanları) günceller, bilinmeyenleri yok sayar."""
    allowed = DEFAULTS.get(section)
    if allowed is None:
        raise KeyError(section)
    clean = {k: type(allowed[k])(v) if not isinstance(allowed[k], bool) else bool(v)
             for k, v in values.items() if k in allowed}
    with _lock:
        data = _load_all()
        data[section] = {**DEFAULTS[section], **data.get(section, {}), **clean}
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp = SETTINGS_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        try:                        # mevcut dosya sağlamsa önceki sürüm olarak sakla
            prev = SETTINGS_FILE.read_text(encoding="utf-8")
            json.loads(prev)
            btmp = BACKUP_FILE.with_suffix(".baktmp")
            btmp.write_text(prev, encoding="utf-8")
            btmp.replace(BACKUP_FILE)
        except (OSError, ValueError):
            pass
        tmp.replace(SETTINGS_FILE)  # yarım yazılmış dosya kalmasın
        return data[section]


def _migrate():
    """Sihirbazdan önce kurulmuş cihazlar (ayar dosyası var ama setup_done yok): sihirbaz kendiliğinden açılmasın."""
    data = _load_all()
    if data and "setup_done" not in data.get("general", {}):
        put("general", {"setup_done": True})


_migrate()
