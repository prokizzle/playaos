#!/usr/bin/env bash
# Build and pack @playaos/mcp, install the tarball outside the repo, and drive the installed CLI
# over stdio against the local Supabase database (playa-0i3qp.11.2.51).
#
# Inside the repo, the CLI's bare @playa-os/* imports resolve through the workspace, so a smoke run
# there passes even when the published package cannot resolve them. Only an install in an empty
# directory shows what an npm user gets.
#
# Needs DATABASE_URL pointing at a local database with migrations applied. scripts/test-rls.sh runs
# this when MCP_PACK_SMOKE=1, after its suites, while its stack is still up.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/mcp-pack-smoke.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

case "$WORK" in
  "$ROOT"/*) echo "mcp pack smoke: the install directory must be outside the repo" >&2; exit 1 ;;
esac

pnpm --filter @playaos/mcp run build >/dev/null
(cd "$ROOT/packages/mcp" && pnpm pack --pack-destination "$WORK" >/dev/null)

mkdir "$WORK/install"
PEER="$(node -p "require('$ROOT/packages/mcp/package.json').peerDependencies['@modelcontextprotocol/server']")"
(
  cd "$WORK/install"
  npm init -y >/dev/null
  npm install --no-audit --no-fund --silent "$WORK"/playaos-mcp-*.tgz "@modelcontextprotocol/server@$PEER" >/dev/null
)

node "$ROOT/scripts/mcp-pack-smoke.ts" "$WORK/install/node_modules/.bin/playaos-mcp"
