#!/usr/bin/env bash
# One-time local dev setup for Playa OS
# Installs: caddy, dnsmasq (wildcard *.playaos.local DNS)
# Run: pnpm dev:setup
set -euo pipefail

echo "=== Playa OS Dev Setup ==="

if ! command -v brew &>/dev/null; then
  echo "ERROR: Homebrew not found. Install from https://brew.sh"
  exit 1
fi

# Install tools
echo "Installing caddy and dnsmasq..."
brew install caddy dnsmasq 2>/dev/null || brew upgrade caddy dnsmasq 2>/dev/null || true

# Configure dnsmasq: resolve *.playaos.local → 127.0.0.1
DNSMASQ_CONF="$(brew --prefix)/etc/dnsmasq.conf"
if ! grep -q "address=/.playaos.local/127.0.0.1" "$DNSMASQ_CONF" 2>/dev/null; then
  echo "Configuring dnsmasq for *.playaos.local..."
  echo "address=/.playaos.local/127.0.0.1" >> "$DNSMASQ_CONF"
fi
brew services restart dnsmasq

# Trust Caddy's local CA (browsers will accept *.playaos.local certs)
echo "Installing Caddy local CA to macOS keychain..."
caddy trust

echo ""
echo "----------------------------------------------------------------------"
echo "ACTION REQUIRED — run these two commands with sudo (copy-paste ready):"
echo "----------------------------------------------------------------------"
echo ""
echo "  sudo mkdir -p /etc/resolver && echo 'nameserver 127.0.0.1' | sudo tee /etc/resolver/playaos.local"
echo "  sudo dscacheutil -flushcache && sudo killall -HUP mDNSResponder"
echo ""
echo "Then verify with: dig +short app.playaos.local @127.0.0.1"
echo "Expected output:  127.0.0.1"
echo ""
echo "Once verified, run: pnpm dev:local"
