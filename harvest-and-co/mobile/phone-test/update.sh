#!/usr/bin/env bash
# Runs on an Android emulator. $1 is the APK people have, $2 the version that was just sent.
set -eu
here="$(dirname "$0")"; app=com.isabgolbroker.app
step() { echo "== $1"; maestro test -e VERSION="$2" "$here/$1.yaml" || { maestro hierarchy | grep -E '"(text|accessibilityText)" : "[^"]+"' | sort -u | head -80; adb logcat -d | grep -iE "expo.?updates|ReactNativeJS|AndroidRuntime" | tail -60; exit 1; }; }
adb shell settings put global hide_error_dialogs 1
sleep 45
adb shell input keyevent KEYCODE_HOME
# Enter data while there is no internet, so the update can't come in half way.
adb shell svc wifi disable; adb shell svc data disable
adb install "$1"
step first "$2"
adb shell svc wifi enable; adb shell svc data enable
sleep 20
step update "$2"
step again "$2"
step deal "$2"
step finished "$2"
echo "THE UPDATE ARRIVED AND THE DATA IS STILL THERE"
