#!/usr/bin/env bash
set -euo pipefail

project="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
android_jar="${ANDROID_PLATFORM_JAR:-${sdk}/platforms/android-35/android.jar}"
tools="${ANDROID_BUILD_TOOLS:-${sdk}/build-tools/35.0.0}"
output="${1:-$project/android/out/Eco-Estudio.apk}"
keystore="${ECO_DEBUG_KEYSTORE:-$project/android/out/debug.keystore}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/res/drawable-nodpi" "$work/assets" "$work/classes" "$work/dex"
mkdir -p "$(dirname "$output")" "$(dirname "$keystore")"
cp "$project/public/icon-192.png" "$work/res/drawable-nodpi/eco.png"
cp "$project/public/"* "$work/assets/"
if [[ -n "${ECO_PREVIEW_URL:-}" ]]; then
  if [[ ! "$ECO_PREVIEW_URL" =~ ^https://[a-zA-Z0-9.-]+/?$ ]]; then
    printf '%s\n' 'ECO_PREVIEW_URL debe ser una URL HTTPS sin ruta ni credenciales.' >&2
    exit 1
  fi
  printf '%s\n' "$ECO_PREVIEW_URL" > "$work/assets/preview-url.txt"
fi

"$tools/aapt2" compile --dir "$work/res" -o "$work/resources.zip"
"$tools/aapt2" link -I "$android_jar" --manifest "$project/android/AndroidManifest.xml" \
  -A "$work/assets" -o "$work/unsigned.apk" "$work/resources.zip"

java_source="$project/android/src/org/proyectqa/eco/MainActivity.java"
if [[ -n "${ECJ_JAR:-}" ]]; then
  java -jar "$ECJ_JAR" -source 8 -target 8 -proc:none -classpath "$android_jar" -d "$work/classes" "$java_source"
else
  javac --release 8 -classpath "$android_jar" -d "$work/classes" "$java_source"
fi

mapfile -d '' classes < <(find "$work/classes" -name '*.class' -print0)
"$tools/d8" --lib "$android_jar" --min-api 30 --output "$work/dex" "${classes[@]}"
(cd "$work/dex" && zip -q "$work/unsigned.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/unsigned.apk" "$work/aligned.apk"

if [[ ! -f "$keystore" ]]; then
  keytool -genkeypair -keystore "$keystore" -storetype PKCS12 \
    -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -dname 'CN=Eco Estudio Debug'
fi
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias androiddebugkey \
  --ks-pass pass:android --out "$output" "$work/aligned.apk"
"$tools/apksigner" verify --print-certs "$output"
