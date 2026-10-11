#!/bin/bash
# AirPlay alıcısı (shairport-sync) kurulumu — bir kez: sudo bash ~/mediaplayer/config/airplay/install.sh
# Paket kurulur, sistem servisi kapatılır: alıcıyı arka uç (backend/airplay.py) kendi ayarlarıyla başlatır
# (Ayarlar > DLNA ve AirPlay). Bonjour duyurusu için avahi-daemon açık olmalı.
set -e
apt-get install -y shairport-sync avahi-daemon curl
systemctl disable --now shairport-sync 2>/dev/null || true
systemctl enable --now avahi-daemon
echo
shairport-sync -V || true
echo
echo "Tamam. Arka ucu yeniden başlatın ya da cihazı yeniden açın; iPhone'da Denetim Merkezi > ses çıkışı listesinde cihaz görünecek."
