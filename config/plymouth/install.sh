#!/bin/bash
# CM5 Media Hub - açılış ekranı kurulumu (sudo ile çalıştırın: sudo bash install.sh)
# - Plymouth + STM.audio teması, swaybg (arayüz gelene kadar logolu arka plan)
# - Raspberry gökkuşağı karesi, çekirdek yazıları, imleç gizlenir
# Değişen dosyaların yedeği: /boot/firmware/*.mediahub-yedek
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
CMD=/boot/firmware/cmdline.txt
CFG=/boot/firmware/config.txt

apt-get install -y plymouth swaybg

rm -rf /usr/share/plymouth/themes/stm-audio
cp -r "$HERE/stm-audio" /usr/share/plymouth/themes/stm-audio

cp -n "$CMD" "$CMD.mediahub-yedek"
cp -n "$CFG" "$CFG.mediahub-yedek"
# cmdline.txt tek satırdır: eksik olan seçenekleri sona ekle
for opt in quiet splash loglevel=3 logo.nologo vt.global_cursor_default=0 plymouth.ignore-serial-consoles; do
  grep -qw -- "$opt" "$CMD" || sed -i "1 s|\$| $opt|" "$CMD"
done
grep -q '^disable_splash=1' "$CFG" || echo 'disable_splash=1' >> "$CFG"

# temayı seç ve initramfs'i yeniden oluştur (açılışın en başında görünsün)
plymouth-set-default-theme -R stm-audio

echo
echo "cmdline.txt: $(cat $CMD)"
echo TAMAM
