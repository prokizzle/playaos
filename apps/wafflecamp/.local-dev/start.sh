#!/bin/bash
set -e

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

# Check if certificates exist
if [ ! -f ".local-dev/certs/local.wafflecamp.com.pem" ]; then
  echo -e "${YELLOW}Certificates not found. Running setup...${NC}"
  bash .local-dev/setup.sh
fi

# Check if mkcert and caddy are installed
if ! command -v caddy &> /dev/null; then
  echo -e "${YELLOW}Caddy not found. Running setup...${NC}"
  bash .local-dev/setup.sh
fi

echo -e "${GREEN}Starting local development environment...${NC}"
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "  App:      ${GREEN}https://local.wafflecamp.com${NC}"
echo -e "  API:      ${GREEN}https://api.local.wafflecamp.com${NC}"
echo -e "  Studio:   ${GREEN}https://studio.local.wafflecamp.com${NC}"
echo -e "  Email:    ${GREEN}https://mail.local.wafflecamp.com${NC}"
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# Function to cleanup on exit
cleanup() {
  echo ""
  echo -e "${YELLOW}Shutting down...${NC}"
  kill $NEXT_PID $CADDY_PID 2>/dev/null || true
  exit 0
}
trap cleanup SIGINT SIGTERM

# Override URLs for SSL local dev (takes precedence over .env.local)
export NEXT_PUBLIC_APP_URL=https://local.wafflecamp.com
export NEXT_PUBLIC_SUPABASE_URL=https://api.local.wafflecamp.com

# Start Next.js in background
echo -e "${YELLOW}Starting Next.js dev server...${NC}"
pnpm next dev &
NEXT_PID=$!

# Wait for Next.js to be ready
echo -e "${YELLOW}Waiting for Next.js to start...${NC}"
until curl -s http://localhost:3000 > /dev/null 2>&1; do
  sleep 1
done

# Start Caddy
echo -e "${YELLOW}Starting Caddy reverse proxy...${NC}"
sudo caddy run --config .local-dev/Caddyfile &
CADDY_PID=$!

echo ""
echo -e "${GREEN}✓ Ready! Open https://local.wafflecamp.com${NC}"
echo -e "${YELLOW}Press Ctrl+C to stop${NC}"
echo ""

# Wait for processes
wait $NEXT_PID $CADDY_PID
