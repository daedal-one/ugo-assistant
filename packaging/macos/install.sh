#!/bin/bash
# Installs UGO on a Mac with Apple Silicon:
#   curl -fsSL https://<landing>/install.sh | bash
# Downloads UGO.app, checks its SHA-256, puts it in Applications and opens it. On first
# launch the app downloads Python, its libraries and the voice models (about 7 GB).
# build.sh fills in the two values below for each release.
set -euo pipefail

APP_URL="${UGO_APP_URL:-__APP_URL__}"
APP_SHA256="${UGO_APP_SHA256:-__APP_SHA256__}"
DEST="${UGO_DEST:-/Applications}"

say() { printf '\033[1m%s\033[0m\n' "$*"; }
stop() { printf 'UGO: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || stop "funziona solo su Mac."
[ "$(uname -m)" = arm64 ] || stop "serve un Mac con chip Apple (M1 o successivi)."
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || stop "serve macOS 13 o più recente."
FREE_GB=$(( $(df -k "$HOME" | awk 'NR==2 {print $4}') / 1048576 ))
[ "$FREE_GB" -ge 8 ] || stop "servono circa 8 GB liberi, ne restano $FREE_GB."

# Admin users can write to /Applications; everyone else gets their own Applications folder.
if [ ! -w "$DEST" ]; then
  DEST="$HOME/Applications"
  mkdir -p "$DEST"
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

say "Scarico UGO…"
curl -fSL --progress-bar -o "$TMP/UGO.tar.gz" "$APP_URL"
echo "$APP_SHA256  $TMP/UGO.tar.gz" | shasum -a 256 -c --status \
  || stop "il file scaricato non corrisponde all'originale. Non installo nulla."
tar -xzf "$TMP/UGO.tar.gz" -C "$TMP"

say "Lo metto in ${DEST}…"
# An update replaces only the app: voices, chats and settings live in Application Support.
pkill -x UGO 2>/dev/null || true
rm -rf "$DEST/UGO.app"
mv "$TMP/UGO.app" "$DEST/UGO.app"

say "Fatto. UGO si apre: al primo avvio scarica voce e ascolto, qualche minuto."
[ -n "${UGO_NO_OPEN:-}" ] || open "$DEST/UGO.app"
