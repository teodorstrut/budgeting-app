# Shared by run-e2e-ci.sh and run-update-test.sh, which set APP_ID and then load this file with `source`.

# On a slow runner a system app can hang while the emulator settles ("Pixel Launcher isn't responding").
# Android then shows a dialog over whatever is open, it stays until someone answers, and every flow fails.
# The setting stops new dialogs: Android just restarts the app that hangs. It does not remove a dialog that
# is already there, so the package it names is stopped. Never the app under test: if that hangs, the flow
# must fail.
adb shell settings put global hide_error_dialogs 1 || echo "::warning::could not turn off system error dialogs"
dismiss_system_dialogs() {
  local package
  for package in $(adb shell dumpsys window windows | tr -d '\r' |
    sed -nE 's/.*Application (Not Responding|Error): ([A-Za-z0-9_.]+).*/\2/p' | sort -u); do
    [ "$package" = "$APP_ID" ] && continue
    echo "Closing the system dialog about $package"
    adb shell am force-stop "$package"
  done
}
