#!/bin/bash
# CM5 Media Hub: DSI ekranın dokunmatik denetleyicisi (Goodix, i2c 0-005d) açılışta
# bazen hazır olmadan yoklanır ve sürücü vazgeçer ("I2C communication failure -121").
# Bağlı değilse sürücüyü yeniden bağlar (sıfırlama adımı tekrar çalışır); 10 deneme.
DEV=0-005d
DRV=/sys/bus/i2c/drivers/Goodix-TS
for i in $(seq 1 10); do
  if [ -e "/sys/bus/i2c/devices/$DEV/driver" ]; then
    echo "dokunmatik hazır"
    exit 0
  fi
  if echo "$DEV" > "$DRV/bind" 2>/dev/null; then
    echo "dokunmatik bağlandı ($i. deneme)"
    exit 0
  fi
  sleep 2
done
echo "dokunmatik bağlanamadı" >&2
exit 1
