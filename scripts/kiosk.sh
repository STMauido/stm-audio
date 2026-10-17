#!/bin/bash
# CM5 Media Hub - kiosk başlatıcı (labwc autostart tarafından çağrılır)
# Aynı anda tek kopya çalışsın
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/mediahub-kiosk.lock"
flock -w 20 9 || exit 0   # eski kopya kapanıyorsa bekle

URL="http://localhost:8000/"
KIOSK_URL="${URL}?kiosk=1"

# Ekranı yatay çevir (DSI panel doğal olarak 720x1280 dikey)
wlr-randr --output DSI-2 --transform 90

# Arayüz açılana kadar arkada STM.audio logosu (açılış ekranıyla aynı yerde; swaybg yoksa atla)
SPLASH=/home/can/mediaplayer/frontend/icons/brand/splash-1280x720.png
if command -v swaybg >/dev/null && ! pgrep -x swaybg >/dev/null; then
  swaybg -o DSI-2 -i "$SPLASH" -m fill -c 000000 9>&- &
fi

# Backend hazır olana kadar bekle (en fazla 30 sn)
for i in $(seq 1 60); do
  curl -sf "${URL}api/health" >/dev/null && break
  sleep 0.5
done

# Chromium kapanırsa/çökerse 2 sn sonra yeniden aç (labwc kapanınca döngü de biter)
LABWC_PID=$(pgrep -o -x labwc)
PREFS="$HOME/.config/chromium/Default/Preferences"
while kill -0 "$LABWC_PID" 2>/dev/null; do
# önceki kapanış "çöktü" sayılmasın (cihaz kapanırken / yeniden açılırken): "sayfaları geri yükle" balonu çıkmasın
[ -f "$PREFS" ] && sed -i 's/"exit_type":"[A-Za-z]*"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$PREFS"
chromium \
  --kiosk "$KIOSK_URL" \
  --ozone-platform=wayland \
  --noerrdialogs --disable-infobars --no-first-run --lang=tr \
  --password-store=basic \
  --disable-pinch --overscroll-history-navigation=0 \
  --disable-features=Translate,TouchpadOverscrollHistoryNavigation \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --disk-cache-dir=/tmp/chromium-cache \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 \
  9>&-   # kilit dosyası Chromium'a geçmesin
sleep 2
done
