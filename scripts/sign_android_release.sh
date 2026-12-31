#!/usr/bin/env bash
# Sign HEETLAK release APK/AAB with a keystore supplied through environment variables.
# Never commit the keystore or its passwords.
# Required:
#   HEETLAK_KEYSTORE_PATH, HEETLAK_KEYSTORE_PASSWORD, HEETLAK_KEY_ALIAS, HEETLAK_KEY_PASSWORD
# Optional:
#   ANDROID_BUILD_TOOLS (default: newest build-tools in $ANDROID_HOME)
#   OUT_DIR (default: dist/android)
set -euo pipefail

: "${HEETLAK_KEYSTORE_PATH:?set HEETLAK_KEYSTORE_PATH}"
: "${HEETLAK_KEYSTORE_PASSWORD:?set HEETLAK_KEYSTORE_PASSWORD}"
: "${HEETLAK_KEY_ALIAS:?set HEETLAK_KEY_ALIAS}"
: "${HEETLAK_KEY_PASSWORD:?set HEETLAK_KEY_PASSWORD}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VERSION="$(node -p "require('./package.json').version")"
OUT_DIR="${OUT_DIR:-$ROOT/dist/android}"
mkdir -p "$OUT_DIR"

APK_IN="android/app/build/outputs/apk/release/app-release-unsigned.apk"
AAB_IN="android/app/build/outputs/bundle/release/app-release.aab"
APK_OUT="$OUT_DIR/heetlak-$VERSION-release.apk"
AAB_OUT="$OUT_DIR/heetlak-$VERSION-release.aab"

BT="${ANDROID_BUILD_TOOLS:-$(ls -d "${ANDROID_HOME:?set ANDROID_HOME}"/build-tools/* 2>/dev/null | sort -V | tail -1)}"
[ -x "$BT/apksigner" ] || { echo "apksigner not found in $BT" >&2; exit 1; }

"$BT/zipalign" -f 4 "$APK_IN" "$OUT_DIR/.aligned.apk"
"$BT/apksigner" sign --ks "$HEETLAK_KEYSTORE_PATH" \
  --ks-pass "env:HEETLAK_KEYSTORE_PASSWORD" \
  --key-pass "env:HEETLAK_KEY_PASSWORD" \
  --ks-key-alias "$HEETLAK_KEY_ALIAS" \
  --out "$APK_OUT" "$OUT_DIR/.aligned.apk"
rm -f "$OUT_DIR/.aligned.apk"
"$BT/apksigner" verify --print-certs "$APK_OUT"

# AAB is signed with jarsigner before upload to Google Play.
if [ -f "$AAB_IN" ]; then
  cp "$AAB_IN" "$AAB_OUT"
  jarsigner -keystore "$HEETLAK_KEYSTORE_PATH" \
    -storepass:env HEETLAK_KEYSTORE_PASSWORD \
    -keypass:env HEETLAK_KEY_PASSWORD \
    -sigalg SHA256withRSA -digestalg SHA-256 \
    -signedjar "$AAB_OUT.tmp" "$AAB_IN" "$HEETLAK_KEY_ALIAS"
  mv "$AAB_OUT.tmp" "$AAB_OUT"
  jarsigner -verify -strict "$AAB_OUT" | tail -2
fi

ls -lh "$APK_OUT" "$AAB_OUT" 2>/dev/null || true
