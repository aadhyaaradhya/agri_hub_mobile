#!/usr/bin/env bash
# Runs on an Android emulator. $1 is the APK.
set -eu
here="$(dirname "$0")"; app=com.isabgolbroker.app
step() { echo "== $1"; maestro test "$here/$1.yaml" || { maestro hierarchy | grep -E '"(text|accessibilityText)" : "[^"]+"' | sort -u | head -80; adb logcat -d -s ReactNativeJS:* AndroidRuntime:E | tail -40; exit 1; }; }
adb install "$1"
step first
step again
echo "== files kept"; adb root >/dev/null 2>&1 || true; sleep 3; adb shell ls -l /data/data/$app/files || true
echo "== update over the top"; adb install -r "$1"
step again
step backup
echo "ALL PHONE CHECKS PASSED"
