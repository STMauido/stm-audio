#!/bin/bash
# Depolama sayfasındaki "Disk sağlığı" için gerekenleri kurar (bir kez):
#   sudo bash ~/mediaplayer/config/automount/install-smart.sh
set -e
cd "$(dirname "$0")"
apt-get install -y smartmontools mmc-utils
install -m 755 mediahub-smart /usr/local/sbin/mediahub-smart
visudo -cf mediahub-smart.sudoers >/dev/null
install -m 440 mediahub-smart.sudoers /etc/sudoers.d/mediahub-smart
echo "Hazır: Depolama sayfasında disk sağlığı görünecek."
