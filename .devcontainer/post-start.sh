#!/bin/bash
set -euo pipefail

LOG_FILE="/tmp/astro-dev.log"
PID_FILE="/tmp/astro-dev.pid"

# Kill any running instance from a previous container start
if [ -f "$PID_FILE" ]; then
    OLD_PID=$(cat "$PID_FILE")
    kill "$OLD_PID" 2>/dev/null || true
    rm -f "$PID_FILE"
fi
rm -f "$LOG_FILE"

# Start the dev server detached from this terminal
setsid npm run dev > "$LOG_FILE" 2>&1 &
DEV_PID=$!
echo "$DEV_PID" > "$PID_FILE"

echo "Starting Astro dev server..."

# Wait up to 30 s for the server URL to appear in the log
WAITED=0
while [ "$WAITED" -lt 150 ]; do
    sleep 0.2
    if ! kill -0 "$DEV_PID" 2>/dev/null; then
        echo "Dev server exited unexpectedly:"
        cat "$LOG_FILE"
        exit 1
    fi
    if grep -q "8090" "$LOG_FILE" 2>/dev/null; then
        sleep 0.3  # allow any trailing startup lines to flush
        break
    fi
    WAITED=$((WAITED + 1))
done

if [ "$WAITED" -ge 150 ]; then
    echo "Timed out waiting for dev server (30s). Logs: tail -f $LOG_FILE"
fi

echo ""
cat "$LOG_FILE"
echo ""
echo "Dev server running in background (PID: $DEV_PID) — logs: tail -f $LOG_FILE"
echo ""
