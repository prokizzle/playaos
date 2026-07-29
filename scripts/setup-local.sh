#!/bin/bash
set -euo pipefail

# PlayaOS Local Development Setup
# Initializes all local services to mirror the AWS production environment.
#
# Prerequisites:
#   - Docker and Docker Compose
#   - pnpm (>= 9)
#   - AWS CLI v2 (for DynamoDB table creation and LocalStack interaction)
#
# Usage:
#   ./scripts/setup-local.sh          # Full setup
#   ./scripts/setup-local.sh --skip-docker  # Skip docker compose (services already running)
#   ./scripts/setup-local.sh --reset   # Tear down and recreate everything

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*"; exit 1; }

SKIP_DOCKER=false
RESET=false

for arg in "$@"; do
  case $arg in
    --skip-docker) SKIP_DOCKER=true ;;
    --reset) RESET=true ;;
    --help|-h)
      echo "Usage: $0 [--skip-docker] [--reset]"
      echo "  --skip-docker  Skip docker compose up (services already running)"
      echo "  --reset        Tear down volumes and recreate everything"
      exit 0
      ;;
  esac
done

cd "$PROJECT_ROOT"

# -------------------------------------------------------
# 1. Validate prerequisites
# -------------------------------------------------------
info "Checking prerequisites..."

command -v docker >/dev/null 2>&1 || error "Docker is not installed. Install from https://docker.com"
command -v pnpm >/dev/null 2>&1   || error "pnpm is not installed. Install with: npm i -g pnpm"
command -v aws >/dev/null 2>&1    || warn "AWS CLI not found — DynamoDB and LocalStack setup will be skipped. Install from https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"

ok "Prerequisites satisfied"

# -------------------------------------------------------
# 2. Copy env file if missing
# -------------------------------------------------------
if [ ! -f .env.local ]; then
  if [ -f .env.example ]; then
    cp .env.example .env.local
    info "Created .env.local from .env.example — review and update values."
  else
    warn "No .env.example found. You will need to create .env.local manually."
  fi
else
  ok ".env.local already exists"
fi

# -------------------------------------------------------
# 3. Install dependencies
# -------------------------------------------------------
info "Installing dependencies..."
pnpm install --frozen-lockfile 2>/dev/null || pnpm install
ok "Dependencies installed"

# -------------------------------------------------------
# 4. Start Docker services
# -------------------------------------------------------
if [ "$RESET" = true ]; then
  info "Tearing down existing containers and volumes..."
  docker compose down -v
  ok "Clean slate"
fi

if [ "$SKIP_DOCKER" = false ]; then
  info "Starting Docker services..."
  docker compose up -d
  ok "Docker services started"
else
  info "Skipping Docker (--skip-docker)"
fi

# -------------------------------------------------------
# 5. Wait for Postgres to be ready
# -------------------------------------------------------
info "Waiting for Postgres..."
RETRIES=30
until docker compose exec -T postgres pg_isready -U playaos -d playaos >/dev/null 2>&1; do
  RETRIES=$((RETRIES - 1))
  if [ $RETRIES -le 0 ]; then
    error "Postgres did not become ready in time"
  fi
  sleep 1
done
ok "Postgres is ready"

# -------------------------------------------------------
# 6. Run database migrations
# -------------------------------------------------------
info "Applying database schema..."
# `push` diffs packages/db/src/schema/schema.ts — the live ORM schema, regenerated from
# production by `pnpm db:pull` — against the local database.
#
# There is deliberately no `drizzle-kit migrate` fallback here. `migrate` ignores schema.ts and
# applies whatever packages/db/src/schema/meta/_journal.json names, which is not what production
# runs; the baseline it used to name was four months stale and carried eight policies with no
# tenancy check at all (PLA-981). Errors are no longer routed to /dev/null, because that fallback
# used to fire silently.
LOCAL_DB_URL="postgresql://playaos:playaos_dev@localhost:5432/playaos"
if DATABASE_URL="$LOCAL_DB_URL" pnpm drizzle-kit push; then
  ok "Database schema applied"
else
  warn "Schema push failed. Run manually: DATABASE_URL=\"$LOCAL_DB_URL\" pnpm drizzle-kit push"
fi

# -------------------------------------------------------
# 7. Create DynamoDB tables
# -------------------------------------------------------
if command -v aws >/dev/null 2>&1; then
  info "Creating DynamoDB tables..."
  bash "$SCRIPT_DIR/seed-dynamodb.sh"
  ok "DynamoDB tables created"
else
  warn "Skipping DynamoDB setup (AWS CLI not installed)"
fi

# -------------------------------------------------------
# 8. Set up LocalStack resources (S3, SES, SNS, SQS)
# -------------------------------------------------------
if command -v aws >/dev/null 2>&1; then
  info "Setting up LocalStack resources..."

  LOCALSTACK="aws --endpoint-url http://localhost:4566 --region us-east-1"

  # Wait for LocalStack
  RETRIES=20
  until $LOCALSTACK s3 ls >/dev/null 2>&1; do
    RETRIES=$((RETRIES - 1))
    if [ $RETRIES -le 0 ]; then
      warn "LocalStack did not become ready. Skipping S3/SES/SNS/SQS setup."
      break
    fi
    sleep 2
  done

  if [ $RETRIES -gt 0 ]; then
    # S3 buckets
    $LOCALSTACK s3 mb s3://playaos-uploads 2>/dev/null || true
    $LOCALSTACK s3 mb s3://playaos-assets 2>/dev/null || true
    $LOCALSTACK s3 mb s3://playaos-marketing 2>/dev/null || true
    ok "S3 buckets created"

    # SES — verify sender identity
    $LOCALSTACK ses verify-email-identity --email-address noreply@playaos.local 2>/dev/null || true
    ok "SES sender verified"

    # SNS topic for push notifications
    $LOCALSTACK sns create-topic --name playaos-push 2>/dev/null || true
    ok "SNS topic created"

    # SQS queue for webhook processing
    $LOCALSTACK sqs create-queue --queue-name playaos-webhooks 2>/dev/null || true
    $LOCALSTACK sqs create-queue --queue-name playaos-webhooks-dlq 2>/dev/null || true
    ok "SQS queues created"

    # SES configuration set + SNS topic + SQS queue (+ DLQ) for delivery-event ingestion (PLA-798)
    $LOCALSTACK ses create-configuration-set --configuration-set "Name=playaos-email" 2>/dev/null || true
    EVT_TOPIC=$($LOCALSTACK sns create-topic --name playaos-ses-events --query 'TopicArn' --output text 2>/dev/null)
    DLQ_URL=$($LOCALSTACK sqs create-queue --queue-name playaos-ses-events-dlq --query 'QueueUrl' --output text 2>/dev/null)
    DLQ_ARN=$($LOCALSTACK sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query 'Attributes.QueueArn' --output text 2>/dev/null)
    EVT_URL=$($LOCALSTACK sqs create-queue --queue-name playaos-ses-events \
      --attributes "{\"VisibilityTimeout\":\"60\",\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"5\\\"}\"}" \
      --query 'QueueUrl' --output text 2>/dev/null)
    EVT_ARN=$($LOCALSTACK sqs get-queue-attributes --queue-url "$EVT_URL" --attribute-names QueueArn --query 'Attributes.QueueArn' --output text 2>/dev/null)
    $LOCALSTACK sns subscribe --topic-arn "$EVT_TOPIC" --protocol sqs --notification-endpoint "$EVT_ARN" \
      --attributes '{"RawMessageDelivery":"true"}' 2>/dev/null || true
    ok "SES config set + SNS→SQS (raw) events pipeline created (queue: $EVT_URL)"
  fi
else
  warn "Skipping LocalStack setup (AWS CLI not installed)"
fi

# -------------------------------------------------------
# 9. Seed data (if seed script exists)
# -------------------------------------------------------
if [ -f "$SCRIPT_DIR/seed-local.sh" ]; then
  info "Running seed data script..."
  bash "$SCRIPT_DIR/seed-local.sh"
  ok "Seed data loaded"
elif [ -f "$SCRIPT_DIR/data/seed.sql" ]; then
  info "Loading seed SQL..."
  docker compose exec -T postgres psql -U playaos -d playaos < "$SCRIPT_DIR/data/seed.sql"
  ok "Seed data loaded"
else
  info "No seed script found — skipping. Create scripts/seed-local.sh or scripts/data/seed.sql to auto-seed."
fi

# -------------------------------------------------------
# Done
# -------------------------------------------------------
echo ""
echo -e "${GREEN}============================================${NC}"
echo -e "${GREEN}  PlayaOS local environment is ready!${NC}"
echo -e "${GREEN}============================================${NC}"
echo ""
echo "  Services:"
echo "    API:        http://localhost:4000"
echo "    Platform:   http://localhost:3100"
echo "    Portal:     http://localhost:3200"
echo "    Marketing:  http://localhost:4321"
echo ""
echo "  Infrastructure:"
echo "    Postgres:   postgresql://playaos:playaos_dev@localhost:5432/playaos"
echo "    DynamoDB:   http://localhost:8000"
echo "    LocalStack: http://localhost:4566"
echo ""
echo "  Useful commands:"
echo "    docker compose logs -f api      # Follow API logs"
echo "    docker compose ps               # Service status"
echo "    docker compose down             # Stop all services"
echo "    docker compose down -v          # Stop and remove data"
echo ""
