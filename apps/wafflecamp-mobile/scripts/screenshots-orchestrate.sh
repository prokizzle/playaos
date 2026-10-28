#!/usr/bin/env bash
# Store-screenshot orchestration for WaffleCamp (Expo + ASC CLI + Koubou frames).
#
# Parallel research summary (Detox + Expo, 2024–2026):
# - Detox: requires expo prebuild ios/, detox.config.js, Jest + e2e/*. Prefer
#   ios.sim.release + embedded JS bundle for store-quality shots (no Metro chrome).
# - Hybrid: Detox for assertions + Maestro for fast YAML screenshot passes is common.
# - This repo today: Maestro in maestro/; capture via asc screenshots run (plan JSON).
#
# Env:
#   SKIP_CAPTURE=1   Skip asc screenshots run (reuse existing raw PNGs).
#   SKIP_FRAME=1     Skip Koubou framing.
#   SKIP_REVIEW=1    Skip review-generate HTML/manifest.
#   SKIP_VALIDATE=1  Skip asc screenshots validate.
#   FRAME_DEVICE=iphone-air   Koubou device preset (default iphone-air).
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

require() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "error: missing required command: $1" >&2
    exit 1
  }
}

require asc
require python3

export SETTINGS_JSON="${SETTINGS_JSON:-$ROOT/.asc/shots.settings.json}"
IFS=$'\t' read -r PLAN RAW_DIR FRAMED_DIR FRAME_ENABLED <<SETTINGS_EOF
$(python3 <<'PY'
import json
import os

path = os.environ["SETTINGS_JSON"]
with open(path) as f:
    s = json.load(f)
paths = s.get("paths") or {}
pipe = s.get("pipeline") or {}
plan = paths.get("plan", ".asc/screenshots.json")
raw_dir = paths.get("raw_dir", "./screenshots/raw")
framed_dir = paths.get("framed_dir", "./screenshots/framed")
frame_on = "1" if pipe.get("frame_enabled", True) else "0"
print("\t".join([plan, raw_dir, framed_dir, frame_on]))
PY
)
SETTINGS_EOF
FRAME_DEVICE="${FRAME_DEVICE:-iphone-air}"

echo "==> screenshot orchestration"
echo "    plan:       $PLAN"
echo "    raw_dir:    $RAW_DIR"
echo "    framed_dir: $FRAMED_DIR"
echo "    frame:      enabled=$FRAME_ENABLED device=$FRAME_DEVICE"

if [[ "${SKIP_CAPTURE:-0}" != "1" ]]; then
  echo "==> capture (asc screenshots run)"
  asc screenshots run --plan "$PLAN" --pretty
else
  echo "==> skip capture (SKIP_CAPTURE=1)"
fi

mkdir -p "$RAW_DIR" "$FRAMED_DIR"

if [[ "$FRAME_ENABLED" == "1" && "${SKIP_FRAME:-0}" != "1" ]]; then
  echo "==> frame raw PNGs → $FRAMED_DIR"
  shopt -s nullglob
  for input in "$RAW_DIR"/*.png; do
    asc screenshots frame \
      --input "$input" \
      --output-dir "$FRAMED_DIR" \
      --device "$FRAME_DEVICE" \
      --pretty
  done
  shopt -u nullglob
else
  echo "==> skip frame (SKIP_FRAME=1 or frame_enabled=false)"
fi

REVIEW_DIR="${SCREENSHOT_REVIEW_DIR:-./screenshots/review/member-tabs}"
if [[ "${SKIP_REVIEW:-0}" != "1" ]]; then
  echo "==> review-generate → $REVIEW_DIR"
  asc screenshots review-generate \
    --framed-dir "$FRAMED_DIR" \
    --raw-dir "$RAW_DIR" \
    --output-dir "$REVIEW_DIR" \
    --pretty
else
  echo "==> skip review (SKIP_REVIEW=1)"
fi

DEVICE_TYPE="${SCREENSHOT_DEVICE_TYPE:-IPHONE_67}"
if [[ "${SKIP_VALIDATE:-0}" != "1" ]]; then
  echo "==> validate ($DEVICE_TYPE)"
  asc screenshots validate \
    --path "$FRAMED_DIR" \
    --device-type "$DEVICE_TYPE" \
    --pretty
else
  echo "==> skip validate (SKIP_VALIDATE=1)"
fi

echo "==> done"
