#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to your Android SDK folder}"
command -v javac >/dev/null || { echo "Install JDK 17 (including javac) and set JAVA_HOME." >&2; exit 1; }
store_signing_dir="${MOBIPART_SIGNING_DIR:-$PWD/../mobipart-signing}"
if [ -f "$store_signing_dir/mobipart.jks" ] && [ ! -f "$store_signing_dir/password" ]; then
  echo "Signing key exists but password file is missing. Restore the original password file." >&2
  exit 1
fi
mkdir -p "$store_signing_dir"
chmod 700 "$store_signing_dir"
if [ ! -f "$store_signing_dir/password" ]; then
  umask 077
  openssl rand -hex 32 > "$store_signing_dir/password"
fi
export MOBIPART_STORE_PASSWORD="$(cat "$store_signing_dir/password")"
export MOBIPART_KEYSTORE="$store_signing_dir/mobipart.jks"
if [ ! -f "$MOBIPART_KEYSTORE" ]; then
  keytool -genkeypair -keystore "$MOBIPART_KEYSTORE" -storetype PKCS12 -alias mobipart -keyalg RSA -keysize 3072 -validity 10000 -storepass:env MOBIPART_STORE_PASSWORD -keypass:env MOBIPART_STORE_PASSWORD -dname 'CN=Mobipart, O=Mobipart, C=KG'
fi
npx expo prebuild --platform android --no-install
python3 - <<'PY'
from pathlib import Path
p=Path('android/app/build.gradle');s=p.read_text()
marker='    signingConfigs {'
if 'storeRelease {' not in s:
 s=s.replace(marker,marker+'''\n        storeRelease {
            storeFile file(System.getenv("MOBIPART_KEYSTORE"))
            storePassword System.getenv("MOBIPART_STORE_PASSWORD")
            keyAlias "mobipart"
            keyPassword System.getenv("MOBIPART_STORE_PASSWORD")
        }''')
# Replace signing only inside release build type.
i=s.index('        release {',s.index('    buildTypes {'))
s=s[:i]+s[i:].replace('signingConfig signingConfigs.debug','signingConfig signingConfigs.storeRelease',1)
p.write_text(s)
PY
cd android
./gradlew assembleRelease --no-daemon --max-workers=2 -PreactNativeArchitectures=arm64-v8a,armeabi-v7a
mkdir -p ../release
cp app/build/outputs/apk/release/app-release.apk ../release/Mobipart-1.1.10.apk
printf '\nAPK: release/Mobipart-1.1.10.apk\nKeep mobipart-signing safe for future updates.\n'
