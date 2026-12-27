#!/usr/bin/env bash
# The update test (docs/v2/tech/phase-3-data-layer.md, 3.8), on the emulator that is already running:
#   bash scripts/run-update-test.sh OLD.apk NEW.apk
# Installs the old app, enters data, installs the new app over it as a real update does, and checks that
# everything is there. One retry from the start, because an emulator can hiccup; a pass on the retry is
# reported as a warning. Erases the app's data: emulator only, never a phone.
set -u
cd "$(dirname "$0")/.."

OLD=$1
NEW=$2
APP_ID=com.teodorstrut.budgetingledger
REPORT=e2e-report

if [ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" != 1 ]; then
  echo "This is not an emulator. Stopping, because the test would erase the app's data."
  exit 1
fi
source scripts/emulator.sh

flow() {
  dismiss_system_dialogs
  maestro test ".maestro/update/$1.yaml" --format junit --output "$REPORT/$1.xml" \
    --debug-output "$REPORT/debug/$1-attempt$attempt" --flatten-debug-output
}

rm -rf "$REPORT"
mkdir -p "$REPORT"
for attempt in 1 2; do
  adb uninstall "$APP_ID" > /dev/null 2>&1
  # -r without uninstalling: Android itself refuses an update that is not signed with the same key.
  if adb install "$OLD" && flow 1-old-app && adb shell am force-stop "$APP_ID" && adb install -r "$NEW" && flow 2-new-app; then
    [ "$attempt" = 1 ] || echo "::warning title=Flaky update test::passed only on retry"
    echo "Update test passed."
    exit 0
  fi
  echo "::warning title=Update test failed::attempt $attempt"
done
echo "::error title=Update test failed::the new app does not take over the old app's data"
exit 1
