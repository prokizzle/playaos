#!/usr/bin/env bash
# Live Stripe CLI integration test for /api/webhooks/stripe.
#
# Drives a real Stripe Checkout Session through the webhook in test mode and
# asserts that the local DB row for the chosen org has been promoted to "camp".
#
# Prereqs:
#   1. `stripe` CLI installed + logged in (`stripe login`).
#   2. Local Supabase running (`supabase start`).
#   3. Dev server running (`pnpm dev`) with STRIPE_WEBHOOK_SECRET matching
#      the one printed by `stripe listen` (see step 4).
#   4. In a separate terminal, run:
#        stripe listen --forward-to http://localhost:3000/api/webhooks/stripe
#      Copy the printed `whsec_…` into your local .env.local as
#      STRIPE_WEBHOOK_SECRET, then restart `pnpm dev`.
#   5. STRIPE_PRICE_CAMP_MONTHLY in .env.local must match a real Stripe test
#      price ID; the same value must be exported here so this script can craft
#      a matching subscription fixture.
#
# Usage:
#   ORG_ID=<uuid> ./scripts/test-stripe-webhook-local.sh
#
# This script triggers events, then sleeps briefly to let the webhook process
# before checking the DB.

set -euo pipefail

ORG_ID="${ORG_ID:-}"
if [[ -z "$ORG_ID" ]]; then
  echo "ORG_ID env var is required (uuid of an existing organizations row in local DB)"
  exit 1
fi

# Guard against SQL injection — ORG_ID is shell-interpolated into psql -c
# strings below, and a malicious value like `'; DROP TABLE organizations; --`
# would execute against the local Postgres container. The script is dev-only
# but accepting unvalidated input here normalizes the pattern.
if [[ ! "$ORG_ID" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "ORG_ID must be a valid UUID (got: $ORG_ID)"
  exit 1
fi

if ! command -v stripe >/dev/null 2>&1; then
  echo "Stripe CLI not installed. See https://stripe.com/docs/stripe-cli"
  exit 1
fi

PG_CONTAINER="supabase_db_playa-os"
PSQL="docker exec -i ${PG_CONTAINER} psql -U postgres -d postgres -At -c"

echo "→ Resetting org plan to free for clean baseline (single roundtrip + existence check)"
RESET=$($PSQL "UPDATE organizations SET plan = 'free', stripe_subscription_id = NULL WHERE id = '${ORG_ID}' RETURNING id;")
if [[ -z "$RESET" ]]; then
  echo "Org $ORG_ID not found in local DB. Seed an org first."
  exit 1
fi

echo "→ Triggering checkout.session.completed (with metadata.orgId override)"
stripe trigger checkout.session.completed \
  --override "checkout_session:metadata[orgId]=${ORG_ID}"

echo "→ Sleeping 5s to let the webhook process"
sleep 5

PLAN=$($PSQL "SELECT plan FROM organizations WHERE id = '${ORG_ID}';")
echo "→ org.plan = $PLAN"

if [[ "$PLAN" == "camp" || "$PLAN" == "network" ]]; then
  echo "✅ checkout.session.completed promoted the org to a paid tier"
else
  echo "❌ Plan did not advance — check stripe listen + dev server logs"
  exit 1
fi

echo "→ Triggering customer.subscription.deleted on the same customer"
# `stripe trigger` creates an independent fixture per call, so each invocation
# gets a fresh customer ID. Read the customer ID our checkout-completed
# handler persisted to the org row, then override the deletion fixture's
# customer to match — otherwise getOrgIdByCustomer() returns null and the
# deletion handler short-circuits with "no orgId" without reverting the plan.
CUSTOMER_ID=$($PSQL "SELECT stripe_customer_id FROM organizations WHERE id = '${ORG_ID}';")
if [[ -z "$CUSTOMER_ID" ]]; then
  echo "❌ stripe_customer_id was never written to org $ORG_ID — checkout webhook did not run as expected"
  exit 1
fi
stripe trigger customer.subscription.deleted \
  --override "subscription:customer=${CUSTOMER_ID}"

sleep 5

PLAN_AFTER=$($PSQL "SELECT plan FROM organizations WHERE id = '${ORG_ID}';")
echo "→ org.plan = $PLAN_AFTER"

if [[ "$PLAN_AFTER" == "free" ]]; then
  echo "✅ subscription.deleted reverted org to free"
else
  echo "❌ Plan did not revert — check stripe listen + dev server logs"
  exit 1
fi

echo
echo "All Stripe CLI integration steps passed."
