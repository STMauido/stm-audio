#!/bin/bash
# Yeni ekolayzır motorunu (native/mh_eq: grafik + parametrik EQ) ses sistemine tanıtır (bir kez):
#   sudo bash ~/mediaplayer/config/audio/install-eq.sh
# Eski motora dönmek için:  sudo cp /etc/asound.conf.eq10 /etc/asound.conf  ve aynı son satırdaki curl komutu.
set -e
cd "$(dirname "$0")/.."
[ -f ../native/mh_eq/mh_eq.so ] || { echo "HATA: native/mh_eq/mh_eq.so yok"; exit 1; }
[ -f /etc/asound.conf.eq10 ] || cp /etc/asound.conf /etc/asound.conf.eq10
install -m 644 asound.conf /etc/asound.conf
curl -s -X POST http://127.0.0.1:8000/api/audio/reload >/dev/null && echo "Hazır: yeni ekolayzır motoru etkin." || echo "Kuruldu; backend'e ulaşılamadı, cihazı yeniden başlatın."
