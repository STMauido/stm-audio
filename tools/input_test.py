#!/usr/bin/env python3
"""Encoder ve buton olaylarını canlı gösterir (kalibrasyon için).

Encoder'ı TEK tık çevir: "bu tık = N geçiş" satırı, ayarlardaki counts_per_detent
değerinin ne olması gerektiğini söyler (çoğu encoder 4, bazıları 2).
Çıkış: Ctrl+C
"""
import os
import select
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from input_devices import EV_KEY, EV_REL, EVENT, find_devices  # noqa: E402

devices = find_devices()
if not devices:
    sys.exit("Encoder/buton bulunamadı: config.txt'deki dtoverlay satırları yüklü mü?")
fds = {os.open(path, os.O_RDONLY): kind for kind, path in devices.items()}
print("Dinleniyor:", ", ".join(f"{k}={p}" for k, p in devices.items()), "(Ctrl+C ile çık)")

count, last = 0, 0.0
try:
    while True:
        ready, _, _ = select.select(list(fds), [], [], 0.25)
        now = time.monotonic()
        if count and not ready and now - last > 0.25:
            print(f"   bu tık = {abs(count)} geçiş  ({'saat yönü' if count > 0 else 'ters yön'})")
            count = 0
        for fd in ready:
            data = os.read(fd, EVENT.size * 64)
            for i in range(0, len(data) - EVENT.size + 1, EVENT.size):
                _s, _us, typ, code, value = EVENT.unpack_from(data, i)
                if typ == EV_REL:
                    count += value
                    last = now
                elif typ == EV_KEY and value in (0, 1):
                    print("buton", "BASILDI" if value else "bırakıldı")
except KeyboardInterrupt:
    pass
