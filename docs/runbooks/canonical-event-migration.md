# Canonical Event Migration Preflight and Recovery

This runbook covers the `.10.3` synthetic rehearsal. It does not authorize or perform a production migration. The rehearsal stack must have its own Supabase `project_id` and unused ports; never reset or reuse a developer's default Supabase stack.

## Local rehearsal

1. In the task worktree, configure and start a disposable Supabase project with the current migrations applied. Give it a unique project ID and port range. Do not run `supabase db reset` against an existing stack.
2. Read `supabase status` for that worktree and set `DATABASE_URL` to the local database URL it reports. Confirm the host is loopback and the project ID belongs to this rehearsal.
3. Run the rollback-only all-stage preflight:

   ```sh
   PLAYAOS_EVENT_PREFLIGHT_ISOLATED=1 pnpm backfill:events:preflight
   ```

   The script also requires `DATABASE_URL`. It refuses non-loopback URLs and `--apply`. It runs canonical events, applications/documents, finance, and logistics in one transaction, emits per-stage reports plus up to 100 unresolved source mappings, and rolls back the entire transaction. Exit code `0` means no unresolved mappings were found in that rehearsal database; exit code `2` means the report contains blockers; exit code `1` means the rehearsal itself failed.

4. Run the opt-in integration rehearsal on the same isolated database. These files skip by default unless their matching `REQUIRE_*` variables are set:

   ```sh
   REQUIRE_CANONICAL_EVENT_BACKFILL_TESTS=1 \
   REQUIRE_EVENT_OPERATIONS_BACKFILL_TESTS=1 \
   REQUIRE_EVENT_FINANCIAL_BACKFILL_TESTS=1 \
   REQUIRE_EVENT_LOGISTICS_BACKFILL_TESTS=1 \
   REQUIRE_CANONICAL_EVENT_PREFLIGHT_TESTS=1 \
   pnpm exec vitest run --pool=forks --maxWorkers=1 --no-file-parallelism --testTimeout=60000 \
     packages/db/src/__tests__/canonical-event-backfill.integration.test.ts \
     packages/db/src/__tests__/event-operations-backfill.integration.test.ts \
     packages/db/src/__tests__/event-finances-backfill.integration.test.ts \
     packages/db/src/__tests__/event-logistics-backfill.integration.test.ts \
     packages/db/src/__tests__/canonical-event-preflight.integration.test.ts
   ```

   Record the command, commit, test counts, and preflight JSON with the Beads `.10.3` issue. The fixture verifies a clean preflight, missing-year refusal, rollback without partial writes, recovery after exact year provenance is added, and rerun against a partially applied canonical-event stage.

## Production execution prerequisites

Production execution remains a separate, explicitly approved task. Before scheduling it:

1. Confirm the target schema contains all required ADR-128 expand migrations and matches the reviewed commit. Capture the production migration inventory and compare deployed schema and RLS policy state; do not infer deployed state from Drizzle declarations.
2. Obtain owner approval for a maintenance window and affected organizations. Quiesce legacy writers, webhook/job dispatch and queued work that can change the inventoried source tables. Verify the queue is drained and record the last source-write watermark.
3. Create and verify a database point-in-time recovery point or full backup. Export the affected legacy source rows and current canonical targets/ledger. Capture counts and checksums by organization, source domain and event; capture payment/refund totals and provider IDs; hash signed content and preserve the referenced PDF/object-storage evidence. Verify the restore procedure before the window.
4. Restore a production snapshot into a separate task-owned rehearsal stack and run the rollback-only preflight there. Resolve every blocker from authoritative source evidence. Ambiguous records must receive explicit event assignment or an allowed organization-wide exclusion; never choose a festival from year or payment date alone.
5. During the approved window, deploy the reviewed compatible application/schema artifacts, keep legacy writers quiesced, and apply the ordered backfill runners with their script-specific opt-ins:

   ```sh
   ALLOW_CANONICAL_EVENT_BACKFILL=1 pnpm exec tsx scripts/backfill-canonical-events.ts --apply
   ALLOW_EVENT_OPERATIONS_BACKFILL=1 pnpm exec tsx scripts/backfill-event-operations.ts --apply
   ALLOW_EVENT_FINANCIAL_BACKFILL=1 pnpm exec tsx scripts/backfill-event-finances.ts --apply
   ALLOW_CANONICAL_EVENT_BACKFILL=1 pnpm exec tsx scripts/backfill-event-logistics.ts --apply
   ```

   Quiescence is still required. If a member write does run during the canonical-event backfill, the backfill gives way instead of deadlocking with it (playa-0i3qp.11.44, .11.5.15). It takes its locks `NOWAIT` and runs under a 200ms `lock_timeout` (`BACKFILL_ROW_LOCK_TIMEOUT`, below `deadlock_timeout`). On a lock conflict (`55P03`) or a deadlock (`40P01`) it rolls back the whole attempt, logs one `canonical_event_backfill_lock_retry` JSON line to stderr (attempt, max attempts, SQLSTATE, blocked relation), backs off and retries. `CANONICAL_EVENT_BACKFILL_LOCK_ATTEMPTS` sets the attempt count (default 8). When it runs out it exits `1`, names the last blocked relation and SQLSTATE, and commits nothing. Retry lines mean writers are not quiesced: stop and find them rather than raising the attempt count.

   Reconcile per-organization/event counts, financial totals/refunds, provider IDs, signature IDs/content/PDFs, participation and logistics before enabling consumer cutover. These production commands are documented for a future approved task and must not be run from the synthetic rehearsal.

   **Orgs imported before the event-first importer.** The platform migration importer writes `member_camp_years` event-first since #2462 (bead playa-0i3qp.11.5.16): each imported year opens a draft event, its rows go through the participation writer, and the year then completes. An org imported before that change has annual rows and no events or participations. It needs the global canonical-event backfill above, like any other legacy org. On 2026-11-11 prod had no such org: the only orgs with annual rows were wafflecamp (224 rows) and brc-pickleball-club (3 rows), and every row was already mapped to an event and had a participation.

   The member document/waiver gate is event-only (PR #2233). Run the 10.2.1 documents backfill before publishing any event in an org that has legacy year-scoped documents, or members on that event will see no required documents.
6. If an apply stage fails before canonical writes or any dependent writes exist, stop and assess whether restoring the verified backup is safe. After canonical events, finance or signature evidence has been written, prefer source correction and idempotent forward recovery. An older annual-only binary cannot represent multiple events; never downgrade, discard new financial/signature evidence, or silently restore a stale snapshot. Any restore after writes requires explicit owner/DBA approval and a reviewed reverse-export/reconciliation plan.

No production connection or data migration was used to validate this runbook. The current rehearsal proves only synthetic local behavior; production schema drift, data-specific blockers and backup restorability remain unverified.
