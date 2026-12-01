#!/bin/zsh
# Builds UGO.app in packaging/macos/build/, packed as UGO-macos.tar.gz, plus the install.sh
# that downloads it. Publish both: the tarball as a release asset at RELEASE_URL, install.sh
# where the landing page serves it.
# The app carries the code at HEAD, the built interface and a pinned uv; Python, libraries
# and models are downloaded on the user's Mac at first launch (see Launcher.swift).
set -eu
HERE="${0:A:h}"
ROOT="${HERE:h:h}"
OUT="$HERE/build"
APP="$OUT/UGO.app"
RES="$APP/Contents/Resources"
VERSION=$(sed -n 's/^version = "\(.*\)"/\1/p' "$ROOT/pyproject.toml")
BUILD=$(date +%Y%m%d%H%M)
COMMIT=$(git -C "$ROOT" rev-parse --short HEAD)
# What ships: everything else in the repository (notes, agent files, tests) stays out.
SHIPPED=(ugo scripts voices avatars policy web pyproject.toml uv.lock README.md)
RELEASE_URL="https://github.com/daedal-one/ugo-assistant/releases/download/v$VERSION/UGO-macos.tar.gz"
UV_VERSION=0.9.28
UV_SHA256=12163fe09eb292d3ad1ea0f132a84485c902e2ff360d57562bf676e6615fcba0

rm -rf "$OUT"
mkdir -p "$APP/Contents/MacOS" "$RES/bin" "$RES/app" "$RES/licenses/uv"

echo "· codice (commit $COMMIT)"
# Committed files only, so the same commit always gives the same app.
git -C "$ROOT" archive HEAD "${SHIPPED[@]}" | tar -x -C "$RES/app"

echo "· interfaccia"
# Built from the same commit, in a scratch copy, so local edits cannot leak in.
WEB="$OUT/web-src"
mkdir -p "$WEB"
git -C "$ROOT" archive HEAD web scripts/copy-vad.mjs | tar -x -C "$WEB"
ln -s "$ROOT/web/node_modules" "$WEB/web/node_modules"
(cd "$WEB/web" && pnpm assets >/dev/null && pnpm exec vite build --logLevel error)
rsync -a "$WEB/web/dist" "$RES/app/web/"
rm -rf "$WEB"

echo "· uv $UV_VERSION"
curl -sSfL -o "$OUT/uv.tar.gz" \
  "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-aarch64-apple-darwin.tar.gz"
echo "$UV_SHA256  $OUT/uv.tar.gz" | shasum -a 256 -c --status
tar -xzf "$OUT/uv.tar.gz" -C "$OUT"
cp "$OUT/uv-aarch64-apple-darwin/uv" "$RES/bin/uv"
cp "$HERE/third-party/uv/"* "$RES/licenses/uv/"
rm -rf "$OUT/uv.tar.gz" "$OUT/uv-aarch64-apple-darwin"

echo "· launcher"
swiftc -O -target arm64-apple-macos13 "$HERE/Launcher.swift" -o "$APP/Contents/MacOS/UGO"
sed -e "s/__VERSION__/$VERSION/" -e "s/__BUILD__/$BUILD/" -e "s/__COMMIT__/$COMMIT/" \
  "$HERE/Info.plist" > "$APP/Contents/Info.plist"

echo "· icona"
ICONSET="$OUT/UGO.iconset"
mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
  sips -z $size $size "$HERE/icon-1024.png" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) "$HERE/icon-1024.png" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$RES/UGO.icns"
rm -rf "$ICONSET"

# Ad-hoc signature: enough to run on Apple Silicon when the app is not quarantined.
codesign --force --deep --sign - "$APP"

echo "· pacchetto"
# Downloaded with curl, the archive gets no quarantine flag, so the ad-hoc signature is enough.
COPYFILE_DISABLE=1 tar -czf "$OUT/UGO-macos.tar.gz" -C "$OUT" UGO.app
SHA=$(shasum -a 256 "$OUT/UGO-macos.tar.gz" | cut -d' ' -f1)
sed -e "s|__APP_URL__|$RELEASE_URL|" -e "s|__APP_SHA256__|$SHA|" "$HERE/install.sh" > "$OUT/install.sh"
echo "Pronto: $OUT/UGO-macos.tar.gz ($(du -h "$OUT/UGO-macos.tar.gz" | cut -f1)) e $OUT/install.sh"
echo "Versione $VERSION ($BUILD, $COMMIT), sha256 $SHA"
