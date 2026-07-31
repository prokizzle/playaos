#!/usr/bin/env bash
#
# Drive the OAuth consent round trip against a real local stack (PLA-961 follow-up).
#
# The unit tests under apps/auth mock `@/lib/supabase/server` wholesale, so they verify the
# decision route's branching against a fake SDK. Nothing checks that an authorization code is
# actually issued, that the client callback receives something usable, or that the resulting
# token identifies the user who consented. This does.
#
# On-demand, not CI: it needs Docker (local Supabase) plus a Next dev server, and e2e.yml is
# workflow_dispatch-only.
#
# Usage:
#   pnpm test:oauth            # start everything, run, tear down
#   pnpm test:oauth --keep     # leave Supabase up afterwards to inspect the database/Studio
#
# --keep applies to Supabase only. The auth app is always stopped: every run starts its own dev
# server on the site_url port, so leaving one behind would block the next run from binding it.
#
set -euo pipefail

cd "$(dirname "$0")/.."

KEEP=0
for arg in "$@"; do
  case "$arg" in
    --keep) KEEP=1 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

red()   { printf '\033[31m%s\033[0m\n' "$1"; }
green() { printf '\033[32m%s\033[0m\n' "$1"; }
info()  { printf '\033[36m%s\033[0m\n' "$1"; }

if ! docker info >/dev/null 2>&1; then
  red "Docker is not running — the local Supabase stack needs it."
  exit 1
fi

# Ports come from supabase/config.toml rather than being hardcoded: [api] port is the auth
# endpoint, and site_url is where Supabase sends the browser for consent. Reading them keeps this
# correct if the config changes.
API_PORT="$(awk '/^\[api\]/{f=1;next} /^\[/{f=0} f && /^port[[:space:]]*=/{gsub(/[^0-9]/,"",$0); print; exit}' supabase/config.toml)"
SITE_URL="$(awk -F'"' '/^site_url[[:space:]]*=/{print $2; exit}' supabase/config.toml)"
PROJECT_ID="$(awk -F'"' '/^project_id[[:space:]]*=/{print $2; exit}' supabase/config.toml)"
if [ -z "${API_PORT:-}" ] || [ -z "${SITE_URL:-}" ] || [ -z "${PROJECT_ID:-}" ]; then
  red "Could not read [api] port / site_url / project_id from supabase/config.toml"
  exit 1
fi

SUPABASE_URL="http://127.0.0.1:${API_PORT}"
AUTH_ORIGIN="$(printf '%s' "$SITE_URL" | sed -E 's#^(https?://[^/]+).*#\1#')"
AUTH_HOST="$(printf '%s' "$AUTH_ORIGIN" | sed -E 's#^https?://([^:]+).*#\1#')"
# site_url may omit the port. Matching ":[0-9]+" against the whole URL is not enough — a bare
# `http://127.0.0.1` has digits after a dot, not a colon, and a greedy substitution would leave
# AUTH_PORT set to the entire URL, so `next dev --port http://127.0.0.1` fails on a value that
# looks nothing like a port.
case "$AUTH_ORIGIN" in
  *:[0-9]*) AUTH_PORT="${AUTH_ORIGIN##*:}" ;;
  https://*) AUTH_PORT=443 ;;
  *) AUTH_PORT=80 ;;
esac

# Local-only demo keys, fixed by `supabase start` — not secrets.
SERVICE_ROLE_KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU"
PUBLISHABLE_KEY="sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH"

STARTED_STACK=0
AUTH_PID=""

cleanup() {
  status=$?
  if [ -n "$AUTH_PID" ]; then
    info "Stopping the auth app…"
    kill "$AUTH_PID" 2>/dev/null || true
  fi
  if [ "$KEEP" -eq 0 ] && [ "$STARTED_STACK" -eq 1 ]; then
    info "Stopping Supabase (pass --keep to leave it up)…"
    supabase stop --no-backup >/dev/null 2>&1 || true
  fi
  exit $status
}
trap cleanup EXIT

# Always restart rather than reusing a running stack. `site_url` is baked in at start, so a stack
# left over from an earlier session can redirect consent to a DIFFERENT origin than the one the
# auth app is served on — the session cookie then does not apply and the consent page bounces to
# /login with no visible error. Reusing a stack cost a full debugging cycle exactly this way.
info "Restarting Supabase so it picks up the current site_url…"
supabase stop --no-backup >/dev/null 2>&1 || true
rm -rf supabase/.branches
supabase start >/dev/null
STARTED_STACK=1

info "Applying migrations…"
# WARNING: destroys local database contents. Same contract as scripts/test-rls.sh.
supabase db reset --local >/dev/null

# NEXT_PUBLIC_BASE_DOMAIN must be `localhost` here. Anything else makes the app scope its auth
# cookie to `.{that domain}` and mark it Secure (see apps/auth/src/lib/supabase/env.ts), which a
# browser on 127.0.0.1 silently rejects — sign-in then "succeeds" with no session, and the
# consent page bounces to /login with no visible error.
info "Starting the auth app on ${AUTH_HOST}:${AUTH_PORT}…"
NEXT_PUBLIC_SUPABASE_URL="$SUPABASE_URL" \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$PUBLISHABLE_KEY" \
SUPABASE_SECRET_KEY="sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz" \
SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
NEXT_PUBLIC_BASE_DOMAIN="localhost" \
  pnpm --filter @playa-os/auth-app exec next dev --port "$AUTH_PORT" >/tmp/playaos-oauth-e2e-auth.log 2>&1 &
AUTH_PID=$!

info "Waiting for the auth app…"
for _ in $(seq 1 60); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "${AUTH_ORIGIN}/login" 2>/dev/null)" = "200" ]; then
    break
  fi
  sleep 2
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' "${AUTH_ORIGIN}/login" 2>/dev/null)" != "200" ]; then
  red "Auth app did not come up. Last lines of /tmp/playaos-oauth-e2e-auth.log:"
  tail -20 /tmp/playaos-oauth-e2e-auth.log
  exit 1
fi

# Compare the RUNNING stack's site_url against the config we served the app from. Comparing the
# config to itself would be vacuous — it cannot disagree. GoTrue reads site_url once at startup, so
# if the `supabase stop` above silently failed and `start` no-opped on a live stack, the browser
# gets sent to whatever origin that older stack was booted with. The session cookie then does not
# apply to it and the consent page bounces to /login with nothing explaining why.
# Pinned to THIS project's container. A bare `name=supabase_auth` filter also matches any other
# Supabase project running on the same machine, and comparing that stack's site_url to our config
# would fail for a reason that has nothing to do with this repo.
RUNNING_SITE_URL="$(docker ps -q --filter "name=^supabase_auth_${PROJECT_ID}$" \
  | xargs -r docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
  | sed -n 's/^GOTRUE_SITE_URL=//p' | head -1)"
if [ -n "$RUNNING_SITE_URL" ] && [ "$RUNNING_SITE_URL" != "$SITE_URL" ]; then
  red "The running Supabase stack was started with site_url=$RUNNING_SITE_URL,"
  red "but supabase/config.toml says $SITE_URL — the auth app is served at the latter."
  red "Consent would redirect to an origin the session cookie does not cover. Run: supabase stop"
  exit 1
fi

info "Running the consent round trip…"
SUPABASE_URL="$SUPABASE_URL" \
AUTH_URL="$AUTH_ORIGIN" \
SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" \
  node e2e/oauth-consent-flow.mjs

green "OAuth consent round trip passed."
