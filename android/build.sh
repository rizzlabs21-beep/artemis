#!/bin/bash
# Builds the Artemis APK without Gradle: aapt2 -> javac -> d8 -> zipalign -> apksigner.
# The web UI in ../web/public is bundled as app assets and served to the WebView from
# https://appassets.androidplatform.net (a secure context, so mic, GPS and WebCrypto work offline).
#
# Required:
#   ANDROID_BT   path to Android build-tools (e.g. $ANDROID_HOME/build-tools/34.0.0)
#   ANDROID_JAR  path to platform android.jar (e.g. $ANDROID_HOME/platforms/android-34/android.jar)
#   KEYSTORE     signing keystore (.jks); KS_PASS and KEY_ALIAS (default: artemis)
# Optional:
#   VC / VN      versionCode / versionName      LITE=1  build without the SMS permission
#   OUT          output path (default: ./artemis.apk)
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_BT:?set ANDROID_BT}"; : "${ANDROID_JAR:?set ANDROID_JAR}"; : "${KEYSTORE:?set KEYSTORE}"; : "${KS_PASS:?set KS_PASS}"
KEY_ALIAS=${KEY_ALIAS:-artemis}; VC=${VC:-1}; VN=${VN:-1.0}; OUT=${OUT:-$PWD/artemis.apk}
BT=$ANDROID_BT; JAR=$ANDROID_JAR
rm -rf build assets && mkdir -p build/gen build/classes build/dex assets
cp -r ../web/public/. assets/
rm -rf assets/*.apk assets/sw.js assets/__t
sed -i '/bash.tv\/bash\/v1.js/d' assets/index.html assets/track.html   # preview SDK isn't used inside the app
MAN=AndroidManifest.xml
if [ "${LITE:-0}" = 1 ]; then grep -v 'android.permission.SEND_SMS' AndroidManifest.xml > build/AndroidManifest.xml; MAN=build/AndroidManifest.xml; fi
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$JAR" --manifest "$MAN" -A assets --java build/gen build/res.zip \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "$VC" --version-name "$VN" --auto-add-overlay
javac -nowarn -Xlint:-options -source 8 -target 8 -bootclasspath "$JAR:$BT/core-lambda-stubs.jar" -classpath "$JAR" -d build/classes $(find src build/gen -name '*.java')
"$BT/d8" --release --lib "$JAR" --min-api 26 --output build/dex $(find build/classes -name '*.class')
cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q -j ../unsigned.apk classes.dex)
"$BT/zipalign" -p -f 4 build/unsigned.apk build/aligned.apk
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:KS_PASS --out "$OUT" build/aligned.apk
"$BT/apksigner" verify --print-certs "$OUT" | head -2
ls -la "$OUT"
