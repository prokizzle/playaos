#!/bin/bash
set -euo pipefail

# PlayaOS DynamoDB Local Table Setup
# Creates all DynamoDB tables used by the API service.
# Tables mirror the production DynamoDB configuration.
#
# Usage:
#   ./scripts/seed-dynamodb.sh                          # Default (localhost:8000)
#   DYNAMODB_ENDPOINT=http://custom:8000 ./scripts/seed-dynamodb.sh

ENDPOINT="${DYNAMODB_ENDPOINT:-http://localhost:8000}"

AWS_CMD="aws --endpoint-url $ENDPOINT --region us-east-1"

info()  { echo "[DynamoDB] $*"; }

create_table_if_not_exists() {
  local table_name="$1"
  shift

  if $AWS_CMD dynamodb describe-table --table-name "$table_name" >/dev/null 2>&1; then
    info "Table '$table_name' already exists — skipping"
    return 0
  fi

  info "Creating table '$table_name'..."
  $AWS_CMD dynamodb create-table "$@" >/dev/null
  info "Created '$table_name'"
}

# -------------------------------------------------------
# org-settings
# Per-camp configuration (email provider, API keys, feature flags)
# Access pattern: Get/Put by orgId
# -------------------------------------------------------
create_table_if_not_exists "org-settings" \
  --table-name "org-settings" \
  --attribute-definitions \
    AttributeName=orgId,AttributeType=S \
  --key-schema \
    AttributeName=orgId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

# -------------------------------------------------------
# sessions
# Session and cache data with TTL auto-expiry
# Access pattern: Get/Put by sessionId
# -------------------------------------------------------
create_table_if_not_exists "sessions" \
  --table-name "sessions" \
  --attribute-definitions \
    AttributeName=sessionId,AttributeType=S \
  --key-schema \
    AttributeName=sessionId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

# Enable TTL on sessions table
$AWS_CMD dynamodb update-time-to-live \
  --table-name "sessions" \
  --time-to-live-specification Enabled=true,AttributeName=expiresAt \
  >/dev/null 2>&1 || true

# -------------------------------------------------------
# rate-limits
# Rate limiting counters with TTL auto-expiry
# Access pattern: Increment by key (e.g., "ip:1.2.3.4:POST:/api/login")
# -------------------------------------------------------
create_table_if_not_exists "rate-limits" \
  --table-name "rate-limits" \
  --attribute-definitions \
    AttributeName=key,AttributeType=S \
  --key-schema \
    AttributeName=key,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST

# Enable TTL on rate-limits table
$AWS_CMD dynamodb update-time-to-live \
  --table-name "rate-limits" \
  --time-to-live-specification Enabled=true,AttributeName=expiresAt \
  >/dev/null 2>&1 || true

# -------------------------------------------------------
# webhook-delivery
# Webhook delivery tracking and retry state
# Access pattern: Get by webhookId, query by status (GSI)
# -------------------------------------------------------
create_table_if_not_exists "webhook-delivery" \
  --table-name "webhook-delivery" \
  --attribute-definitions \
    AttributeName=webhookId,AttributeType=S \
    AttributeName=status,AttributeType=S \
    AttributeName=createdAt,AttributeType=S \
  --key-schema \
    AttributeName=webhookId,KeyType=HASH \
  --global-secondary-indexes \
    "[{
      \"IndexName\": \"status-created-index\",
      \"KeySchema\": [
        {\"AttributeName\": \"status\", \"KeyType\": \"HASH\"},
        {\"AttributeName\": \"createdAt\", \"KeyType\": \"RANGE\"}
      ],
      \"Projection\": {\"ProjectionType\": \"ALL\"}
    }]" \
  --billing-mode PAY_PER_REQUEST

# -------------------------------------------------------
# feature-flags
# Feature flag overrides per camp
# Access pattern: Get by orgId + flagName (composite key)
# -------------------------------------------------------
create_table_if_not_exists "feature-flags" \
  --table-name "feature-flags" \
  --attribute-definitions \
    AttributeName=orgId,AttributeType=S \
    AttributeName=flagName,AttributeType=S \
  --key-schema \
    AttributeName=orgId,KeyType=HASH \
    AttributeName=flagName,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

# -------------------------------------------------------
# Summary
# -------------------------------------------------------
echo ""
info "All DynamoDB tables ready at $ENDPOINT"
info "Tables: org-settings, sessions, rate-limits, webhook-delivery, feature-flags"
