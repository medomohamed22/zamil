#!/usr/bin/env bash
# A phone on this machine for testing the app, also without hardware acceleration (slow, but real Android).
#   ZAMIL_AVD_IMAGE="system-images;android-33;google_atd;x86_64"   a phone with Google services
#   emulator.sh start          install what is missing, boot, wait until it is ready
#   emulator.sh app [apk]      install the test build (ZAMIL_TEST=1 build-apk.sh) and open it
#   emulator.sh errors         crashes and JavaScript errors since the app opened
#   emulator.sh stop
#   emulator.sh shot out.png   screenshot
#   emulator.sh ui             visible texts with their tap positions
#   emulator.sh tap "text"     tap what shows this text
#   emulator.sh say "text"     hand a text to the app (any language) through Android's share sheet
set -euo pipefail
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-/opt/android-sdk}"
IMAGE="${ZAMIL_AVD_IMAGE:-system-images;android-30;aosp_atd;x86_64}"
AVD="zamil-$(cut -d";" -f2,3 <<<"$IMAGE" | tr ";" "-")"
ADB="$ANDROID_HOME/platform-tools/adb"
DIR="${ZAMIL_AVD_LOG:-/tmp/zamil-avd}"

case "${1:-start}" in
  start)
    mkdir -p "$DIR"
    if [[ ! -d "$ANDROID_HOME/emulator" || ! -d "$ANDROID_HOME/${IMAGE//;//}" ]]; then
      (yes || true) | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" emulator "$IMAGE" >/dev/null
    fi
    if [[ ! -d "$HOME/.android/avd/$AVD.avd" ]]; then
      echo no | "$ANDROID_HOME/cmdline-tools/latest/bin/avdmanager" create avd -n "$AVD" -k "$IMAGE" -d pixel_4 >/dev/null
      # A smaller screen draws much faster without a graphics card.
      cat >> "$HOME/.android/avd/$AVD.avd/config.ini" <<INI
hw.lcd.width=540
hw.lcd.height=1140
hw.lcd.density=220
hw.ramSize=3072
hw.cpu.ncore=4
hw.keyboard=yes
disk.dataPartition.size=4G
INI
    fi
    accel=off; [[ -w /dev/kvm ]] && accel=on
    export ANDROID_I_WANT_MY_TCG=yes
    # Without acceleration Android's own "not responding" checks need more patience.
    nohup "$ANDROID_HOME/emulator/emulator" -avd "$AVD" -no-window -no-audio -no-boot-anim -no-metrics \
      -accel $accel -gpu swiftshader_indirect -camera-back emulated -camera-front none >"$DIR/emulator.log" 2>&1 &
    echo $! > "$DIR/pid"
    # Newer Android restarts itself when a slow boot takes too long; must be set before its first process starts.
    [[ $accel == on || "$IMAGE" != *android-3[4-9]* ]] || { "$ADB" wait-for-device; "$ADB" root >/dev/null 2>&1; sleep 3; "$ADB" wait-for-device; "$ADB" shell "setprop ro.hw_timeout_multiplier 40; stop; sleep 1; start"; }
    for _ in $(seq 1 240); do
      [[ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]] && break
      kill -0 "$(cat "$DIR/pid")" 2>/dev/null || { tail -20 "$DIR/emulator.log"; exit 1; }
      sleep 5
    done
    [[ "$("$ADB" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]] || { echo "not booted yet"; exit 1; }
    "$ADB" root >/dev/null; sleep 3; "$ADB" wait-for-device
    # The test image doesn't draw until asked to.
    "$ADB" shell "setprop debug.hwui.drawing_enabled 1; settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0; settings put system screen_off_timeout 2147483647; svc power stayon true; settings put global hide_error_dialogs 1"
    echo "ready: Android $("$ADB" shell getprop ro.build.version.release)"
    ;;
  app)
    # Test builds talk to scripts/mock-server.mjs and scripts/webview-host.mjs on this machine.
    "$ADB" reverse tcp:3999 tcp:3999 >/dev/null; "$ADB" reverse tcp:3998 tcp:3998 >/dev/null
    "$ADB" install -r -g "${2:-$(dirname "$0")/../android/app/build/outputs/apk/release/app-release.apk}"
    "$ADB" logcat -c
    "$ADB" shell am start -W -n app.zamil.android/.MainActivity
    ;;
  errors) "$ADB" logcat -d -v time | grep -E "ReactNativeJS|AndroidRuntime|FATAL|ANR in|F DEBUG" | tail -60 || true ;;
  stop) "$ADB" emu kill ;;
  tap)
    at="$("$0" ui | grep -F -- "${2:?text}" | head -1 | cut -d' ' -f1,2)"
    [[ -n "$at" ]] || { echo "not on screen: $2"; exit 1; }
    "$ADB" shell input tap $at
    ;;
  say) "$ADB" shell "am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '${2//\'/}' app.zamil.android" >/dev/null ;;
  shot) "$ADB" exec-out screencap -p > "${2:?file}" ;;
  ui)
    "$ADB" shell uiautomator dump /sdcard/ui.xml >/dev/null
    "$ADB" shell cat /sdcard/ui.xml | python3 -c '
import re, sys, html
for n in re.findall(r"<node [^>]*>", sys.stdin.read()):
    a = dict(re.findall(r"([\w-]+)=\"([^\"]*)\"", n))
    t = html.unescape(a.get("text") or a.get("content-desc") or "")
    if t:
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", a["bounds"]))
        print((x1 + x2) // 2, (y1 + y2) // 2, t.replace("\n", " ⏎ ")[:120])'
    ;;
esac
