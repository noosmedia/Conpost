#!/usr/bin/env bash
# Richtet Conpost ein: Benutzerdienst für den Server, Startmenü-Eintrag, Symbol.
set -euo pipefail
DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
APPS="${HOME}/.local/share/applications"
ICONS="${HOME}/.local/share/icons/hicolor"
UNITS="${HOME}/.config/systemd/user"
NODE="$(command -v node || true)"
[ -z "$NODE" ] && [ -x "${HOME}/.local/bin/node" ] && NODE="${HOME}/.local/bin/node"
[ -z "$NODE" ] && { echo "Node.js nicht gefunden"; exit 1; }
mkdir -p "$APPS" "$ICONS/scalable/apps" "$UNITS" "${HOME}/.cache/conpost"

# Server-Dienst (wird von bin/conpost bei Bedarf gestartet)
sed -e "s#@DIR@#${DIR}#g" -e "s#@NODE@#${NODE}#g" "$DIR/bin/conpost.service" > "$UNITS/conpost.service"
systemctl --user daemon-reload

# Symbol + Zwischenspeicher erneuern (-t: auch ohne index.theme, -f: erzwingen)
cp "$DIR/assets/conpost-icon.svg" "$ICONS/scalable/apps/conpost.svg"
# zusätzlich PNG in üblichen Größen (manche Leisten und Menüs bevorzugen PNG)
python3 - "$DIR/assets/conpost-icon.svg" "$ICONS" <<'PY' || true
import sys, os, gi
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf
src, base = sys.argv[1], sys.argv[2]
for s in (16, 22, 24, 32, 48, 64, 128, 256, 512):
    d = os.path.join(base, f'{s}x{s}', 'apps'); os.makedirs(d, exist_ok=True)
    GdkPixbuf.Pixbuf.new_from_file_at_size(src, s, s).savev(os.path.join(d, 'conpost.png'), 'png', [], [])
PY
gtk-update-icon-cache -f -t "$ICONS" >/dev/null 2>&1 || true

cat > "$APPS/conpost.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Conpost
GenericName=Social-Media-Zentrale
Comment=Inhalte planen und automatisch auf allen Social-Media-Kanälen posten
Exec=$DIR/bin/conpost
Icon=conpost
Terminal=false
Categories=Network;Office;
Keywords=Social Media;Instagram;TikTok;YouTube;Facebook;Pinterest;LinkedIn;Posten;Planen;
StartupWMClass=Conpost
DESK
chmod +x "$APPS/conpost.desktop"
update-desktop-database "$APPS" >/dev/null 2>&1 || true
echo "Conpost eingerichtet: Dienst $UNITS/conpost.service, Startmenü $APPS/conpost.desktop"
# Dienst beim Anmelden automatisch starten (damit geplante Beiträge auch ohne offenes Fenster gepostet werden)
systemctl --user enable conpost.service >/dev/null 2>&1 || true
systemctl --user restart conpost.service >/dev/null 2>&1 || true
