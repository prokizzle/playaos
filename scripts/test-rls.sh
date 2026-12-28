#!/usr/bin/env bash
#
# Run the runtime RLS suites against a real local Postgres (PLA-982).
#
# These are the only tests that EVALUATE RLS policies rather than inspecting their definitions.
# The static audit (packages/db/src/__tests__/rls-policy-audit.test.ts) runs in the normal
# unit-test job against supabase/rls-snapshot.json — the real policy set, generated from the
# database (ADR-082) — so it knows what exists, but it still cannot tell a working policy from
# one keyed on a JWT claim that browser sessions never send. Three such deny-all policies
# shipped (PLA-977/978, ADR-061), which is why these exist.
#
# This suite also fails when that snapshot has drifted from the migrations
# (rls-snapshot-current.integration.test.ts); regenerate with `pnpm rls:snapshot`.
#
# They are NOT in CI: they need a Docker daemon, the self-hosted runner fleet has none, and the
# GitHub-hosted alternative measured ~4,810 Actions minutes/month against a 3,000-minute
# allowance. The .husky/pre-push hook runs this automatically when a push touches
# supabase/migrations/, packages/db/, supabase/config.toml or the email retry executor.
#
# The suites run through `pnpm --filter <pkg> exec vitest`, so each loads its package's own vitest
# config. Every such config uses resolveWorkspaceSrc (vitest/resolve-workspace-src.ts), which routes
# @playa-os/* imports to src, so no build:packages is needed and a stale dist is never tested
# (playa-0i3qp.11.51; guarded by src/__tests__/rls-suites-resolve-src.test.ts).
#
# Usage:
#   pnpm test:rls              # start/reset the stack, run both suites
#   pnpm test:rls --keep       # leave the stack running afterwards (faster reruns)
#   pnpm test:rls --no-reset   # skip `db reset` (stack already has current migrations)
#
set -euo pipefail

cd "$(dirname "$0")/.."

KEEP=0
RESET=1
for arg in "$@"; do
  case "$arg" in
    --keep) KEEP=1 ;;
    --no-reset) RESET=0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

red()  { printf '\033[31m%s\033[0m\n' "$1"; }
green(){ printf '\033[32m%s\033[0m\n' "$1"; }
info() { printf '\033[36m%s\033[0m\n' "$1"; }

# The db port is project-specific (supabase/config.toml [db] port), NOT the CLI default 54322.
# Read it rather than hardcoding, so changing config.toml cannot silently point these tests at
# the wrong database — or at a real one.
DB_PORT="$(awk '/^\[db\]/{f=1;next} /^\[/{f=0} f && /^port[[:space:]]*=/{gsub(/[^0-9]/,"",$0); print; exit}' supabase/config.toml)"
if [ -z "${DB_PORT:-}" ]; then
  red "Could not read [db] port from supabase/config.toml"
  exit 1
fi

# rls_client's password is the local-dev literal created by
# supabase/migrations/20260513220700_create_rls_client_role.sql. It exists only in the local
# container and is not a secret.
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres"
export DATABASE_URL_RLS="postgresql://rls_client:CHANGE_ME_LOCAL_DEV@127.0.0.1:${DB_PORT}/postgres"
# Turns a missing database into a hard error inside the suites instead of a green skip. Without
# it, `describe.skipIf` would report success having run nothing — the failure mode that let the
# predecessor of these tests never run at all.
export REQUIRE_RLS_TESTS=1
export REQUIRE_SHIFT_SIGNUP_LOCK_TESTS=1
export REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1
export REQUIRE_APPLICATION_EVENT_TESTS=1
export REQUIRE_PARTICIPATION_WRITER_TESTS=1
export REQUIRE_EVENT_FINANCIAL_BACKFILL_TESTS=1
export REQUIRE_EVENT_DUES_PAYMENT_QUERY_TESTS=1
export REQUIRE_YEAR_FINANCE_SUMMARY_TESTS=1
export REQUIRE_ANNUAL_ROWS_TESTS=1
export REQUIRE_EVENT_QUERY_TESTS=1
export REQUIRE_EVENT_SHARED_ROWS_QUERY_TESTS=1
export REQUIRE_EVENT_PARTICIPATION_SUMMARY_TESTS=1
export REQUIRE_EVENT_DAILY_HEADCOUNT_TESTS=1
export REQUIRE_KITCHEN_ALLERGY_ALERT_TESTS=1
export REQUIRE_EVENT_LOGISTICS_REPORT_TESTS=1
export REQUIRE_EVENT_LIABILITY_ALERT_TESTS=1
export REQUIRE_EVENT_TASK_REPORT_TESTS=1
export REQUIRE_EVENT_ANNUAL_REPORT_TESTS=1
export REQUIRE_EVENT_DASHBOARD_TESTS=1
export REQUIRE_EVENT_DAILY_PRESENCE_TESTS=1
export REQUIRE_CANONICAL_EVENT_BACKFILL_LOCK_TESTS=1
export REQUIRE_ADDON_RESCOPE_TESTS=1

if ! docker info >/dev/null 2>&1; then
  red "Docker is not running — the local Supabase stack needs it."
  echo "Start Docker, then re-run. To push without this check: SKIP_RLS_TESTS=1 git push"
  exit 1
fi

STARTED_STACK=0
# Installed before the stack starts, so a failed start or reset still stops a stack this script
# started. A stack that was already running is left alone, and --keep leaves it up.
cleanup() {
  status=$?
  if [ "$KEEP" -eq 0 ] && [ "$STARTED_STACK" -eq 1 ]; then
    info "Stopping Supabase (pass --keep to leave it up)…"
    supabase stop --no-backup >/dev/null 2>&1 || true
  fi
  exit $status
}
trap cleanup EXIT

if supabase status >/dev/null 2>&1; then
  info "Supabase stack already running on port ${DB_PORT}."
else
  info "Starting Supabase (first run pulls images and can take a few minutes)…"
  # Stale .branches makes `start` fail with "project ref not found".
  rm -rf supabase/.branches
  # The suites reach the database only through DATABASE_URL, so four containers stay out:
  #  - studio, analytics (logflare) and vector miss their health deadline on a loaded machine,
  #    which fails `start` after every migration has applied and before any suite runs;
  #  - realtime races the reset below: the running container re-creates its "realtime-dev"
  #    tenant on the recreated database before the CLI's own Realtime seed inserts it, and the
  #    seed then fails on tenants_external_id_index (DbSetupError, exit 1).
  # A stack that is already running is used as it is. If it includes realtime, the reset can
  # hit that race.
  # Set before `start`: a start that fails part-way can leave containers up, and cleanup stops them.
  STARTED_STACK=1
  supabase start -x studio,logflare,vector,realtime >/dev/null
fi

if [ "$RESET" -eq 1 ]; then
  info "Applying migrations (supabase db reset --local)…"
  # WARNING: this DESTROYS local database contents. It is the documented way to get the real
  # policies applied, and a local Supabase database is reproducible from migrations by design.
  # Quiet on success, but a failed reset prints its output: the error used to go to /dev/null.
  RESET_LOG="$(mktemp)"
  if ! supabase db reset --local >"$RESET_LOG" 2>&1; then
    red "supabase db reset --local failed:"
    cat "$RESET_LOG"
    rm -f "$RESET_LOG"
    exit 1
  fi
  rm -f "$RESET_LOG"
fi

info "Running runtime RLS suites…"
# These files share auth/profile tables and their database-level triggers; concurrent Vitest
# files can deadlock each other's fixture inserts. Individual concurrency tests still run
# concurrent transactions internally.
pnpm --filter @playa-os/db exec vitest run \
  src/__tests__/rls.integration.test.ts \
  src/__tests__/events.integration.test.ts \
  src/__tests__/event-query.integration.test.ts \
  src/__tests__/event-shared-rows.integration.test.ts \
  src/__tests__/profiles-event-attending.integration.test.ts \
  src/__tests__/member-list-event-wizard.integration.test.ts \
  src/__tests__/event-dues-payment-queries.integration.test.ts \
  src/__tests__/year-finance-summary.integration.test.ts \
  src/__tests__/annual-rows.integration.test.ts \
  src/__tests__/draft-event-rows.integration.test.ts \
  src/__tests__/annual-payment-status.integration.test.ts \
  src/__tests__/member-dues-status-annual-shelters.integration.test.ts \
  src/__tests__/event-participation-summary.integration.test.ts \
  src/__tests__/event-daily-headcount.integration.test.ts \
src/__tests__/kitchen-allergy-alerts-year.integration.test.ts \
  src/__tests__/kitchen-allergy-alerts-none.integration.test.ts \
  src/__tests__/event-logistics-reports.integration.test.ts \
  src/__tests__/event-liability-alerts.integration.test.ts \
  src/__tests__/event-task-reports.integration.test.ts \
  src/__tests__/event-annual-reports.integration.test.ts \
  src/__tests__/event-finances-backfill.integration.test.ts \
  src/__tests__/event-requirements.integration.test.ts \
  src/__tests__/summer-camp-event-helpers.integration.test.ts \
  src/__tests__/participation-signatures.integration.test.ts \
  src/apply-ses-event-retries.integration.test.ts \
  src/rate-limits.integration.test.ts \
  src/api-key-active-limit.integration.test.ts \
  src/__tests__/drop-plan-stripe-schema.integration.test.ts \
  src/__tests__/application-submission-receipts.integration.test.ts \
  src/__tests__/apple-session-revocation.integration.test.ts \
  src/__tests__/rls-realtime-session.integration.test.ts \
  src/__tests__/bm-reference-rls.integration.test.ts \
  src/__tests__/bm-retirement.integration.test.ts \
  src/__tests__/infra-tables-rls.integration.test.ts \
  src/__tests__/security-definer-grants.integration.test.ts \
  src/__tests__/public-view-grants.integration.test.ts \
  src/__tests__/browser-table-privileges.integration.test.ts \
  src/__tests__/packing-catalog-vote-score.integration.test.ts \
  src/__tests__/browser-function-privileges.integration.test.ts \
  src/__tests__/member-dues-status-logged-in.integration.test.ts \
  src/__tests__/dues-status-paid-flags-net.integration.test.ts \
  src/__tests__/pgaudit.integration.test.ts \
  src/__tests__/account-deletion.integration.test.ts \
  src/__tests__/account-deletion-cleanup.integration.test.ts \
  src/__tests__/documents-storage.integration.test.ts \
  src/__tests__/queue-dlq.integration.test.ts \
  src/__tests__/broadcast-dispatch.integration.test.ts \
  src/__tests__/listings-grants.integration.test.ts \
  src/__tests__/packing-template-rls.integration.test.ts \
  src/__tests__/packing-per-year.integration.test.ts \
  src/__tests__/packing-shelter-scope.integration.test.ts \
  src/__tests__/rls-select-only-writes.integration.test.ts \
  src/__tests__/rls-privilege-escalation.integration.test.ts \
  src/__tests__/camp-services-rls.integration.test.ts \
  src/__tests__/pla1185-org-aware-cron-audits.integration.test.ts \
  src/__tests__/pla1185-scheduled-job-path.integration.test.ts \
  src/__tests__/pla1295-org-scope-rollover-year.integration.test.ts \
  src/__tests__/rollover-year-important-dates-event.integration.test.ts \
  src/__tests__/legacy-annual-write-guard.integration.test.ts \
  src/__tests__/migration-runs.integration.test.ts \
  src/__tests__/member-tags-count.integration.test.ts \
  src/__tests__/member-name-search.integration.test.ts \
  src/__tests__/dues-summary-discount-codes-rls.integration.test.ts \
  src/__tests__/admin-only-settings-rls.integration.test.ts \
  src/__tests__/refund-events-rls.integration.test.ts \
  src/__tests__/shelter-payer-requests-rls.integration.test.ts \
  src/__tests__/member-inbox.integration.test.ts \
  src/__tests__/event-participation-fields-updated-at.integration.test.ts \
  src/__tests__/rls-snapshot-current.integration.test.ts \
  src/__tests__/canonical-event-backfill-locks.integration.test.ts \
  src/__tests__/canonical-event-backfill-lifecycle-reruns.integration.test.ts \
  --pool=forks --maxWorkers=1

# PLA-1185: the email retry executor's claim, ranking and window SQL, run through dbAdmin.
# playa-0i3qp.11.2.8: the meals report's -5/+7 day presence window.
# playa-0i3qp.4: registration capacity, cancel/decide and checklist races against real row locks.
# playa-0i3qp.5: shift signup lock order (participation, then shift) and the leave seat release,
# with real concurrent transactions, plus a self-profile save racing its referrer's seat release.
# playa-0i3qp.6: the event readiness dashboard's counts and drilldowns against seeded rows.
# playa-0i3qp.11.3.16: an event fee assignment is the row event_user_payment_status counts.
# playa-0i3qp.11.2.33: an event-scope participation write and an archive serialize on the event row;
# writers take the org KEY SHARE first and lock several events in id order.
# playa-0i3qp.11.2.33 PR2: member shelter join/leave and an archive serialize on the event row.
# playa-0i3qp.11.2.46: a manual dues create (a new charge) locks its collection, then the event, and
# is refused on an archived event; a create racing an archive waits and is refused.
# playa-0i3qp.11.2.47: a dues update that bills (a new amount, or back to pending) is refused on an
# archived event reached through the collection or a dues line; reconciliation edits pass.
# playa-0i3qp.11.2.34: an application transition reaches the org before the event's archived check,
# so participation confirmation (org, then event) never deadlocks an approval or a waitlisting.
# playa-0i3qp.11.2.36: the shared participation writer against real rows, including refused
# noncanonical and inverted dates in both scopes. It was gated but never registered here.
# playa-0i3qp.11.2.33 PR3a: admin application writers lock profiles before the application, so a
# profile-then-application writer and a workflow phase never deadlock a transition. An invite retry
# of an already-delivered invitation is recorded on an archived event without sending again.
# Promote-to-active and the interview booking also lock profiles before the application.
# playa-0i3qp.11.39: an annual bike reservation for a year that became an event is refused.
# playa-0i3qp.11.2.40: SAP writes check the event inside their transaction; an assignment create
# locks the member's profile before the event, so it never deadlocks the member's registration.
# Kitchen and shopping writes do the same, and an archive in flight makes them wait, then refuses.
# playa-0i3qp.11.3.6 (#2366 review): a member's own checklist writes lock the profile before the
# event, so a first progress insert never deadlocks the member's registration.
# playa-0i3qp.11.2.39 PR3b-A: an interview booking racing an archive waits and is refused, a refused
# reschedule keeps the old booking, and a cancel stays allowed on an archived event.
# playa-0i3qp.11.2.41: interviewer auto-assignment works as the privileged role, with no JWT claims.
# playa-0i3qp.11.2.49: bike reserve and checkout check the event in-tx; returns and manual payments stay open.
# playa-0i3qp.11.3.10: two same-year events keep bike reservations, assigns and the admin list apart.
# playa-0i3qp.11.2.25: a member's dues tier choice locks the profile before the event, and an
# archive in flight makes it wait, then refuses.
# playa-0i3qp.11.2.25: a member's shelter create never overwrites an event RV add-on an admin
# assign_fee committed after its check; assign_fee locks the member's profile first.
# playa-0i3qp.11.2.25: assign_fee locks the acting admin with the member, so deleting the admin waits.
# playa-0i3qp.11.55: a member signature locks the org, profile and application before the event, so
# it never deadlocks an approval of the same application.
# playa-0i3qp.11.28: profiles.status follows any paid active-year ledger; concurrent refunds on two
# same-year events demote exactly once.
# playa-0i3qp.11.64: unpack-all never deadlocks a camp-item delete, and a placement written
# during the reset waits on the per-year packing lock.
# playa-0i3qp.11.60: an organizer decision or a registration status change leaves a newer annual
# answer carried onto the main event, because the carry compares fields_updated_at.
# playa-0i3qp.11.4.10: an admin push to one of two same-year events reaches only its own participants.
# playa-0i3qp.11.9: a Givebutter replay that rescopes its payment revokes only that payment's
# purchased add-on credits in the old scope; attestations, refunds and other payments stay.
# playa-0i3qp.11.4.12: reassigning an expired event scholarship re-creates its Givebutter code after
# the status transaction commits, never inside it (the link write would wait on its own row lock).
# playa-0i3qp.11.68: a Crowded success completes the checkout's pending intent payment in place, and
# payments_crowded_intent_id_key keeps one payment per intent under concurrent replays.
# playa-0i3qp.11.69: payment attribution markers close when a later delivery attributes the payment,
# reopen when it does not, and a dismissed marker stays closed only for the reason it was dismissed for.
# The unattributed queue lists, re-runs and dismisses those markers within one org.
# playa-0i3qp.11.100: a member's annual payment history lists the year's annual dues payments and the
# payments with no dues line, never an event's or another year's.
pnpm --filter @playa-os/portal-data exec vitest run \
  src/participation/write.integration.test.ts \
  src/email/retry-executor.integration.test.ts \
  src/members/event-registration.integration.test.ts \
  src/participation/status-change-carry.integration.test.ts \
  src/shifts/signup-locks.integration.test.ts \
  src/members/self-profile-seat-locks.integration.test.ts \
  src/members/archived-promote.integration.test.ts \
  src/members/accounts-promote-event.integration.test.ts \
  src/org/event-dashboard.integration.test.ts \
  src/queries/event-daily-presence.integration.test.ts \
  src/payments/assign-fee-event.integration.test.ts \
  src/payments/assign-fee-shelter-race.integration.test.ts \
  src/payments/assign-fee-delete-race.integration.test.ts \
  src/payments/lifecycle-any-ledger.integration.test.ts \
  src/payments/void-payment.integration.test.ts \
  src/payments/refund-scholarship-scope.integration.test.ts \
  src/payments/refund-rental-locks.integration.test.ts \
  src/scholarships/refund-lock-order.integration.test.ts \
  src/givebutter/processors/addon-rescope.integration.test.ts \
  src/payments/attribution-markers.integration.test.ts \
  src/payments/unattributed-queue.integration.test.ts \
  src/settings/givebutter-widget-event-backfill.integration.test.ts \
  src/email/contact-segment-ids.integration.test.ts \
  src/dues/create-archived.integration.test.ts \
  src/dues/update-archived.integration.test.ts \
  src/members/directory-options-event.integration.test.ts \
  src/dues/select-member-tier.integration.test.ts \
  src/commitments/save-member-commitments.integration.test.ts \
  src/participation/archived-event-write.integration.test.ts \
  src/participation/org-and-event-lock-order.integration.test.ts \
  src/shelters/archived-shelter-write.integration.test.ts \
  src/shelters/wizard-done-participation.integration.test.ts \
  src/shelters/wizard-done-lock-upgrade.integration.test.ts \
  src/onboarding/member-checklist-lock-order.integration.test.ts \
  src/members/annual-bike-year.integration.test.ts \
  src/members/admin-import-legacy-audit.integration.test.ts \
  src/kitchen/archived-kitchen-shopping-write.integration.test.ts \
  src/bikes/archived-bike-write.integration.test.ts \
  src/bikes/same-year-bike-events.integration.test.ts \
  src/payments/member-page-history.integration.test.ts \
  src/documents/two-mapped-events-one-year.integration.test.ts \
  src/queries/packing-unpack-all-races.integration.test.ts \
  src/applications/transition-lock-order.integration.test.ts \
  src/applications/approval-participation.integration.test.ts \
  src/applications/profile-lock-order.integration.test.ts \
  src/applications/invite-recovery.integration.test.ts \
  src/applications/application-writer-lock-order.integration.test.ts \
  src/queries/archived-sap-write.integration.test.ts \
  src/scheduling/archived-booking.integration.test.ts \
  src/applications/next-interviewer.integration.test.ts \
  src/documents/event-signature.integration.test.ts \
  src/documents/past-resources.integration.test.ts \
  src/documents/signing-lock-order.integration.test.ts \
  src/members/accounts-merge-participation.integration.test.ts \
  src/notifications/event-admin-push.integration.test.ts \
  src/scholarships/reassign-provider-sync.integration.test.ts \
  src/crowded/processors/intent-dedupe.integration.test.ts \
  src/gates/signed-waiver-scope.integration.test.ts \
  src/gates/annual-dues-scope.integration.test.ts \
  src/dates/link-year-dates.integration.test.ts \
  src/dates/year-ownership-races.integration.test.ts \
  src/gates/readiness-dues-year.integration.test.ts \
  src/gates/owned-rv-shelter-scope.integration.test.ts \
  src/settings/camp-year-lifecycle.integration.test.ts \
  src/settings/camp-year-import.integration.test.ts \
  src/participation/import-camp-years.integration.test.ts \
  --pool=forks --maxWorkers=1

# playa-0i3qp.11.2.39 PR3b-B: the applicant create paths record their event and refuse an archived
# one. These suites read REQUIRE_APPLICATION_EVENT_TESTS, which nothing set before, so they never ran.
# The portal app has its own vitest config; services/api runs under the root config.
pnpm --filter @playa-os/portal exec vitest run \
  src/app/api/member/application/route-event.integration.test.ts \
  src/app/api/member/documents/signed-pdf/route-embed.integration.test.ts \
  --pool=forks --maxWorkers=1
# playa-0i3qp.11.126: member self-reads leave draft events out over real events rows.
pnpm exec vitest run \
  services/api/src/routes/embed/__tests__/applications-event.integration.test.ts \
  services/api/src/lib/member-event-scope.integration.test.ts \
  --pool=forks --maxWorkers=1

# playa-0i3qp.11.5.13 (#2512): the importer's event-checked writers (group B and group C) through the
# real createRunnerPorts, with triggers and keys firing: coded skips for an undated, archived or
# missing parent, two writers on one org without a deadlock, and a writer racing an event archive.
pnpm --filter @playa-os/platform exec vitest run \
  src/lib/migration-execute.integration.test.ts \
  --pool=forks --maxWorkers=1

# playa-0i3qp.11.2.51: opt-in, because it builds and packs @playaos/mcp. It installs the tarball
# outside the repo and calls one tool per bundled portal-data module over stdio.
if [ "${MCP_PACK_SMOKE:-0}" = "1" ]; then
  info "MCP pack smoke (MCP_PACK_SMOKE=1)…"
  scripts/mcp-pack-smoke.sh
fi

green "Runtime RLS suites passed."
