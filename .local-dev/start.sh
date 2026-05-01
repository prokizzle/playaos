#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

echo "=== Playa OS Local Dev ==="

# 1. Check dnsmasq wildcard DNS (set up once via pnpm dev:setup)
if ! dig +short app.playaos.local @127.0.0.1 2>/dev/null | grep -q "127.0.0.1"; then
  echo "WARN: wildcard DNS not active — run 'pnpm dev:setup' once to configure dnsmasq."
  echo "  Falling back to explicit hostctl entries for known slugs..."
  if command -v hostctl &>/dev/null; then
    if ! hostctl list 2>/dev/null | grep -q "playaos"; then
      sudo hostctl add domains playaos --ip 127.0.0.1 \
        playaos.local app.playaos.local 2>/dev/null || true
    fi
    sudo hostctl enable playaos 2>/dev/null || true
  else
    echo "  hostctl not found — add manually to /etc/hosts:"
    echo "  127.0.0.1 playaos.local app.playaos.local YOURSLUG.playaos.local"
  fi
fi

# 2. Start Caddy with wildcard HTTPS (local CA, auto-trusted via caddy trust)
if command -v caddy &>/dev/null; then
  echo "Starting Caddy (HTTPS + wildcard *.playaos.local)..."
  caddy stop 2>/dev/null || true
  caddy trust 2>/dev/null || true
  caddy start --config "$SCRIPT_DIR/Caddyfile" --adapter caddyfile 2>/dev/null
  echo "Caddy running"
else
  echo "WARN: caddy not installed — run 'pnpm dev:setup' or use http://localhost:3000"
fi

echo ""
echo "Platform console:  https://app.playaos.local"
echo "Any camp portal:   https://SLUG.playaos.local"
echo "Marketing site:    https://playaos.local"
echo "Plain fallback:    http://localhost:3000"
echo ""

cd "$PROJECT_DIR"
exec pnpm dev
