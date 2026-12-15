#!/usr/bin/env bash
# Legt alles bereit, was in das Electron-Paket kommt:
#   app-src/  Server, Oberfläche, Symbole und die benötigten Node-Module aus dem Projekt
#   ffmpeg/   ffmpeg und ffprobe für das Zielsystem (Mediathek: Metadaten und Vorschaubilder)
# Aufruf: stage.sh win|linux|mac-arm64|mac-x64
set -euo pipefail
TARGET="${1:?win, linux, mac-arm64 oder mac-x64 angeben}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$HERE"
# Versionsnummer aus dem Projekt übernehmen
npm pkg set version="$(node -p "require('../../package.json').version")"
rm -rf app-src ffmpeg ffmpeg-dl
mkdir -p app-src/assets ffmpeg ffmpeg-dl

# Programmdateien
cp -r "$ROOT/server" "$ROOT/public" app-src/
cp "$ROOT/package.json" "$ROOT/LICENSE" app-src/
cp "$ROOT/assets/conpost-icon.svg" "$ROOT/assets/icon.svg" app-src/assets/
cp build/icon.png app-src/assets/conpost-icon.png

# Node-Module des Servers (eigener Ordner, damit das node_modules des Projekts unberührt bleibt).
# --ignore-scripts: die optionalen Beschleuniger von ssh2 (cpu-features) werden nicht gebraucht.
# simple-icons wird nur beim Entwickeln gebraucht (die Logos stehen in public/js/brands.js).
mkdir -p ffmpeg-dl/npm
cp "$ROOT/package.json" "$ROOT/package-lock.json" ffmpeg-dl/npm/
( cd ffmpeg-dl/npm && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund >/dev/null )
rm -rf ffmpeg-dl/npm/node_modules/simple-icons
mv ffmpeg-dl/npm/node_modules app-src/node_modules

# ffmpeg
BASE="https://github.com/BtbN/FFmpeg-Builds/releases/download/latest"
if [ "$TARGET" = win ]; then
  curl -fsSL -o ffmpeg-dl/ff.zip "$BASE/ffmpeg-master-latest-win64-gpl.zip"
  if command -v unzip >/dev/null 2>&1; then unzip -q ffmpeg-dl/ff.zip -d ffmpeg-dl
  else powershell.exe -NoProfile -Command "Expand-Archive -Path ffmpeg-dl/ff.zip -DestinationPath ffmpeg-dl"; fi
  cp ffmpeg-dl/*/bin/ffmpeg.exe ffmpeg-dl/*/bin/ffprobe.exe ffmpeg/
elif [ "${TARGET%%-*}" = mac ]; then
  # macOS: ffmpeg 6.1.1 von eugeneware/ffmpeg-static (dieselbe Quelle wie das npm-Paket ffmpeg-static),
  # ffprobe aus @ffprobe-installer/darwin-<arch> (wie bei Medina)
  ARCH="${TARGET#mac-}"
  curl -fsSL "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-darwin-$ARCH.gz" | gunzip > ffmpeg/ffmpeg
  mkdir -p ffmpeg-dl/probe
  ( cd ffmpeg-dl && npm pack "@ffprobe-installer/darwin-$ARCH" --silent >/dev/null && tar -xzf ffprobe-installer-*.tgz -C probe )
  cp ffmpeg-dl/probe/package/ffprobe ffmpeg/ffprobe
  chmod +x ffmpeg/ffmpeg ffmpeg/ffprobe
else
  curl -fsSL -o ffmpeg-dl/ff.tar.xz "$BASE/ffmpeg-master-latest-linux64-gpl.tar.xz"
  tar -xJf ffmpeg-dl/ff.tar.xz -C ffmpeg-dl
  cp ffmpeg-dl/*/bin/ffmpeg ffmpeg-dl/*/bin/ffprobe ffmpeg/
  chmod +x ffmpeg/ffmpeg ffmpeg/ffprobe
fi
rm -rf ffmpeg-dl
echo "bereit: $(du -sh app-src | cut -f1) Programm, $(du -sh ffmpeg | cut -f1) ffmpeg"
