#!/usr/bin/env bash
# Runs Maestro flows on the emulator that is already running, inside the `flows` CI jobs.
#   bash scripts/run-e2e-ci.sh                              every flow in .maestro/
#   bash scripts/run-e2e-ci.sh 05-history 09-month-start-day   only these (one group of the CI matrix)
# Each flow gets one automatic retry (an emulator can hiccup); a flow that only passes on the retry is
# reported as a warning so flakiness stays visible. Results and failure screenshots go to e2e-report/,
# which the job uploads when something fails. Exit code 1 if any flow fails twice.
set -u
cd "$(dirname "$0")/.."

APP_ID=com.teodorstrut.budgetingledger
REPORT=e2e-report

flows=()
if [ "$#" -gt 0 ]; then
  for name in "$@"; do
    if [ ! -f ".maestro/$name.yaml" ]; then
      echo "::error title=Unknown end-to-end flow::.maestro/$name.yaml does not exist"
      exit 1
    fi
    flows+=(".maestro/$name.yaml")
  done
else
  flows=(.maestro/[0-9]*.yaml)
fi

rm -rf "$REPORT"
mkdir -p "$REPORT"

# Every flow starts with `launchApp: clearState: true`. Clearing the data of an app that is still open
# makes Android remove its task and, one second later, kill whatever process the app has by then
# ("Destroy timeout of remove-task" in logcat). Maestro starts the app again after about 0.9 s, so that
# kill sometimes hit the new process and the flow hung on the splash screen. Clearing here and letting
# the timer run out means Maestro finds no open app, so no timer is running when it launches.
# There is nothing on screen to wait for, hence the fixed pause.
settle_app() {
  adb shell pm clear "$APP_ID" > /dev/null || echo "::warning::could not clear $APP_ID before the flow"
  sleep 3
}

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

failed=()
flaky=()

for flow in "${flows[@]}"; do
  name=$(basename "$flow" .yaml)
  passed=0
  for attempt in 1 2; do
    echo "::group::$name (attempt $attempt)"
    settle_app
    dismiss_system_dialogs
    if maestro test "$flow" \
      --format junit --output "$REPORT/$name.xml" \
      --debug-output "$REPORT/debug/$name-attempt$attempt" --flatten-debug-output; then
      passed=1
    fi
    echo "::endgroup::"
    if [ "$passed" = 1 ]; then
      [ "$attempt" = 2 ] && flaky+=("$name")
      break
    fi
    echo "::warning title=End-to-end flow failed::$name failed on attempt $attempt"
  done
  [ "$passed" = 1 ] || failed+=("$name")
done

echo
echo "Flows run: ${#flows[@]}"
if [ "${#flaky[@]}" -gt 0 ]; then
  echo "::warning title=Flaky end-to-end flows::passed only on retry: ${flaky[*]}"
fi
if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error title=End-to-end flows failed::${failed[*]}"
  exit 1
fi
echo "All end-to-end flows passed."
