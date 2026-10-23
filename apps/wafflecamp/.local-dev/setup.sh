#!/bin/bash
set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}Setting up local development environment...${NC}"

# Detect OS
OS=$(uname -s)

# Install mkcert if not present
if ! command -v mkcert &> /dev/null; then
  echo -e "${YELLOW}Installing mkcert...${NC}"
  if [ "$OS" = "Linux" ]; then
    # Try apt first (Ubuntu/Debian)
    if command -v apt &> /dev/null; then
      sudo apt update && sudo apt install -y libnss3-tools
      # Install mkcert
      curl -JLO "https://dl.filippo.io/mkcert/latest?for=linux/amd64"
      chmod +x mkcert-v*-linux-amd64
      sudo mv mkcert-v*-linux-amd64 /usr/local/bin/mkcert
    # Try brew if available
    elif command -v brew &> /dev/null; then
      brew install mkcert nss
    else
      echo -e "${RED}Please install mkcert manually: https://github.com/FiloSottile/mkcert${NC}"
      exit 1
    fi
  elif [ "$OS" = "Darwin" ]; then
    brew install mkcert nss
  else
    echo -e "${RED}Unsupported OS. Please install mkcert manually.${NC}"
    exit 1
  fi
fi

# Install Caddy if not present
if ! command -v caddy &> /dev/null; then
  echo -e "${YELLOW}Installing Caddy...${NC}"
  if [ "$OS" = "Linux" ]; then
    if command -v apt &> /dev/null; then
      sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
      sudo apt update && sudo apt install -y caddy
    elif command -v brew &> /dev/null; then
      brew install caddy
    else
      echo -e "${RED}Please install Caddy manually: https://caddyserver.com/docs/install${NC}"
      exit 1
    fi
  elif [ "$OS" = "Darwin" ]; then
    brew install caddy
  fi
fi

# Install mkcert root CA
echo -e "${YELLOW}Installing mkcert root CA (may require sudo)...${NC}"
mkcert -install

# Generate certificates for local.wafflecamp.com and subdomains
CERT_DIR=".local-dev/certs"
mkdir -p "$CERT_DIR"

# Check if certificates exist and include subdomains (regenerate if needed)
REGENERATE_CERTS=false
if [ ! -f "$CERT_DIR/local.wafflecamp.com.pem" ]; then
  REGENERATE_CERTS=true
elif ! openssl x509 -in "$CERT_DIR/local.wafflecamp.com.pem" -noout -text 2>/dev/null | grep -q "api.local.wafflecamp.com"; then
  echo -e "${YELLOW}Existing certificates don't include subdomains. Regenerating...${NC}"
  REGENERATE_CERTS=true
fi

if [ "$REGENERATE_CERTS" = true ]; then
  echo -e "${YELLOW}Generating SSL certificates for local.wafflecamp.com and subdomains...${NC}"
  mkcert -cert-file "$CERT_DIR/local.wafflecamp.com.pem" \
         -key-file "$CERT_DIR/local.wafflecamp.com-key.pem" \
         local.wafflecamp.com \
         "*.local.wafflecamp.com" \
         api.local.wafflecamp.com \
         auth.local.wafflecamp.com \
         studio.local.wafflecamp.com \
         mail.local.wafflecamp.com \
         localhost 127.0.0.1 ::1
fi

# Define all domains that need /etc/hosts entries
DOMAINS=(
  "local.wafflecamp.com"
  "api.local.wafflecamp.com"
  "auth.local.wafflecamp.com"
  "studio.local.wafflecamp.com"
  "mail.local.wafflecamp.com"
)

# Check and add /etc/hosts entries
HOSTS_UPDATED=false
for DOMAIN in "${DOMAINS[@]}"; do
  if ! grep -q "$DOMAIN" /etc/hosts; then
    echo -e "${YELLOW}Adding $DOMAIN to /etc/hosts (requires sudo)...${NC}"
    echo "127.0.0.1   $DOMAIN" | sudo tee -a /etc/hosts
    HOSTS_UPDATED=true
  fi
done

if [ "$HOSTS_UPDATED" = false ]; then
  echo -e "${GREEN}All domains already in /etc/hosts${NC}"
fi

echo -e "${GREEN}✓ Setup complete!${NC}"
echo ""
echo -e "To start the dev environment, run:"
echo -e "  ${YELLOW}pnpm dev:local${NC}"
echo ""
echo -e "Available URLs:"
echo -e "  ${GREEN}https://local.wafflecamp.com${NC}        - Next.js app"
echo -e "  ${GREEN}https://api.local.wafflecamp.com${NC}    - Supabase API"
echo -e "  ${GREEN}https://studio.local.wafflecamp.com${NC} - Supabase Studio"
echo -e "  ${GREEN}https://mail.local.wafflecamp.com${NC}   - Email testing (Inbucket)"
