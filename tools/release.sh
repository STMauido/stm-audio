#!/bin/bash
# Yeni sürüm yayınla: VERSION'ı yükselt, kaydet, GitHub'a gönder, Release oluştur (cihazlar buradan günceller).
#   tools/release.sh 0.5.1 notlar.md
# notlar.md: Türkçe sürüm notları (Markdown; "## Başlık" ve "- madde"). Cihazdaki "Neler yeni" penceresinde görünür.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:?Kullanım: tools/release.sh <sürüm, ör. 0.5.1> <notlar.md>}"
NOTES="${2:?Sürüm notları dosyası gerekli}"
REPO="$(git remote get-url origin | sed -E 's#.*github.com[:/]##; s#\.git$##')"

[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Sürüm 1.2.3 biçiminde olmalı"; exit 1; }
[ -s "$NOTES" ] || { echo "Notlar dosyası boş ya da yok: $NOTES"; exit 1; }
if gh release view "v$VERSION" --repo "$REPO" >/dev/null 2>&1; then echo "v$VERSION zaten yayınlanmış"; exit 1; fi

# derleme hatasız olmalı (cihazlar güncellemede aynı derlemeyi yapar)
python3 tools/build.py >/dev/null

# otomatik kontroller (tools/selftest.py; yalnız okur, çalan sese / ayarlara dokunmaz): biri başarısızsa yayın yapılmaz
if ! .venv/bin/python tools/selftest.py; then echo "Kontroller başarısız: v$VERSION yayınlanmadı"; exit 1; fi

echo "$VERSION" > VERSION
git add -A
git commit -q -m "v$VERSION" -m "$(cat "$NOTES")" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
git push -q origin HEAD
gh release create "v$VERSION" --repo "$REPO" --title "v$VERSION" --notes-file "$NOTES" --target "$(git rev-parse --abbrev-ref HEAD)"
echo "Yayınlandı: v$VERSION ($REPO)"
