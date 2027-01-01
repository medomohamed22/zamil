#!/usr/bin/env bash
# Build the Android release APK on this machine (no Android Studio needed).
#   ANDROID_HOME   Android SDK (default /opt/android-sdk)
#   JDK17          JDK 17 for Gradle (default /usr/lib/jvm/java-17-openjdk-amd64)
#   ZAMIL_KEYSTORE / ZAMIL_KEYSTORE_PASSWORD / ZAMIL_KEY_ALIAS   release signing (optional;
#                  without them the APK is signed with the debug key, for testing only)
#   ZAMIL_TEST=1   a build for the emulator that talks to scripts/mock-server.mjs (never for users)
set -euo pipefail
if [[ -n "${ZAMIL_TEST:-}" ]]; then
  export ZAMIL_ABIS=x86_64 ZAMIL_API_BASE=http://localhost:3999
  unset ZAMIL_KEYSTORE
fi
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
JDK17="${JDK17:-/usr/lib/jvm/java-17-openjdk-amd64}"
export JAVA_HOME="$JDK17"
export EXPO_NO_TELEMETRY=1

# The web view asks for its own, very old build tools; the app's own are already there.
sed -i '/classpath("org.jetbrains.kotlin:kotlin-gradle-plugin\|classpath("com.android.tools.build:gradle:/d' node_modules/react-native-webview/android/build.gradle

# A share whose file is gone (or may not be read) must not close the app: it is only reported.
python3 - <<'PY'
p = "node_modules/expo-share-intent/android/src/main/java/expo/modules/shareintent/ExpoShareIntentModule.kt"
s = open(p).read()
if "share failed" not in s:
    for a, arg in (("            handleShareIntent(it)\n", "it"), ("                handleShareIntent(ExpoShareIntentSingleton.intent!!);\n", "ExpoShareIntentSingleton.intent!!")):
        assert a in s, "expo-share-intent has changed: look at this patch again"
        pad = a[: len(a) - len(a.lstrip())]
        s = s.replace(a, f'{pad}try {{ handleShareIntent({arg}) }} catch (e: Exception) {{ Log.w("ZamilShare", "share failed", e); notifyError("share failed: " + e.message) }}\n', 1)
    open(p, "w").write(s)
PY

# After a change in JavaScript only, ZAMIL_FAST=1 keeps the native project: about two minutes.
if [[ -n "${ZAMIL_FAST:-}" && -d android ]]; then
  cd android && ./gradlew assembleRelease --no-daemon -q
  exit
fi

CI=1 npx expo prebuild --platform android --clean --no-install >/dev/null

props=android/gradle.properties
sed -i 's/^org.gradle.jvmargs=.*/org.gradle.jvmargs=-Xmx6g -XX:MaxMetaspaceSize=1g/' "$props"
sed -i "s/^reactNativeArchitectures=.*/reactNativeArchitectures=${ZAMIL_ABIS:-armeabi-v7a,arm64-v8a}/" "$props"
{
  echo "org.gradle.java.installations.paths=$JDK17"
  echo "org.gradle.java.installations.auto-download=false"
  echo "org.gradle.java.installations.auto-detect=false"
} >> "$props"
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

if [[ -n "${ZAMIL_KEYSTORE:-}" ]]; then
  # Sign the release with the real key (kept outside the repository).
  {
    echo "ZAMIL_UPLOAD_STORE_FILE=$ZAMIL_KEYSTORE"
    echo "ZAMIL_UPLOAD_KEY_ALIAS=${ZAMIL_KEY_ALIAS:-zamil}"
    echo "ZAMIL_UPLOAD_STORE_PASSWORD=$ZAMIL_KEYSTORE_PASSWORD"
    echo "ZAMIL_UPLOAD_KEY_PASSWORD=$ZAMIL_KEYSTORE_PASSWORD"
  } >> "$props"
  python3 - <<'PY'
import re
p = "android/app/build.gradle"
s = open(p).read()
release = """        release {
            storeFile file(ZAMIL_UPLOAD_STORE_FILE)
            storePassword ZAMIL_UPLOAD_STORE_PASSWORD
            keyAlias ZAMIL_UPLOAD_KEY_ALIAS
            keyPassword ZAMIL_UPLOAD_KEY_PASSWORD
        }
"""
s = s.replace("    signingConfigs {\n", "    signingConfigs {\n" + release, 1)
# Release builds use the release key (debug builds keep the debug key).
head, sep, tail = s.partition("buildTypes {")
tail = re.sub(r"(release \{[^}]*?)signingConfig signingConfigs\.debug", r"\1signingConfig signingConfigs.release", tail, count=1, flags=re.S)
open(p, "w").write(head + sep + tail)
PY
fi

cd android
./gradlew assembleRelease --no-daemon -q
ls -la app/build/outputs/apk/release/
