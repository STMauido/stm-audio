#!/bin/bash
# Bluetooth hoparlöre ses çıkışını kurar (bir kez):  sudo bash ~/mediaplayer/config/audio/install-bt-out.sh
# MPD'ye "Bluetooth" ve "Bluetooth + EQ" çıkışlarını, ALSA'ya Bluetooth ses aygıtlarını ekler. Müzik bir an kesilir.
set -e
cd "$(dirname "$0")/.."
[ -f /etc/asound.conf.btout-oncesi ] || cp /etc/asound.conf /etc/asound.conf.btout-oncesi
[ -f /etc/mpd.conf.btout-oncesi ] || cp /etc/mpd.conf /etc/mpd.conf.btout-oncesi
install -m 644 asound.conf /etc/asound.conf
install -m 644 mpd.conf /etc/mpd.conf
systemctl restart mpd
sleep 2
curl -s -X POST http://127.0.0.1:8000/api/audio/reload >/dev/null && echo "Hazır: Bluetooth sayfasında bağlı hoparlörde \"Sesi buraya gönder\" düğmesi çıkacak." || echo "Kuruldu; cihazı yeniden başlatın."
