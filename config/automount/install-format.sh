#!/bin/bash
# Depolama sayfasındaki "Biçimlendir" için sistem yardımcısını kurar (bir kez):
#   sudo bash ~/mediaplayer/config/automount/install-format.sh
set -e
cd "$(dirname "$0")"
install -m 755 mediahub-format /usr/local/sbin/mediahub-format
install -m 755 mediahub-automount /usr/local/sbin/mediahub-automount
visudo -cf mediahub-format.sudoers >/dev/null
install -m 440 mediahub-format.sudoers /etc/sudoers.d/mediahub-format
echo "Hazır: Depolama sayfasında diskleri biçimlendirebilirsin."
