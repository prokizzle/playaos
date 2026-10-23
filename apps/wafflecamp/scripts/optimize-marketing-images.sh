#!/usr/bin/env bash
# Optimize homepage/landing/marketing images with ImageMagick.
# Requires: ImageMagick (brew install imagemagick)
# Usage: ./scripts/optimize-marketing-images.sh

set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MARKETING="${DIR}/public/images/marketing"

if ! command -v mogrify >/dev/null 2>&1; then
  echo "ImageMagick is required. Install with: brew install imagemagick"
  exit 1
fi

echo "Optimizing JPGs (strip, quality 82, max 1920px)…"
mogrify -strip -quality 82 -resize '1920x1920>' "$MARKETING"/*.jpg 2>/dev/null || true

echo "Optimizing PNGs (strip, compress, max 1920px)…"
mogrify -strip -quality 90 -resize '1920x1920>' "$MARKETING"/*.png 2>/dev/null || true

echo "Done. Total size: $(du -sh "$MARKETING" | cut -f1)"
