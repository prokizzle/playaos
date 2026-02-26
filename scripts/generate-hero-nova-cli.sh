#!/usr/bin/env bash
# Generate landing hero image (pickleball court on the playa, no cacti) using
# AWS CLI with Bedrock profile and Amazon Nova Canvas. Overwrites public/hero-playa.webp.
#
# Prerequisites:
#   - AWS CLI v2 with profile "bedrock" (or set AWS_PROFILE)
#   - jq, node, and project deps (sharp) installed
#
# Usage:
#   ./scripts/generate-hero-nova-cli.sh
#   AWS_PROFILE=bedrock ./scripts/generate-hero-nova-cli.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PAYLOAD_JSON="$SCRIPT_DIR/hero-nova-payload.json"
RESPONSE_BIN="$REPO_ROOT/.tmp/nova-hero-response.bin"
HERO_PNG="$REPO_ROOT/.tmp/hero-nova.png"
OUT_WEBP="$REPO_ROOT/public/hero-playa.webp"
MODEL_ID="amazon.nova-canvas-v1:0"
PROFILE="${AWS_PROFILE:-bedrock}"
REGION="${AWS_REGION:-us-east-1}"

mkdir -p "$(dirname "$RESPONSE_BIN")"

echo "Generating hero image with Nova Canvas (profile=$PROFILE, model=$MODEL_ID) ..."
aws bedrock-runtime invoke-model \
  --profile "$PROFILE" \
  --region "$REGION" \
  --model-id "$MODEL_ID" \
  --body "fileb://$PAYLOAD_JSON" \
  --content-type "application/json" \
  --accept "application/json" \
  --cli-read-timeout 300 \
  "$RESPONSE_BIN"

# CLI writes full response; body may be the only key with the inference payload
if command -v jq >/dev/null 2>&1; then
  if jq -e '.images[0]' "$RESPONSE_BIN" >/dev/null 2>&1; then
    jq -r '.images[0]' "$RESPONSE_BIN" | base64 -d > "$HERO_PNG"
  else
    jq -r '.body' "$RESPONSE_BIN" | base64 -d | jq -r '.images[0]' | base64 -d > "$HERO_PNG"
  fi
else
  echo "jq is required. Install with: brew install jq"
  exit 1
fi

echo "Converting to WebP and writing to $OUT_WEBP ..."
HERO_PNG="$HERO_PNG" OUT_WEBP="$OUT_WEBP" node -e "
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');
const heroPng = process.env.HERO_PNG;
const outWebp = process.env.OUT_WEBP;
sharp(heroPng)
  .webp({ quality: 85 })
  .toBuffer()
  .then((buf) => {
    fs.mkdirSync(path.dirname(outWebp), { recursive: true });
    fs.writeFileSync(outWebp, buf);
    console.log('Done. Hero image saved to public/hero-playa.webp');
  })
  .catch((err) => { console.error(err); process.exit(1); });
"

rm -f "$RESPONSE_BIN" "$HERO_PNG"
echo "Temporary files removed."
