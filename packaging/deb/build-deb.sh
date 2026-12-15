#!/usr/bin/env bash
# Baut das .deb-Paket von Conpost (natives GTK/WebKit-Fenster wie bin/conpost-app.py).
#   /opt/conpost                             Programm, mit eigenem Node.js (Ubuntu 24.04 hat nur Node 18)
#   /usr/bin/conpost                         Startbefehl
#   /usr/lib/systemd/user/conpost.service    Server als Benutzerdienst, startet beim Anmelden
#                                            (damit geplante Beiträge auch ohne offenes Fenster gepostet werden)
#   Startmenü-Eintrag und Symbole
# Aufruf: packaging/deb/build-deb.sh   → Ergebnis in packaging/deb/dist/
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
NODE_MAJOR=24
WORK="$HERE/work"
PKG="$WORK/conpost_${VERSION}_amd64"
OPT="$PKG/opt/conpost"
rm -rf "$WORK"
mkdir -p "$OPT/bin" "$OPT/assets" "$PKG/DEBIAN" "$PKG/usr/bin" \
  "$PKG/usr/lib/systemd/user" "$PKG/usr/share/applications" "$PKG/usr/share/icons/hicolor/scalable/apps" \
  "$PKG/usr/share/icons/hicolor/512x512/apps" "$HERE/dist"

# Programmdateien
cp -r "$ROOT/server" "$ROOT/public" "$OPT/"
cp "$ROOT/package.json" "$ROOT/LICENSE" "$OPT/"
mkdir -p "$PKG/usr/share/doc/conpost" && cp "$ROOT/LICENSE" "$PKG/usr/share/doc/conpost/copyright"
cp "$ROOT/bin/conpost" "$ROOT/bin/conpost-app.py" "$OPT/bin/"
cp "$ROOT/assets/conpost-icon.svg" "$ROOT/assets/icon.svg" "$OPT/assets/"

# Node-Module des Servers (eigener Ordner, das node_modules des Projekts bleibt unberührt)
mkdir -p "$WORK/npm"
cp "$ROOT/package.json" "$ROOT/package-lock.json" "$WORK/npm/"
( cd "$WORK/npm" && npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund >/dev/null )
rm -rf "$WORK/npm/node_modules/simple-icons"
mv "$WORK/npm/node_modules" "$OPT/node_modules"

# Node.js (offizieller Build, nur das Programm selbst, Prüfsumme wird kontrolliert)
NODE_TAR="$(curl -fsSL "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/SHASUMS256.txt" | grep -oE "node-v[0-9.]+-linux-x64\.tar\.xz" | head -1)"
curl -fsSL -o "$WORK/node.tar.xz" "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/$NODE_TAR"
( cd "$WORK" && curl -fsSL "https://nodejs.org/dist/latest-v${NODE_MAJOR}.x/SHASUMS256.txt" | grep " $NODE_TAR\$" | sed "s#$NODE_TAR#node.tar.xz#" | sha256sum -c - >/dev/null )
mkdir -p "$OPT/node/bin"
tar -xJf "$WORK/node.tar.xz" -C "$WORK"
cp "$WORK/${NODE_TAR%.tar.xz}/bin/node" "$OPT/node/bin/node"
cp "$WORK/${NODE_TAR%.tar.xz}/LICENSE" "$OPT/node/LICENSE"

# Startbefehl, Dienst, Startmenü, Symbole
ln -s /opt/conpost/bin/conpost "$PKG/usr/bin/conpost"
cat > "$PKG/usr/lib/systemd/user/conpost.service" <<'UNIT'
[Unit]
Description=Conpost – Social-Media-Zentrale (Server und Automatik)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/conpost
ExecStartPre=/bin/mkdir -p %h/.cache/conpost
ExecStart=/opt/conpost/node/bin/node --disable-warning=ExperimentalWarning /opt/conpost/server/index.js
Restart=on-failure
RestartSec=2
StandardOutput=append:%h/.cache/conpost/server.log
StandardError=append:%h/.cache/conpost/server.log

[Install]
WantedBy=default.target
UNIT
cat > "$PKG/usr/share/applications/conpost.desktop" <<'DESK'
[Desktop Entry]
Type=Application
Name=Conpost
GenericName=Social-Media-Zentrale
Comment=Inhalte planen und automatisch auf allen Social-Media-Kanälen posten
Exec=/usr/bin/conpost
Icon=conpost
Terminal=false
Categories=Network;Office;
Keywords=Social Media;Instagram;TikTok;YouTube;Facebook;Pinterest;LinkedIn;Posten;Planen;
StartupWMClass=Conpost
DESK
cp "$ROOT/assets/conpost-icon.svg" "$PKG/usr/share/icons/hicolor/scalable/apps/conpost.svg"
cp "$ROOT/packaging/electron/build/icon.png" "$PKG/usr/share/icons/hicolor/512x512/apps/conpost.png"

# Rechte
find "$PKG" -type d -exec chmod 755 {} +
find "$PKG" -type f -exec chmod 644 {} +
chmod 755 "$OPT/bin/conpost" "$OPT/bin/conpost-app.py" "$OPT/node/bin/node"

# Paketbeschreibung
SIZE="$(du -sk "$PKG" | cut -f1)"
cat > "$PKG/DEBIAN/control" <<CTRL
Package: conpost
Version: ${VERSION}
Section: net
Priority: optional
Architecture: amd64
Maintainer: noosmedia
Installed-Size: ${SIZE}
Depends: ffmpeg, python3, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, curl
Homepage: https://github.com/noosmedia/conpost
Description: Social-Media-Zentrale: Inhalte planen und automatisch posten
 Conpost plant Beiträge und veröffentlicht sie automatisch auf Instagram,
 Facebook, Threads, TikTok, YouTube, Pinterest und weiteren Kanälen, mit
 Statistiken und Kommentar-Posteingang. Der Server läuft als Benutzerdienst
 (systemctl --user) und postet auch bei geschlossenem Fenster.
CTRL
cat > "$PKG/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
# Dienst für alle Benutzer beim Anmelden starten
if [ "$1" = configure ]; then systemctl --global enable conpost.service >/dev/null 2>&1 || true; fi
exit 0
POST
cat > "$PKG/DEBIAN/prerm" <<'PRERM'
#!/bin/sh
set -e
if [ "$1" = remove ]; then systemctl --global disable conpost.service >/dev/null 2>&1 || true; fi
exit 0
PRERM
cat > "$PKG/DEBIAN/postrm" <<'POSTRM'
#!/bin/sh
set -e
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor || true
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q /usr/share/applications || true
exit 0
POSTRM
chmod 755 "$PKG/DEBIAN/postinst" "$PKG/DEBIAN/prerm" "$PKG/DEBIAN/postrm"

fakeroot dpkg-deb --build -Zxz "$PKG" "$HERE/dist/conpost_${VERSION}_amd64.deb" >/dev/null
rm -rf "$WORK"
ls -la "$HERE/dist/conpost_${VERSION}_amd64.deb"
