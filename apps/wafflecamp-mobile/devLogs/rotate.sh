#!/usr/bin/env bash
# Auto log rotator for devLogs/dev.log
# Splits old lines into timestamped archive files instead of discarding them.
#
# Usage:
#   ./devLogs/rotate.sh              # run in foreground (Ctrl-C to stop)
#   ./devLogs/rotate.sh --once       # rotate once and exit
#
# Env overrides:
#   MAX_LINES=500    — lines to keep in dev.log after rotation (default: 500)
#   THRESHOLD=1000   — rotate when line count exceeds this (default: 1000)
#   INTERVAL=30      — seconds between checks (default: 30)
#   MAX_ARCHIVES=10  — number of archive files to keep (default: 10)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LOG_FILE="$SCRIPT_DIR/dev.log"
MAX_LINES="${MAX_LINES:-500}"
THRESHOLD="${THRESHOLD:-1000}"
INTERVAL="${INTERVAL:-30}"
MAX_ARCHIVES="${MAX_ARCHIVES:-10}"

rotate_log() {
  [[ -f "$LOG_FILE" ]] || return 0
  local line_count
  line_count=$(wc -l < "$LOG_FILE" | tr -d ' ')
  if (( line_count > THRESHOLD )); then
    local timestamp
    timestamp=$(date '+%Y%m%d-%H%M%S')
    local archive="$SCRIPT_DIR/dev-${timestamp}.log"
    local lines_to_archive=$(( line_count - MAX_LINES ))

    # Archive the older lines
    head -n "$lines_to_archive" "$LOG_FILE" > "$archive"

    # Keep only the recent lines
    local tmp="$LOG_FILE.tmp.$$"
    echo "--- rotated at $(date '+%H:%M:%S') (archived $lines_to_archive lines to $(basename "$archive")) ---" > "$tmp"
    tail -n "$MAX_LINES" "$LOG_FILE" >> "$tmp"
    mv "$tmp" "$LOG_FILE"

    # Prune old archives, keep only the most recent MAX_ARCHIVES
    local archives
    archives=( $(ls -1t "$SCRIPT_DIR"/dev-*.log 2>/dev/null) )
    if (( ${#archives[@]} > MAX_ARCHIVES )); then
      for (( i=MAX_ARCHIVES; i<${#archives[@]}; i++ )); do
        rm -f "${archives[$i]}"
      done
    fi
  fi
}

if [[ "${1:-}" == "--once" ]]; then
  rotate_log
  exit 0
fi

trap 'exit 0' INT TERM

while true; do
  rotate_log
  sleep "$INTERVAL"
done
