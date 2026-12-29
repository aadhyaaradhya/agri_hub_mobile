#!/usr/bin/env bash
# Opens the app again and again, and says why whenever it isn't on the screen afterwards. $1 is the APK, $2 how many times.
set -u
here="$(dirname "$0")"; app=com.isabgolbroker.app; bad=0
adb shell settings put global hide_error_dialogs 1
sleep 45; adb shell input keyevent KEYCODE_HOME
adb logcat -G 16M; adb install "$1"
maestro test "$here/first.yaml" || exit 1
for i in $(seq 1 "$2"); do
  adb logcat -c
  # Every second time stopped twice in quick succession, the way the failing test did.
  adb shell am force-stop $app; [ $((i % 2)) = 0 ] && adb shell am force-stop $app
  adb shell monkey -p $app -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 7
  top=$(adb shell dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity" | tr -d '\r')
  if ! echo "$top" | grep -q $app; then
    bad=$((bad + 1)); echo "NOT OPEN on start $i: $top"
    adb logcat -d | grep -E "$app|DEBUG|libc +:|ActivityManager|ActivityTaskManager|lowmemorykiller|WindowManager: (ANR|Input)|dev.expo.updates|ReactNative" | grep -vE "ProfileInstaller|appop" | tail -90
  fi
done
echo "STARTS: $2, NOT OPEN: $bad"
maestro test "$here/again.yaml" || exit 1
[ "$bad" = 0 ]
