#!/bin/bash
# Kurulu cihaza Kumanda paylaşımını ekler (bir kez):  sudo bash config/samba/kumanda-share.sh
# Yeni kurulumda gerekmez: install.sh mediahub-shares.conf ile birlikte ekler.
set -e
cd "$(dirname "$0")"
install -d -o can -g can /home/can/Kumanda
if ! grep -q "^\[Kumanda\]" /etc/samba/smb.conf; then
    cp /etc/samba/smb.conf /etc/samba/smb.conf.bak
    # yalnız [Kumanda] bölümü (bir sonraki bölüm başlığına ya da yoruma kadar)
    { printf '\n'; awk '/^\[Kumanda\]/{on=1} on&&/^(\[|#)/&&!/^\[Kumanda\]/{on=0} on' mediahub-shares.conf; } >> /etc/samba/smb.conf
fi
testparm -s >/dev/null
systemctl reload smbd
echo "Hazır: \\\\cm5Player\\Kumanda"
