# STM.audio — Sıfırdan kurulum

Bu belge cihazı boş bir donanımdan çalışır hale getirmek için gereken her şeyi sırasıyla anlatır.
Özellik listesi için bkz. [OZELLIKLER.md](OZELLIKLER.md).

Komutlarda kullanıcı adı **`can`**, proje klasörü **`/home/can/mediaplayer`** varsayılmıştır. Başka bir kullanıcı adı
kullanacaksanız `config/` altındaki servis dosyalarında ve aşağıdaki komutlarda `can` / `/home/can` geçen yerleri değiştirin.

---

## 1. Donanım

| Parça | Model / not |
|---|---|
| Bilgisayar | Raspberry Pi **Compute Module 5** (8 GB RAM önerilir) + taşıyıcı kart |
| Ses kartı | **Raspberry Pi DAC Pro** (PCM5242), I2S |
| Ekran | 5" DSI dokunmatik panel, 720×1280 dikey (ILI9881 + Goodix dokunmatik); yatay kullanılır |
| Depolama | Sistem: eMMC / SD. Müzik arşivi: **SSD** (önerilir) ve / veya USB bellek |
| Bluetooth | USB Bluetooth modülü (dahili Bluetooth kapatılır) |
| İsteğe bağlı | Döner düğme (encoder), buton, kızılötesi alıcı, röle (güç butonu kilidi), WS2812B LED halka, USB CD / DVD sürücü, HDMI TV |

### Bağlantılar (GPIO)

| İşlev | GPIO | Fiziksel pin | Not |
|---|---|---|---|
| Encoder A / B | 17 / 27 | 11 / 13 | `rotary-encoder` overlay |
| Buton (sessiz) | 22 | 15 | basınca GND, `gpio-key` overlay |
| Kızılötesi alıcı | 5 | 29 | `gpio-ir` overlay |
| Röle (güç butonu kilidi) | 6 | 31 | yazılım sürer (`backend/relay.py`) |
| LED halka (WS2812B) | 10 | 19 | ayar: `leds.gpio` (RP1 PIO ile sürülür) |
| DAC Pro (I2S) | 18, 19, 21 | 12, 35, 40 | kart üstünden |
| I2C | 2, 3 | 3, 5 | DAC Pro ve ileride ADC / FM |
| Planlanan: fan PWM | 13 | 33 | yeni kart |
| Planlanan: ADC verisi | 20 | 38 | yeni kart (TLV320AIC3104) |

---

## 2. İşletim sistemi

1. **Raspberry Pi OS (64 bit) — Debian 13 "trixie"** tabanlı sürümü yazın. Lite sürüm yeterlidir; masaüstü gerekmez.
2. İlk açılışta kullanıcı `can` oluşturun, Wi-Fi / SSH açın.
3. Sistemi güncelleyin:
   ```bash
   sudo apt update && sudo apt full-upgrade -y
   ```
4. Kullanıcıyı gerekli gruplara ekleyin:
   ```bash
   sudo usermod -aG audio,video,input,gpio,i2c,spi,render,plugdev,cdrom,netdev can
   ```

## 3. Paketler

```bash
sudo apt install -y \
  git python3-venv python3-dev build-essential \
  labwc swaybg wlr-randr grim chromium \
  mpd mpc alsa-utils caps \
  bluez bluez-alsa-utils \
  shairport-sync avahi-daemon \
  ffmpeg cdparanoia flac lame \
  samba network-manager iw \
  plymouth \
  v4l-utils \
  libwidevinecdm0
```

- `libwidevinecdm0`: Spotify web oynatıcısı için (şifreli ses).
- `cdparanoia flac lame`: CD çalma ve kopyalama.
- Spotify Connect (go-librespot) paket değildir: cihazda **Ayarlar › DLNA ve AirPlay › Spotify Connect › Kur** ile GitHub'dan indirilir.

## 4. Projeyi indirme ve Python ortamı

```bash
cd /home/can
git clone https://github.com/STMauido/stm-audio.git mediaplayer
cd mediaplayer
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
make -C native/mh_eq            # ekolayzır eklentisi (mh_eq.so)
python3 tools/build.py          # arayüzü derler: frontend/index.html, frontend/viz.html
```

## 5. Önyükleme ayarları (`/boot/firmware/config.txt`)

Dosyanın sonuna ekleyin (DAC Pro HAT olarak algılanmıyorsa `dtoverlay=rpi-dacpro` satırını da ekleyin):

```ini
[all]
# Ekran: 5" DSI panel, yatay
dtoverlay=vc4-kms-dsi-ili9881-5inch,rotation=270
# Dahili Bluetooth kapalı (USB Bluetooth modülü kullanılır)
dtoverlay=disable-bt-pi5
# Kızılötesi alıcı
dtoverlay=gpio-ir,gpio_pin=5,rc-map-name=rc-empty
```

Encoder ve buton için `config/input-overlays.txt` içeriğini de dosyanın sonuna ekleyin. Ardından yeniden başlatın.

## 6. Ses

```bash
sudo install -m 644 config/asound.conf /etc/asound.conf      # varsayılan kart: DAC Pro
sudo install -m 644 config/mpd.conf /etc/mpd.conf            # MPD çıkışları (DAC, DAC+EQ, Bluetooth, görselleştirici); faad kapalı
sudo systemctl enable --now mpd
sudo bash config/audio/install-eq.sh                         # ekolayzır yolu (arka uç çalışırken)
sudo bash config/audio/install-bt-out.sh                     # Bluetooth hoparlöre çıkış
```

`~/.asoundrc` dosyasına dokunmayın: arka uç (`backend/audio_dsp.py`) seçilen çıkışa (DAC / Bluetooth / TV) göre kendisi yazar.

## 7. Kiosk (açılışta tam ekran arayüz)

1. **Konsolda otomatik oturum:**
   ```bash
   sudo mkdir -p /etc/systemd/system/getty@tty1.service.d
   sudo install -m 644 config/kiosk/autologin.conf /etc/systemd/system/getty@tty1.service.d/autologin.conf
   ```
2. **Oturum açılınca labwc:** `config/kiosk/bash_profile.ek` içeriğini `~/.bash_profile` dosyasının sonuna ekleyin.
3. **labwc ayarları** (autostart → `scripts/kiosk.sh`, dokunmatik eşleme, TV oynatıcı kuralı):
   ```bash
   mkdir -p ~/.config/labwc && cp config/labwc/* ~/.config/labwc/
   ```
4. **Dokunmatik düzeltme** (Goodix bazen açılışta yanıt vermez):
   ```bash
   sudo install -m 644 config/touch-fix.service /etc/systemd/system/
   sudo systemctl enable touch-fix.service
   ```
5. **Açılış ekranı** (STM.audio logolu Plymouth teması, isteğe bağlı): `sudo bash config/plymouth/install.sh`

## 8. Arka uç servisi

```bash
sudo install -m 644 config/mediahub-backend.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mediahub-backend
```

Arka uç `http://<cihaz-ip>:8000` adresinde çalışır; telefon kumandası `/m/`.

## 9. Depolama (USB / SSD otomatik bağlama, biçimlendirme)

```bash
sudo install -m 755 config/automount/mediahub-automount /usr/local/sbin/mediahub-automount
sudo install -m 644 config/automount/mediahub-mount@.service /etc/systemd/system/
sudo install -m 644 config/automount/99-mediahub-automount.rules /etc/udev/rules.d/
sudo bash config/automount/install-format.sh         # biçimlendirme betiği + şifresiz sudo kuralı (yalnız bu betik)
sudo systemctl daemon-reload && sudo udevadm control --reload
```

Diskler `/media/mediahub/<ad>` altına bağlanır ve müzik kütüphanesine kendiliğinden girer.

## 10. Diğer servisler

```bash
sudo install -m 644 config/ir/99-mediahub-ir.rules /etc/udev/rules.d/   # kızılötesi: tüm kumanda protokolleri
sudo bash config/airplay/install.sh                                      # AirPlay (shairport-sync, arka uç yönetir)
sudo bash config/samba/install.sh                                        # ağ paylaşımı (isteğe bağlı)
```

İnternetten erişim (isteğe bağlı; Sistem › Telefon › İnternetten Erişim düğmesi bunu kullanır):

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale set --operator=can          # arayüz şifresiz açıp kapatabilsin
```

## 11. İlk açılış

1. Cihazı yeniden başlatın. Logo, ardından arayüz gelir; **kurulum sihirbazı** (dil, Wi-Fi, ses çıkışı) açılır.
2. Kumandayı tanıtın: Ayarlar › Kumanda.
3. Uygulamalara giriş yapın (YouTube: TV kodu ile; diğerleri hesapla).
4. Kontrol: `/home/can/mediaplayer/.venv/bin/python tools/selftest.py --deep` → tüm kontroller "✓" olmalı.

## 12. Güncelleme

- **Cihazda:** Ayarlar › Sistem › Yazılım. Cihaz GitHub'daki son sürümü indirir, arayüzü derler, arka ucu yeniden başlatır; sorun olursa önceki sürüme döner.
- **Geliştirici:** değişikliklerden sonra `tools/release.sh <sürüm> <notlar.md>`. Betik önce `tools/selftest.py`'yi çalıştırır, geçerse sürümü etiketleyip GitHub'a gönderir.

## 13. Bilinen ayrıntılar

- **MPD faad:** `/etc/mpd.conf` sonunda `faad` çözücüsü kapalıdır. Bu olmadan Ses Düzenleyici'de .aac kayıtlar sarılamaz. Ayardan sonra MPD'yi yeniden başlatın (`systemctl restart mpd`; MPD `can` kullanıcısıyla çalışıyorsa `kill -TERM <mpd pid>` de yeter, ilk bağlantıda yeniden açılır).
- **Kalıcı veri:** ayarlar, istasyonlar, favoriler, listeler, uygulama girişleri `data/` klasöründedir (git'e girmez). Başka bir cihaza taşırken bu klasörü ya da Ayarlar › Sistem › Yazılım › Yedekleme'yi kullanın.
- **TV oynatıcı kuralı:** `~/.config/labwc/rc.xml` içindeki `mediahub-tv` bloğunu arka uç (`backend/display.py`) TV'nin bağlı olduğu HDMI'ye göre kendisi günceller.
