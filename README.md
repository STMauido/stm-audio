# STM.audio — CM5 Medya Oynatıcı

Raspberry Pi Compute Module 5 üzerinde dokunmatik ekranlı ev müzik ve medya cihazı: web radyo, müzik çalar, CD,
video, YouTube / Spotify / SoundCloud, Bluetooth / AirPlay / Spotify Connect / DLNA, TV çıkışı, spektrum, ekolayzır.

- **Özellikler:** [docs/OZELLIKLER.md](docs/OZELLIKLER.md)
- **Sıfırdan kurulum:** [docs/KURULUM.md](docs/KURULUM.md)

## Klasörler
- `frontend/` — Arayüz kaynakları (`frontend/src/`; `tools/build.py` ile `frontend/index.html` üretilir), web kumanda (`frontend/m/`)
- `backend/`  — Python (FastAPI) sunucusu, MPD ve donanım denetimi
- `native/`   — Ekolayzır ses eklentisi (C, LADSPA)
- `config/`   — Sistem ayar dosyaları ve kurulum betikleri (MPD, ALSA, systemd, labwc, otomatik bağlama, Samba, AirPlay, açılış ekranı)
- `scripts/`  — Kiosk başlatıcı, dokunmatik düzeltme
- `tools/`    — Derleme, sürüm yayınlama, kendi kendini sınama, uzun çalışma testi

## Lisans

GPL-3.0: bkz. [LICENSE](LICENSE). Spektrumdaki ibreli tema görselleri PeppyMeter projesinden uyarlanmıştır.
