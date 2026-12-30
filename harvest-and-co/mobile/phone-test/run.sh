#!/usr/bin/env bash
# Runs on an Android emulator. $1 is the APK, $2 an older one to update from.
set -eu
here="$(dirname "$0")"; app=com.isabgolbroker.app
step() { echo "== $1"; maestro test "$here/$1.yaml" || { maestro hierarchy | grep -E '"(text|accessibilityText)" : "[^"]+"' | sort -u | head -80; adb logcat -d -s ReactNativeJS:* AndroidRuntime:E DEBUG:F libc:F | tail -60; exit 1; }; }
# The slow emulator shows "isn't responding" pop-ups for its own launcher, which would cover the app.
adb shell settings put global hide_error_dialogs 1
sleep 45
adb shell input keyevent KEYCODE_HOME
echo "== an older version first"; adb install "$2"
step old
echo "== updated to the new version, with the data in place"; adb install -r "$1"
step again
echo "== a fresh install of the new version"; adb uninstall $app; adb install "$1"
step first
step tabs
step deal
step finished
echo "== files kept"; adb root >/dev/null 2>&1 || true; sleep 3; adb shell ls -l /data/data/$app/files || true
echo "== installed over the top"; adb install -r "$1"
step finished
step both
step edit
step certificate
adb shell input keyevent KEYCODE_HOME
echo "== largest letters"; adb shell settings put system font_scale 1.3
step again
adb shell settings put system font_scale 1.0
step backup
echo "ALL PHONE CHECKS PASSED"
