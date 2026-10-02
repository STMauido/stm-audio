#!/bin/bash
# Ağ paylaşımını kurar (bir kez):  sudo bash config/samba/install.sh
set -e
cd "$(dirname "$0")"
apt-get install -y samba
if ! grep -q "^\[Diskler\]" /etc/samba/smb.conf; then
    cp /etc/samba/smb.conf /etc/samba/smb.conf.bak
    printf '\n' >> /etc/samba/smb.conf
    cat mediahub-shares.conf >> /etc/samba/smb.conf
fi
# yeni takılan ext4 SSD'ler kullanıcıya ait olsun diye güncel automount betiği
install -m 755 ../automount/mediahub-automount /usr/local/sbin/mediahub-automount
testparm -s >/dev/null
systemctl enable --now smbd nmbd
systemctl restart smbd nmbd
echo
echo "Samba şifresi belirleyin (bilgisayardan bağlanırken sorulacak):"
smbpasswd -a can
echo
echo "Hazır: Windows'ta Dosya Gezgini adres çubuğuna  \\\\cm5Player  yazın."
