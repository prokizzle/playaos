#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== Playa OS Local Dev ==="

# 1. Ensure hostctl profile is active
if command -v hostctl &>/dev/null; then
  if ! hostctl list | grep -q "playaos"; then
    echo "Adding hostctl profile 'playaos'..."
    sudo hostctl add playaos -q <<EOF
127.0.0.1 playaos.local
127.0.0.1 app.playaos.local
127.0.0.1 demo-camp.playaos.local
EOF
  fi
  sudo hostctl enable playaos 2>/dev/null || true
  echo "hostctl profile 'playaos' is active"
else
  echo "WARN: hostctl not installed — add hosts entries manually:"
  echo "  127.0.0.1 playaos.local app.playaos.local demo-camp.playaos.local"
fi

# 2. Start Caddy in the background
if command -v caddy &>/dev/null; then
  echo "Starting Caddy reverse proxy..."
  caddy stop 2>/dev/null || true
  caddy start --config "$SCRIPT_DIR/Caddyfile"
  echo "Caddy running — HTTPS ready"
else
  echo "WARN: caddy not installed — install with: sudo pacman -S caddy"
  echo "  Without Caddy you can still use http://localhost:3000"
fi

# 3. Start Next.js
echo ""
echo "Platform console:  https://app.playaos.local"
echo "Portal (demo):     https://demo-camp.playaos.local"
echo "Marketing:         https://playaos.local"
echo ""

cd "$PROJECT_DIR"
exec pnpm dev
