#!/usr/bin/env bash
# Runs every Maestro flow in .maestro/ on the emulator that is already running, inside the `e2e` CI job.
# Each flow gets one automatic retry (an emulator can hiccup); a flow that only passes on the retry is
# reported as a warning so flakiness stays visible. Results and failure screenshots go to e2e-report/,
# which the job uploads when something fails. Exit code 1 if any flow fails twice.
set -u
cd "$(dirname "$0")/.."

REPORT=e2e-report
rm -rf "$REPORT"
mkdir -p "$REPORT"

failed=()
flaky=()

for flow in .maestro/[0-9]*.yaml; do
  name=$(basename "$flow" .yaml)
  passed=0
  for attempt in 1 2; do
    echo "::group::$name (attempt $attempt)"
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
echo "Flows run: $(ls .maestro/[0-9]*.yaml | wc -l)"
if [ "${#flaky[@]}" -gt 0 ]; then
  echo "::warning title=Flaky end-to-end flows::passed only on retry: ${flaky[*]}"
fi
if [ "${#failed[@]}" -gt 0 ]; then
  echo "::error title=End-to-end flows failed::${failed[*]}"
  exit 1
fi
echo "All end-to-end flows passed."
