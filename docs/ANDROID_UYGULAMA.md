# STM.audio — Android uygulaması: cihaza bağlanma rehberi

Bu belge, STM.audio cihazını (Raspberry Pi CM5 üzerinde çalışan müzik çalar) yönetecek **Android uygulamasını** geliştirecek
kişi ya da yapay zekâ oturumu için yazıldı. Uygulama **geliştiricinin kendi bilgisayarında** derlenir; cihaza (CM5) hiçbir
Android aracı kurulmaz. Cihaz tarafı zaten çalışıyor ve aşağıdaki arayüzü sunuyor.

Belgenin dayandığı sürüm: **v0.14.20** (2026-11-27). Kaynak kod: `https://github.com/STMauido/stm-audio`
(cihaz tarafı `backend/`, telefon web sayfası `frontend/m/index.html`).

---

## 1. Önerilen yapı (özet)

- **Teknoloji: Capacitor.** Uygulamanın asıl arayüzü, cihazın zaten sunduğu **telefon web sayfasıdır**
  (`http://<cihaz>:8000/m/`). Uygulama bu sayfayı bir WebView'de açar; sayfa cihazdan geldiği için cihaz güncellenince
  uygulama da kendiliğinden güncel olur. Uygulamaya yalnız web sayfasının **yapamadığı** yerel özellikler eklenir.
- **Yerel (native) özellikler**, öncelik sırasıyla:
  1. **Cihazı ağda bulma**: adres yazmadan (bkz. §3).
  2. **Telefonun ses tuşları** cihazın sesini değiştirsin (`POST /api/volume {delta}`).
  3. **Medya bildirimi / kilit ekranı**: çalan şarkı, kapak, çal-duraklat / ileri / geri (Android MediaSession).
  4. Sonra: ana ekran widget'ı, bildirimler (güncelleme, disk uyarısı, kayıt bitti).
- **Kurallar:**
  - **Web sayfasının işlevlerini uygulamada yeniden yazma**; o sayfa her şeyi zaten yapıyor.
  - **Cihaz tarafında (backend) değişiklik gerekiyorsa** onu cihazdaki oturum yapar. Bu belgeye "gereken uç" olarak yaz,
    cihaz koduna buradan dokunma.

---

## 2. Ağ ve portlar

| Ne | Değer |
|---|---|
| Ana sunucu | **HTTP, port 8000** (`http://<cihaz>:8000`). API: `/api/...`, canlı veri: `/ws` (WebSocket) |
| Güvenli sunucu | **HTTPS, port 8443**, kendinden imzalı sertifika (yalnız mikrofon gereken oda ölçümü için). Uygulama 8000'i kullanır |
| Telefon web sayfası | `http://<cihaz>:8000/m/` |
| Ana bilgisayar adı | `cm5player` → mDNS ile **`cm5player.local`** (ESP32 kumanda da bunu kullanıyor) |

**Android notu:** Bağlantı düz HTTP (cleartext). Android 9+ bunu varsayılan olarak engeller:
`network_security_config.xml` ile yerel ağa izin ver (ya da `android:usesCleartextTraffic="true"`). Capacitor'da
`server.cleartext: true` ve `server.androidScheme: "http"` gerekir.

---

## 3. Cihazı ağda bulma

Cihaz kendine özel bir mDNS servisi **yayınlamıyor**; yalnız ana bilgisayar adı mDNS ile çözülüyor.

1. **Önce `cm5player.local`** çözülmeye çalışılır. Android'in sistem DNS'i `.local` adlarını her telefonda çözmeyebilir.
   Bu yüzden `NsdManager` ya da bir mDNS kitaplığıyla (ör. JmDNS) A kaydı sorgulanır.
2. **Olmazsa yerel ağ taranır:** telefonun alt ağında (ör. 192.168.1.1–254) **`GET http://<ip>:8000/api/hello`** denenir
   (kısa zaman aşımı, ör. 400 ms, paralel). Bu uç eşleşme istemez:
   `{"app": "STM.audio", "name": "STM.audio", "host": "cm5player", "version": "0.14.20", "port": 8000}`.
   `app == "STM.audio"` olan adres cihazdır. Birden çok cihaz varsa `name` ile listelenir.
3. Bulunan adres uygulamada saklanır. Sonraki açılışta önce o denenir, olmazsa yeniden aranır.

> Cihaz şu an kendi mDNS servisini (`_stm-audio._tcp`) yayınlamıyor; bunun için cihaza ek bir Python paketi kurmak gerekir.
> `cm5player.local` + `/api/hello` taraması yeterli değilse cihaz tarafındaki oturuma iste.

---

## 4. Eşleştirme ve kimlik (zorunlu)

Ağdaki her istemci, `/api/*` ve `/ws`'e ancak **eşleştikten sonra** erişir. Eşleşmeyen istek
**401 `{"error": "Eşleştirme gerekli", "pair": true}`** alır; WebSocket **4401** koduyla kapanır.
Cihazın kendi ekranı (127.0.0.1) muaftır.

Akış:

```text
1. POST /api/pair/request   {"name": "Gürcan'ın telefonu"}
      -> cihaz ekranında 4 haneli kod belirir (2 dakika geçerli)
2. Kullanıcı kodu uygulamaya yazar
3. POST /api/pair/confirm   {"code": "1234"}
      -> 200 {"ok": true}  ve  Set-Cookie: mh_token=<token>; Max-Age=1 yıl; HttpOnly; SameSite=Lax
      -> 403 {"error": "..."}  kod yanlış / süresi dolmuş (5 yanlış denemede kod geçersizleşir)
4. Sonraki bütün isteklerde çerez gönderilir:  Cookie: mh_token=<token>
```

- `GET /api/pair/status` her zaman açıktır: `{"paired": true|false, "local": false}`.
- Eşleşmiş cihazlar web sayfasında **Ayarlar > Sistem > Bağlı cihazlar**'dan kaldırılabilir. Kaldırılınca istekler
  401 alır, açık WebSocket kapanır. Uygulama bu durumda yeniden eşleştirme ekranına dönmelidir.
- **WebView kullanılıyorsa:** Web sayfası (`/m/`) eşleştirmeyi kendisi yapıyor ve çerez WebView'in çerez deposuna yazılıyor.
  Yerel kod da istek atacaksa (ses tuşları, bildirim) aynı çerezi **`CookieManager.getInstance().getCookie(url)`** ile alıp
  kendi isteklerine ekler. Böylece tek eşleştirme yeter.

---

## 5. Canlı durum: WebSocket `/ws`

`ws://<cihaz>:8000/ws` (çerez başlıkta). Her mesaj JSON'dur: **`{"type": "<tür>", "state": {...}}`**.
Bağlanınca ilk durum hemen gelir (radio, music, volume, bt, app, standby, sleep...). Sonra değiştikçe gelir.

- **`?only=` filtresi:** `ws://<cihaz>:8000/ws?only=radio,music,volume,app,bt,standby` gibi yalnız gereken türler istenir.
  **Uygulama mutlaka kullanmalı:** `levels` (spektrum) saniyede ~40 mesajdır, telefona gerekmez.
- Bağlantı koparsa birkaç saniye arayla yeniden bağlan.

Uygulama için önemli türler:

| type | state içindeki alanlar (özet) | Ne için |
|---|---|---|
| `radio` | `desired` (kullanıcı çalmak istiyor mu), `state`, `station {id,name,logo,genre}`, `title`, `artist`, `volume`, `muted`, `bitrate`, `samplerate` | Web radyo çalıyor mu, ne çalıyor |
| `music` | `active`, `state` (`play`/`pause`/`stop`), `song {title,artist,album,duration,file,format}`, `elapsed`, `at` (unix zamanı), `random`, `repeat`, `folder_name` | Müzik çalar |
| `volume` | `volume` (0-100), `muted`, `source` | Ses seviyesi |
| `bt` | `streaming`, `now {title,artist,status,device}`, `devices[]` | Telefondan Bluetooth ile çalma |
| `app` | `active` (`spotify`/`ytmusic`/`soundcloud`/`youtube`/null), `name`, `meta {title,artist,album,art,playing}` | Ekranda açık uygulama |
| `spconnect` / `airplay` | `playing`, `title`, `artist`, `art`... | Spotify Connect / AirPlay ile çalma |
| `standby` | `active` | Cihaz beklemede mi |
| `notifications` | bildirim listesi | Uyarılar (güncelleme, disk...) |

**"Şu an ne çalıyor" kuralı** (web sayfasındaki `source()` ile aynı, öncelik sırasıyla):
`app.active` → `spconnect.playing` → `airplay.playing` → `bt.streaming` → `radio.desired` → `music.active && music.song`.

**Müzik süresi:** `elapsed` + (`state == "play"` ise `şimdi − at`), üst sınır `song.duration`.

**Kapak resimleri:**

| Kaynak | Adres |
|---|---|
| Müzik | `GET /api/music/cover?file=<song.file>` (küçüğü `/api/music/thumb?file=...`) |
| Radyo | `station.logo` (cihaza göre yol, ör. `/logos/<id>.jpg` → `http://<cihaz>:8000/logos/<id>.jpg`) |
| Uygulama | `app.meta.art` (internetteki adres) |

---

## 6. Komutlar (REST)

Gövde JSON, başlık `Content-Type: application/json`, çerez `mh_token`.

| İş | İstek |
|---|---|
| Ses ayarla | `POST /api/volume {"volume": 0-100}` |
| Ses aç / kıs | `POST /api/volume {"delta": +2 / -2, "source": "remote"}` (`source: remote` cihaz ekranında ses göstergesini açar) |
| Sessiz aç/kapa | `POST /api/mute?source=mobile` (gövde gerekmez; her çağrı durumu tersine çevirir) |
| Radyo çal / durdur | `POST /api/radio/play {"id": "<istasyon id>"}` (id yoksa son istasyon) · `POST /api/radio/stop` |
| Radyo sonraki / önceki | `POST /api/radio/next` · `POST /api/radio/prev` |
| İstasyon listesi | `GET /api/radio` → `{state, stations[]}` |
| Müzik çal/duraklat | `POST /api/music/toggle` |
| Müzik sonraki / önceki | `POST /api/music/next` · `POST /api/music/prev` |
| Müzikte konuma git | `POST /api/music/seek {"seconds": 42}` |
| Uygulama (Spotify vb.) çal/duraklat, ileri, geri | `POST /api/apps/media {"cmd": "toggle" / "next" / "prev"}` |
| Uygulama aç / kapat | `POST /api/apps/<spotify/ytmusic/soundcloud/youtube>/open` · `POST /api/apps/close` |
| Bluetooth telefon kontrolü | `POST /api/bt/player/Play` / `Pause` / `Next` / `Previous` |
| Spotify Connect | `POST /api/spconnect/toggle` / `next` / `prev` |
| Bekleme | `GET /api/standby` · `POST /api/standby` |
| Anlık durum (WebSocket'siz) | `GET /api/radio`, `GET /api/music`, `GET /api/bt`, `GET /api/apps` |
| **Paylaşılan bağlantıyı aç** | `POST /api/share {"url": "<bağlantı>"}` → YouTube / YouTube Music / Spotify / SoundCloud bağlantısı ekranda ilgili uygulamada açılır. Tanınmayan bağlantıda 400 + Türkçe hata |
| **Telefondan şarkı yükle** | `POST /api/music/upload?name=<dosya adı>`, gövde dosyanın kendisi (ham bayt, `Content-Type: application/octet-stream`). En çok 1 GB; mp3, flac, m4a, aac, ogg, opus, wav, aiff, wma, alac, dsf, dff. Önce SSD'ye, yoksa USB'ye, yoksa dahili hafızaya "Telefondan" klasörüne yazılır, kütüphane taranır. Yanıt: `{"ok", "file", "disk", "size"}` |
| **Arama başladı / bitti** | `POST /api/call {"active": true}` → ses en çok %8'e kısılır; `{"active": false}` → eski seviyeye döner. Android'de `TelephonyCallback` / `PhoneStateListener` ile (izin: `READ_PHONE_STATE`) |
| **Tanışma** | `GET /api/hello` (eşleşme istemez, §3) |

**Medya bildirimindeki düğmeler** "şu an ne çalıyor" kuralına göre doğru uca gitmeli. Web sayfasındaki
`toggle()` / `step()` işlevleri birebir örnektir.

**Notlar:**
- Radyo ya da müzik başlatılınca ekrandaki uygulama (Spotify vb.) kendiliğinden kapanır, ikisi birden çalmaz.
- Komutların hepsi cihazın ekranını da günceller; ekran çalan kaynağın sayfasına geçer.

---

## 7. Yerel özellikler: uygulama tarafında nasıl

**Ses tuşları**
- Uygulama ön plandayken `onKeyDown(KEYCODE_VOLUME_UP/DOWN)` yakalanır, `POST /api/volume {"delta": ±2, "source": "remote"}`
  gönderilir, tuşun telefon sesine etkisi engellenir.
- Arka planda da çalışması için `MediaSession` + `VolumeProviderCompat` (uzak ses) kullanılır: ses tuşları kilit ekranında
  da cihazın sesini değiştirir. Seviye `volume` mesajından okunur.

**Medya bildirimi / kilit ekranı**
- Yerel bir servis (foreground service) `/ws?only=radio,music,volume,app,bt,spconnect,airplay,standby` dinler.
- `MediaSessionCompat`'a başlık, sanatçı, kapak ve çalma durumu verir.
- Bildirimdeki düğmeler §6'daki uçlara gider.

**WebView köprüsü (hazır):** Web sayfası (`/m/`) uygulama içinde açılınca, Capacitor'da **`StmBridge`** adlı bir
eklenti varsa çalan bilgisini ona verir; ikinci bir WebSocket gerekmez. Sözleşme:

- **Sayfa → yerel:** Değişiklik oldukça `Capacitor.Plugins.StmBridge.nowPlaying(d)` çağrılır (aynı veri tekrar gönderilmez):
  ```json
  {"source": "radio|music|bt|app|spotify|airplay", "sourceName": "Web Radyo", "title": "...", "subtitle": "...",
   "art": "http://<cihaz>:8000/logos/…jpg | https://… | null", "playing": true, "volume": 34, "muted": false}
  ```
  Uygulama bu veriyle MediaSession'ı, bildirimi ve widget'ı günceller.
- **Yerel → sayfa:** Bildirim ya da kilit ekranı düğmeleri `window.STM.toggle()`, `window.STM.next()`, `window.STM.prev()`
  çağırır (WebView'de `evaluateJavascript`). Bu işlevler o an çalan kaynağa göre doğru ucu seçer.
- WebView arka plandayken JavaScript yavaşlayabilir. Uygulama kapalıyken de çalışması gereken bildirim için §7'deki yerel
  WebSocket servisi kullanılır, köprü yalnız uygulama açıkken hızlı güncelleme içindir.

**Ekran açıkken kapanmasın / tam ekran:** Gerekmez; web sayfası telefon düzeni için hazır (`/m/`, 390 px genişlikte
test edildi).

---

## 8. Hızlı deneme (bilgisayardan, eşleştirmeden önce)

```bash
CIHAZ=cm5player.local     # ya da IP
curl -s http://$CIHAZ:8000/api/pair/status                              # {"paired":false,...}
curl -s -c cerez.txt -X POST http://$CIHAZ:8000/api/pair/request -H 'Content-Type: application/json' -d '{"name":"PC deneme"}'
# cihaz ekranındaki kodu yaz:
curl -s -c cerez.txt -b cerez.txt -X POST http://$CIHAZ:8000/api/pair/confirm -H 'Content-Type: application/json' -d '{"code":"1234"}'
curl -s -b cerez.txt http://$CIHAZ:8000/api/music | head -c 300
curl -s -b cerez.txt -X POST http://$CIHAZ:8000/api/volume -H 'Content-Type: application/json' -d '{"delta":2,"source":"remote"}'
```

WebSocket için ör. `websocat -H 'Cookie: mh_token=...' 'ws://cm5player.local:8000/ws?only=music,volume'`.

---

## 9. Dikkat

- **Ses komutlarını denerken düşük seviyede kal.** Cihaz bir amfiye bağlı.
- Cihaz bekleme modundayken komutlar çalışır ama ekran kapalıdır. Çalmaya başlatmak cihazı uyandırmayabilir;
  `standby.active` durumuna bak.
- API Türkçe hata metinleri döner (`{"error": "..."}`); kullanıcıya doğrudan gösterilebilir.
- Cihaz tarafı sık güncelleniyor. Bir uç değişirse bu belge cihazdaki oturumda güncellenir; uygulama tarafı önce bu
  belgeye bakmalı.

---

## 9a. Dağıtım: APK nereden iner

- APK, herkese açık **`STMauido/stm-audio-app`** deposunun **Releases** bölümüne `.apk` eki olarak konur (ör. `v0.1.0` → `STM.audio-0.1.0.apk`). Yeni sürüm = yeni release + yeni `.apk` eki; dosya adı serbest.
- Cihaz APK'yı indirmez. `GET /api/android-app` (eşleşme ister) GitHub'a son sürümü sorar, bir gün saklar (`?refresh=1` hemen sorar; kartlardaki "Sürümü denetle" düğmesi bunu kullanır):
  `{ok, repo, version, name, size, url, page, date}`; `url` doğrudan indirme adresidir.
- `GET /api/android-app/qr` bu adresin karekodudur (SVG). Görüldüğü yerler: kiosk **Sistem › Telefon › Android Uygulaması**, web sayfası **Ayarlar › Yazılım › Android uygulaması** (Android'de "APK'yı indir" düğmesi, bilgisayar / iPhone'da karekod).
- Depo adı değişirse: web sayfası **Ayarlar › Sistem › Dış servisler › Android uygulaması** (`sahip/ad`).

## 9b. Cihaz tarafındaki değişiklikler (v0.14.21 – v0.14.30)

Uygulama `/m/` sayfasını cihazdan açtığı için aşağıdakilerin çoğu **uygulamada kendiliğinden** görünür; APK'da
yapılması gerekenler **"APK:"** ile işaretli.

1. **Koyu tema gri tonlara geçti** (lacivert-mor yerine): zemin `#0d0d10`, panel `#17171b` / `#1f1f25`, vurgu `#5B9BD9`,
   `theme-color` koyu temada `#0d0d10`, açık temada `#F2F3F5`.
   **APK:** durum çubuğu / gezinme çubuğu / açılış (splash) rengi bu tonlarla aynı olsun; tema `localStorage mh_theme`
   (`light` varsayılan | `dark`).
2. **Çalıyor sekmesi: Favoriler bölümü gizlenip açılabiliyor** (başlığa dokununca; `localStorage mh_favs_closed`).
   APK'da iş yok.
3. **Ayarlar › Yazılım › Android uygulaması kartı:** son APK sürümü, "APK'yı indir", "Adresi kopyala", "Sürümü denetle".
   - `GET /api/android-app[?refresh=1]` → `{ok, repo, version, name, size, url, page, date}` (cihaz GitHub'a günde bir
     sorar; `refresh=1` hemen sorar). `GET /api/android-app/qr` → indirme adresinin karekodu (SVG).
   - **APK:** uygulama kendi sürümünü (`versionName`) bu `version` ile karşılaştırıp "yeni sürüm var" bildirimi /
     iç düğme gösterebilir. Uygulamanın içindeyken sayfadaki "APK'yı indir" düğmesi de görünür (Android algılanıyor);
     istenirse köprüyle (ör. `StmBridge.appVersion`) sayfaya bildirilip "yüklü sürüm: x" yazdırılabilir — sayfa tarafı
     bunu henüz sormuyor, eklenmesi istenirse CM5 oturumu ekler.
4. **Ayarlar › Dil** ayrı bölüm oldu (önceden Ekran ve saat › "Saat ve dil"); kart artık yalnız "Saat".
   Dil ayarı aynı: `settings/general.language` (`tr` | `en`). APK'da iş yok (yerel metinler varsa aynı dili izlesin).
5. **Dünya radyoları: listeye eklemeden çalma** (kiosk'ta; web sayfasında henüz arayüzü yok, uçlar hazır):
   - `GET /api/radio/directory/countries` → `{items: [{code, name, count}]}`
   - `GET /api/radio/directory?country=DE&tag=&q=&offset=` → istasyonlar (`uuid`, `name`, `favicon`, ...)
   - `POST /api/radio/directory/play {uuid}` → istasyon listeye yazılmadan çalar.
   - Çalan geçici istasyonda radyo durumundaki `station` şöyle: `{id: "dir:<uuid>", temp: true, uuid, country,
     logo: <internetteki tam adres ya da null>, favorite: false}`.
     `POST /api/radio/favorite {id: "dir:<uuid>", favorite: true}` istasyonu listeye ekleyip favori yapar.
   - **APK:** köprüdeki `nowPlaying(d).art` artık **internetteki bir adres de olabilir** (`https://…` çoğunlukla, bazen
     `http://…`). Bildirim / kilit ekranı resmi yüklenirken buna izin ver; `http` için network security config yalnız
     yerel ağa izin veriyorsa resim gelmez (resim yoksa uygulama simgesi gösterilsin, hata vermesin).
6. **Dağıtım:** APK `STMauido/stm-audio-app` Releases'ında; dosya adı serbest (`.apk` eki aranır). Bkz. 9a.

## 10. Yol haritası

Cihaz tarafı aşağıdakilerin hepsi için hazır (uçlar yukarıda). Sıra önerisi:

| Aşama | Özellik | Cihaz ucu |
|---|---|---|
| 1 | Cihazı bulma, eşleştirme, web sayfasını açma | `/api/hello`, `/api/pair/*`, `/m/` |
| 1 | Telefon ses tuşlarıyla cihaz sesi (arka planda da) | `POST /api/volume {delta}`, `volume` mesajı |
| 1 | Kilit ekranı / bildirim: şarkı, kapak, çal-duraklat-ileri-geri | `/ws?only=…` ya da `StmBridge` + `window.STM` |
| 2 | Cihaz bildirimleri telefona (güncelleme, disk, kayıt bitti, uyku) | `notifications` mesajı |
| 2 | Ana ekran widget'ı (çalan + favori radyolar) | `GET /api/radio` (istasyon, `favorite`), komut uçları |
| 2 | Hızlı ayar kutucuğu (çal / duraklat) | komut uçları |
| 3 | Arama gelince sesi kıs, bitince geri aç | `POST /api/call` |
| 3 | Paylaş menüsü: "STM.audio'da aç" | `POST /api/share` |
| 4 | Telefondaki şarkıyı cihaza yükle | `POST /api/music/upload` |
| 4 | Sesli komut (Google Asistan: "Kral FM'i aç") | `POST /api/radio/play {id}`, istasyon adları `GET /api/radio` |
| 4 | Akıllı saat (Wear OS): çal / duraklat, ses | komut uçları |

Bir özellik için cihazda **yeni bir uç gerekiyorsa** (ör. kamera ile istasyon logosu yükleme, eve gelince otomatik çalma
kuralı), cihazdaki oturuma iste; uç eklenince bu tablo güncellenir.
