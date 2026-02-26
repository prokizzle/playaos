#!/usr/bin/env bash
# Generate a logo for BRC Pickleball Club: circular badge, paddle and ball,
# Burning Man theme, text around the circle edge (BRC PICKLEBALL CLUB). Uses
# AWS Bedrock with the "bedrock" profile and either Nova Canvas or Titan Image.
#
# Nova vs Titan (image generation on Bedrock):
#   - Nova Canvas: newer, "studio-quality", 1024-char prompts, optional visual
#     styles (e.g. FLAT_VECTOR_ILLUSTRATION for logos). Model: amazon.nova-canvas-v1:0
#   - Titan Image: mature, 512-char prompts, inpainting/outpainting/variations.
#     Model: amazon.titan-image-generator-v2:0
#
# Usage:
#   AWS_PROFILE=bedrock ./scripts/generate-brc-logo.sh              # nova, add text with ImageMagick
#   AWS_PROFILE=bedrock ./scripts/generate-brc-logo.sh nova         # same
#   AWS_PROFILE=bedrock ./scripts/generate-brc-logo.sh titan       # titan, add text with ImageMagick
#   AWS_PROFILE=bedrock ./scripts/generate-brc-logo.sh --no-text nova   # generate only (no text overlay)
#
# With ImageMagick (built with Freetype): text "BRC PICKLEBALL CLUB" is drawn curved
# around the top of the circle. If Freetype is missing, the logo is saved without text.
# Output: public/brc-pickleball-club-logo.png (and .webp)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
OUT_DIR="${REPO_ROOT}/public"
PROFILE="${AWS_PROFILE:-bedrock}"
REGION="${AWS_REGION:-us-east-1}"

# Parse --no-text and model (nova|titan)
NO_TEXT=false
MODEL_ARG="nova"
for arg in "$@"; do
  if [[ "$arg" == "--no-text" ]]; then NO_TEXT=true; else MODEL_ARG="$arg"; fi
done

# Prompt: circle badge + Burning Man theme. Omit text so we add it with ImageMagick.
CLUB_PROMPT_NO_TEXT="Pickleball club logo: circular badge emblem, center has a pickleball paddle and ball, Burning Man and Black Rock City theme with playa desert warmth and festival vibe, flat design, no text no letters, green yellow white and warm desert or sunset accent colors, professional sport club meets Burning Man style"
if [[ "$MODEL_ARG" == "titan" ]]; then
  MODEL_ID="amazon.titan-image-generator-v2:0"
  PROMPT="$CLUB_PROMPT_NO_TEXT"
  BODY=$(jq -n \
    --arg text "$PROMPT" \
    '{taskType: "TEXT_IMAGE", textToImageParams: {text: $text}, imageGenerationConfig: {numberOfImages: 1, quality: "standard", cfgScale: 8, height: 512, width: 512, seed: 42}}')
else
  MODEL_ID="amazon.nova-canvas-v1:0"
  PROMPT="$CLUB_PROMPT_NO_TEXT"
  BODY=$(jq -n \
    --arg text "$PROMPT" \
    '{taskType: "TEXT_IMAGE", textToImageParams: {text: $text, style: "FLAT_VECTOR_ILLUSTRATION"}, imageGenerationConfig: {numberOfImages: 1, width: 512, height: 512, quality: "standard", cfgScale: 6.5, seed: 42}}')
fi

RESPONSE_FILE="$(mktemp)"
BODY_FILE="$(mktemp)"
trap 'rm -f "$RESPONSE_FILE" "$BODY_FILE"' EXIT

echo "$BODY" > "$BODY_FILE"
echo "Using profile=$PROFILE region=$REGION model=$MODEL_ID"
echo "Generating logo ..."

aws bedrock-runtime invoke-model \
  --profile "$PROFILE" \
  --region "$REGION" \
  --model-id "$MODEL_ID" \
  --content-type "application/json" \
  --accept "application/json" \
  --body "fileb://${BODY_FILE}" \
  "$RESPONSE_FILE"

# CLI writes the raw response body (model output JSON) to the file
BASE64_IMAGE=$(jq -r '.images[0]' "$RESPONSE_FILE")
if [[ -z "$BASE64_IMAGE" || "$BASE64_IMAGE" == "null" ]]; then
  echo "Error: no image in response. Response:"
  jq . "$RESPONSE_FILE" 2>/dev/null || cat "$RESPONSE_FILE"
  exit 1
fi

mkdir -p "$OUT_DIR"
PNG_PATH="${OUT_DIR}/brc-pickleball-club-logo.png"
echo "$BASE64_IMAGE" | base64 -d > "$PNG_PATH"
echo "Saved: $PNG_PATH"

# Add curved text around the top of the circle with ImageMagick (unless --no-text).
# Requires ImageMagick built with Freetype (for label: or -annotate). If it fails, logo is left without text.
if [[ "$NO_TEXT" != "true" ]] && command -v magick &>/dev/null; then
  TEXT_IMG="$(mktemp -t brc-text.XXXXXX.png)"
  RING_TEXT="BRC PICKLEBALL CLUB"
  if magick -pointsize 26 -fill white -stroke black -strokewidth 0.8 -background none \
      label:"$RING_TEXT" \
      -virtual-pixel none -distort Arc 180 \
      "$TEXT_IMG" 2>/dev/null; then
    magick "$PNG_PATH" "$TEXT_IMG" -gravity North -geometry +0+20 -composite "$PNG_PATH"
    echo "Added curved text: $RING_TEXT"
  else
    echo "Note: ImageMagick could not render curved text (need Freetype). Logo saved without text. Use --no-text to skip this step, or add text in a design tool."
  fi
  rm -f "$TEXT_IMG"
fi

WEBP_PATH="${OUT_DIR}/brc-pickleball-club-logo.webp"
if command -v magick &>/dev/null; then
  magick "$PNG_PATH" -quality 90 "$WEBP_PATH"
  echo "Saved: $WEBP_PATH"
elif command -v convert &>/dev/null; then
  convert "$PNG_PATH" -quality 90 "$WEBP_PATH"
  echo "Saved: $WEBP_PATH"
fi

echo "Done. Logo generated with $MODEL_ARG."
