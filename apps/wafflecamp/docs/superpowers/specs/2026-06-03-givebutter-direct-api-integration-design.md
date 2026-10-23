# Givebutter Direct API Integration — Design

**Date**: 2026-06-03
**Author**: Nick (brainstormed with Claude)
**Status**: Draft — awaiting review
**Linear epic**: not yet created — to be created in the WaffleCamp Web team Linear workspace before Phase 1 implementation work starts. The three phase plans become the epic's sub-issues.

## Summary

Replace the local `discount_codes` mirror with direct calls to the Givebutter discount-codes API. Bundle related Givebutter API integrations (campaign + ticket-item catalog sync, failed-webhook reconciliation, transaction-refund reconciliation) under a shared client and queue layer so that future Givebutter-driven work has a consistent foundation.

Drop `discount_codes` and `discounts_applied`. Keep `scholarships` as the member-assignment ledger and back it with a Givebutter discount-code id.

## Motivation

Today the admin maintains discount codes in two places: in Givebutter's UI and in our `discount_codes` table. The two drift in three ways:

1. **Dual creation**: no automation pushes app-side codes to Givebutter or vice versa.
2. **Lifecycle drift**: `is_active=false` locally doesn't disable the code in Givebutter; member could reuse a code we thought was retired.
3. **Wrong-code mismatch**: the webhook marks a scholarship as `used` based on `user_id + year + status='assigned'` rather than the actual code redeemed — any member-attributed discount flips their scholarship to used.

The recent webhook failures for two members (numeric `fee_covered`, null `phone`) also exposed that we have no programmatic way to recover failed webhooks. Givebutter's `webhook-activities` endpoint already has the failed payloads; we just need to pull them.

Adopting Givebutter's API as the source of truth for code definitions and reading failed activities + transactions from the API removes the drift and the manual recovery.

## Non-goals

- Multi-tier scholarships (Standard / Supporter / Patron / RV codes). Base Dues only for this work; the schema is extensible.
- Portal "Issue refund" button triggering an actual Givebutter refund (Use case B from brainstorming). Today's button only updates local state; flipping it to push to Givebutter is a behavior change with financial implications and gets its own spec.
- Adopting xstate. Evaluated and deferred — lifecycle is too simple to justify the runtime + onboarding tax. Re-visit when a multi-step admin wizard or end-of-year rollover orchestration needs it.

## Architecture

```
+-------------------------+         +----------------------------+
| Admin Scholarships UI   |         | Cron jobs                  |
| (server actions)        |         |  - catalog-sync (daily)    |
|                         |         |  - webhook-activity (15m)  |
|                         |         |  - transaction-recon (1h)  |
+-----------+-------------+         +-------------+--------------+
            |                                     |
            v                                     v
+--------------------------------------------------------------+
|              src/lib/givebutter/client.ts                    |
|  authed wrapper, 429 retry w/ Retry-After, Zod-validated     |
|  responses, structured GivebutterApiError                    |
+----+--------+---------+--------------------+-----------------+
     |        |         |                    |
     v        v         v                    v
discount  campaigns  webhook              transactions
codes     + items    activities           (reconciliation)

[Queue producers]
  Retry All Failed admin click   -->  pgmq.send('gb_webhook_replay')
  transaction-recon detects refund --> pgmq.send('gb_refund_apply')

[Queue consumer]
  Supabase Edge Function `givebutter-queue-consumer`
    pg_cron 1m -> pgmq.read -> dispatch to extracted processors
```

State:

- `givebutter_campaigns`, `givebutter_campaign_items` — catalog cache populated by sync job.
- `givebutter_active_tier` — `(tier, campaign_id, item_id)` flag for "Base Dues campaign for current camp year". Extensible to other tiers later.
- `scholarships` — gains `givebutter_discount_code_id INT` and snapshot columns (`gb_active`, `gb_used`, `gb_last_synced_at`).
- `pgmq.q_gb_webhook_replay`, `pgmq.q_gb_refund_apply` — queues, managed by `pgmq` extension.

Dropped after Phase 3: `discount_codes`, `discounts_applied`, `increment_discount_code_usage(uuid)` RPC, `src/lib/services/scholarship-sync.ts`.

## Schema (Phase 1 migration 00271)

```sql
-- Catalog cache (read-mostly, populated by sync job)
CREATE TABLE givebutter_campaigns (
  id             INT PRIMARY KEY,
  code           TEXT NOT NULL,
  title          TEXT NOT NULL,
  type           TEXT NOT NULL,
  status         TEXT NOT NULL,
  url            TEXT,
  raw            JSONB NOT NULL,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Bump updated_at on UPDATE (DEFAULT only fires on INSERT)
CREATE TRIGGER givebutter_campaigns_updated_at
  BEFORE UPDATE ON givebutter_campaigns
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE givebutter_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin read" ON givebutter_campaigns
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
            AND (role IN ('admin','super_admin') OR 'finance' = ANY(admin_roles)))
  );
CREATE POLICY "Service role full access" ON givebutter_campaigns
  FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE givebutter_campaign_items (
  id             INT PRIMARY KEY,
  campaign_id    INT NOT NULL REFERENCES givebutter_campaigns(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  price          NUMERIC(10,2) NOT NULL,
  subtype        TEXT,
  active         BOOLEAN NOT NULL,
  raw            JSONB NOT NULL,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_gb_items_campaign ON givebutter_campaign_items(campaign_id);
CREATE TRIGGER givebutter_campaign_items_updated_at
  BEFORE UPDATE ON givebutter_campaign_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
ALTER TABLE givebutter_campaign_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin read" ON givebutter_campaign_items
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
            AND (role IN ('admin','super_admin') OR 'finance' = ANY(admin_roles)))
  );
CREATE POLICY "Service role full access" ON givebutter_campaign_items
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Active-tier flag (single-row-per-tier config; extensible to Standard/Supporter/etc later)
CREATE TABLE givebutter_active_tier (
  tier        TEXT PRIMARY KEY
              CHECK (tier IN ('base_dues','standard_dues','supporter_dues','patron_dues','rv_30amp','rv_50amp')),
  campaign_id INT NOT NULL REFERENCES givebutter_campaigns(id),
  item_id     INT NOT NULL REFERENCES givebutter_campaign_items(id),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TRIGGER givebutter_active_tier_updated_at
  BEFORE UPDATE ON givebutter_active_tier
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
ALTER TABLE givebutter_active_tier ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin manage" ON givebutter_active_tier
  FOR ALL TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
            AND (role IN ('admin','super_admin') OR 'finance' = ANY(admin_roles)))
  ) WITH CHECK (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
            AND (role IN ('admin','super_admin') OR 'finance' = ANY(admin_roles)))
  );
CREATE POLICY "Service role full access" ON givebutter_active_tier
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Scholarships gains Givebutter id + snapshot
ALTER TABLE scholarships
  ADD COLUMN givebutter_discount_code_id INT,
  ADD COLUMN gb_active   BOOLEAN,
  ADD COLUMN gb_used     INT,
  ADD COLUMN gb_last_synced_at TIMESTAMPTZ;
CREATE UNIQUE INDEX idx_scholarships_gb_code_id
  ON scholarships(givebutter_discount_code_id)
  WHERE givebutter_discount_code_id IS NOT NULL;

-- webhook_logs gains Givebutter activity id for robust dedupe (defensive
-- against payload-shape changes; data->>'id' alone fails when Givebutter
-- ships an event whose id lives elsewhere).
ALTER TABLE webhook_logs
  ADD COLUMN givebutter_activity_id TEXT;
CREATE UNIQUE INDEX idx_webhook_logs_gb_activity
  ON webhook_logs(givebutter_activity_id)
  WHERE givebutter_activity_id IS NOT NULL;

-- pgmq queues (pgmq.* schema; tables created in pgmq's own schema, no public RLS needed)
CREATE EXTENSION IF NOT EXISTS pgmq;
SELECT pgmq.create('gb_webhook_replay');
SELECT pgmq.create('gb_refund_apply');
SELECT pgmq.create('gb_orphan_code_cleanup');
```

**Note on pgmq schema**: pgmq creates queue tables in the `pgmq` schema (e.g. `pgmq.q_gb_webhook_replay`, `pgmq.a_gb_webhook_replay`), not `public`. Supabase's PostgREST auto-API does **not** expose `pgmq.*` to the anon key; no additional RLS is required there. Producers (server actions) call `pgmq.send()` via `supabase.schema("pgmq").rpc("send", ...)` (schema-scoped client — calling `.rpc("pgmq.send", ...)` against the default `public` schema does NOT resolve cross-schema functions); the consumer Edge Function uses the same pattern for `read/delete/archive`. The service role has implicit access to the `pgmq` schema.

Phase 3 cleanup migration 00272:

```sql
-- Drop dependent rows first (discounts_applied FK-references discount_codes)
DROP TABLE IF EXISTS discounts_applied;

-- Drop FK constraint explicitly before DROP COLUMN (Postgres requires CASCADE
-- otherwise — we want to fail loudly if there are unexpected dependents).
ALTER TABLE scholarships DROP CONSTRAINT IF EXISTS scholarships_discount_code_id_fkey;
ALTER TABLE scholarships DROP COLUMN IF EXISTS discount_code_id;

DROP TABLE IF EXISTS discount_codes;
DROP FUNCTION IF EXISTS increment_discount_code_usage(uuid);
```

After each migration: `pnpm db:types`.

**Audit-trail decision documented**: Givebutter's dashboard (and our `givebutter_campaigns`/`scholarships.gb_*` snapshot) is the canonical audit log for discount-code redemption history. Do not reintroduce a `discounts_applied`-style mirror for analytics; query `dues_payments WHERE discount > 0` (already used today) or read from the Givebutter API for forensic detail.

## Components

### `src/lib/givebutter/client.ts`

Thin authenticated wrapper. Single class `GivebutterClient`. Methods:

```ts
// Discount codes
listDiscountCodes(campaignId, { page? }): Promise<GbPaginated<GbDiscountCode>>;
getDiscountCode(id): Promise<GbDiscountCode>;
createDiscountCode(campaignId, body): Promise<GbDiscountCode>;
updateDiscountCode(id, body): Promise<GbDiscountCode>;
deleteDiscountCode(id): Promise<void>;

// Campaigns + items
listCampaigns({ page? }): Promise<GbPaginated<GbCampaign>>;
getCampaign(id): Promise<GbCampaign>;
listCampaignTicketItems(campaignId, { page? }): Promise<GbPaginated<GbCampaignItem>>;

// Webhook activities
listWebhookActivities(webhookId, { status?, page? }): Promise<GbPaginated<GbWebhookActivity>>;

// Transactions
listTransactions({ page?, updatedSince? }): Promise<GbPaginated<GbTransaction>>;
getTransaction(id): Promise<GbTransaction>;
```

Behaviors:

- Auth: `Authorization: Bearer ${process.env.GIVEBUTTER_API_TOKEN}`. Throws at construction if env var missing.
- Retries: 429 → respect `Retry-After`, max 3 attempts with exponential backoff. 5xx → one retry. 4xx (except 429) → no retry.
- Errors: throws `GivebutterApiError extends Error` with `{ status, code: "rate_limited"|"not_found"|"validation"|"auth"|"server"|"network", responseBody }`. Server actions translate `409 → ConflictError`, `404 → NotFoundError`, others bubble as 500.
- Pagination: Laravel-style. `meta.current_page` + `meta.last_page`. Sync jobs walk pages until equal.
- Validation: every response shape has a Zod schema; we parse before returning. Lesson learned from the fee_covered incident.
- Logging: each call wrapped in `logInfo` (success) / `logError` (failure) with `action: "givebutter:<method>"`.

### Catalog sync — `src/lib/givebutter/sync-catalog.ts`

`syncGivebutterCatalog()` walks all campaigns + their ticket items using a **load-then-upsert** pattern so a mid-pagination 5xx leaves the cache untouched instead of partially-overwritten:

```ts
// 1. Pull EVERYTHING into memory first. If any page errors, abort with no DB writes.
const campaigns: GbCampaign[] = await walkAllPages(client.listCampaigns);
const itemsByCampaign = new Map<number, GbCampaignItem[]>();
for (const c of campaigns) {
  itemsByCampaign.set(c.id, await walkAllPages((page) => client.listCampaignTicketItems(c.id, { page })));
}

// 2. Upsert in a single transaction. Either all succeeds or none.
await admin.rpc('sync_givebutter_catalog_txn', {
  campaigns_json: campaigns,
  items_json: Array.from(itemsByCampaign.entries()).flatMap(([cid, items]) => items.map(i => ({...i, campaign_id: cid}))),
});
```

The `sync_givebutter_catalog_txn` RPC (defined in migration 00271) wraps both upserts in a single Postgres transaction with explicit `updated_at = NOW(), last_synced_at = NOW()` (don't rely on the trigger alone — `onConflict` `DO UPDATE` clauses must set these explicitly).

Idempotent. Re-runs are safe. Stale rows (campaigns deleted in Givebutter) stay — historical scholarships keep their FK target. `status` column reflects current Givebutter state.

Triggers:
- Admin button at `/admin/settings/givebutter` (server action wrapper).
- Daily cron at `/api/cron/givebutter-catalog-sync` (03:00 UTC).

**Active-tier picker** at the same admin page:
- Dropdown of campaigns from cache, filtered to `status='active'`. After pick, dropdown of items in that campaign filtered to `active=true`.
- Submit performs a **live re-validation** before writing: `client.getCampaign(campaign_id)` confirms `status='active'`. If Givebutter shows it as archived since the cache was loaded, reject with `ConflictError("Campaign is no longer active in Givebutter; re-run catalog sync")`.
- Submit writes `(tier='base_dues', campaign_id, item_id)`.

**Drift alert**: a daily Sentry check runs against `givebutter_active_tier`. If the referenced `givebutter_campaigns.status != 'active'` OR `last_synced_at < now() - 48h`, raise a warning — admin needs to re-pick or re-sync.

### Scholarship CRUD — rewritten `src/app/(portal)/admin/scholarships/actions.ts`

Public surface unchanged: `createScholarship`, `updateScholarshipStatus`, `markScholarshipExpired`, `deleteScholarship` (+ new `refreshScholarshipFromGivebutter`).

`createScholarship`:
1. Resolve active Base Dues `(campaign_id, item_id)` from `givebutter_active_tier`. Validate the cached `givebutter_campaigns.status = 'active'` for this campaign — if not, reject with `ConflictError("Active Base Dues campaign is archived; re-run catalog sync + tier picker")`.
2. **Pre-flight existence check**: walk all pages of `client.listDiscountCodes(campaign_id, { page })` and local-filter by `code.toUpperCase() === input.code.toUpperCase()`. If found, return `ConflictError` immediately — avoids the orphan-on-422 path entirely. (Givebutter's API doesn't expose a server-side `code` query parameter, so pagination + local filter is the only option.)
3. `POST /v1/campaigns/{campaign_id}/discount-codes` with `{ code, type:'fixed', amount, uses:1, items:[item_id], all_items:false, active:true }`. Hard-fail on error. 422 → `ConflictError("Promo code ... already exists")`. No local row on failure.
4. Insert `scholarships` row with returned `gbCode.id`, snapshot columns populated.
5. **Compensating action**: if step 4 fails (unique-violation on `unique_scholarship_per_member_year`, transient DB error), wrap in `try/catch` and call `client.deleteDiscountCode(gbCode.id)` to roll back the orphan. If the compensating DELETE also fails, **enqueue `pgmq.send('gb_orphan_code_cleanup', { gb_code_id, attempted_at })`** so the Edge consumer keeps retrying with the same DLQ semantics as everything else. Sentry alert fires in parallel as a secondary signal. Bubble the original DB error to the caller.

**Note on `pgmq.send` reliability for step 5**: the send itself is a SQL `INSERT` against `pgmq.q_gb_orphan_code_cleanup` and runs in the same connection as the failed scholarship insert. If the DB error in step 4 is severe enough to break the connection, the `pgmq.send` also fails — fall back to `logError(..., level:'critical')` with the orphan id. The pre-flight check in step 2 keeps this an unreachable edge case in practice.

`markScholarshipExpired`: **remote-then-local** ordering to prevent drift. `PATCH /v1/discount-codes/{id} { active:false }` first; if API succeeds, update local `status='expired'` and write returned snapshot. If API fails, hard-fail — no local change, admin retries. (Matches the `deleteScholarship` pattern: remote source-of-truth mutation precedes local commit.)

`updateScholarshipStatus(_, 'assigned')` (reactivate): same remote-then-local pattern. `PATCH { active:true }` first, then local `status='assigned'`, clear `used_at`, write returned snapshot.

`deleteScholarship`: `DELETE /v1/discount-codes/{id}` first; treat 404 as already-gone. Then delete local row. (DELETE-before-local-delete preserves consistency: if Givebutter delete fails, the scholarship row survives and admin retries.) **Open Givebutter behavior**: API docs don't specify what happens when deleting a code with `used > 0`. Phase 1 milestone — verify with a sandbox redemption. If Givebutter 4xx's on used codes, change `deleteScholarship` to `PATCH active=false` for redeemed codes and only `DELETE` unredeemed ones.

`refreshScholarshipFromGivebutter(id)`: `GET /v1/discount-codes/{id}`, write snapshot columns (`gb_active`, `gb_used`, `gb_last_synced_at`), return updated row. Backs the per-row refresh button in the admin list view. Defensive: if `givebutter_discount_code_id IS NULL` on the row (legacy / orphan), return `{ error: "No Givebutter code linked" }` instead of throwing.

`markScholarshipUsed`: existing "must have succeeded payment" gate stays. **Authoritative snapshot path** matching the webhook flow: call `client.getDiscountCode(scholarship.givebutter_discount_code_id)` first to read the real `used`/`active` state, then update local `status='used', used_at=now(), gb_used=<real>, gb_active=<real>, gb_last_synced_at=now()`. If the API call fails: log + hard-fail the admin action so the local row doesn't claim "used" without proof; admin retries. (This replaces the prior best-effort pattern that risked snapshot lies between page loads.)

### Cache invalidation — `src/lib/cache/invalidate.ts`

New helpers required (CLAUDE.md: no `revalidatePath` outside `src/lib/cache/invalidate.ts`):

- `invalidate.settingsGivebutter()` — revalidates `/admin/settings/givebutter` (catalog sync, tier picker, reconciliation gaps).
- `invalidate.adminScholarships()` — existing helper, updated to also revalidate `/admin/settings/givebutter` since reconciliation gaps + tier health surface there too.
- `invalidate.adminWebhooks()` — existing helper, no change.

Server-action call sites in scope: `syncGivebutterCatalog`, `setActiveTier`, `createScholarship` / `updateScholarshipStatus` / `markScholarshipExpired` / `markScholarshipUsed` / `deleteScholarship` / `refreshScholarshipFromGivebutter`, `retryAllFailed`.

No new server action uses `revalidatePath()` directly.

### Webhook flow simplification — `src/lib/webhooks/givebutter.ts`

The discount-codes sync block in `processGivebutterPayment` (~lines 695-750) becomes an **API-verified** scholarship flip. This is the fix for Motivation #3 (wrong-code mismatch) — the prior heuristic of `user_id + year + status='assigned'` cannot tell which code was actually redeemed, so we now read Givebutter's `used` counter to confirm.

```ts
const totalDiscount = computeTotalDiscount(lineItems);
if (totalDiscount > 0) {
  const { data: scholarship } = await admin
    .from("scholarships")
    .select("id, givebutter_discount_code_id, discount_amount")
    .eq("user_id", payer.id)
    .eq("year", currentYear)        // matches existing variable in scope
    .eq("status", "assigned")
    .maybeSingle();                 // tolerate zero rows; multi-row handled below

  if (!scholarship) {
    // Discount applied but no assigned scholarship for this member/year.
    // Could be: (a) a non-scholarship promo code (legitimate marketing), or
    // (b) scholarship records missing — surface as a warning so admin can investigate.
    logWarning("Discount on payment without matching assigned scholarship", {
      action: "processGivebutterPayment.discount",
      extra: { user_id: payer.id, year: currentYear, totalDiscount, transaction_id: payload.data.id },
    });
  } else if (!scholarship.givebutter_discount_code_id) {
    // Pre-backfill / orphan row — fall back to old heuristic with a logged warning.
    // Should be impossible after Phase 2 backfill completes; alert if seen post-cutover.
    logError(new Error("Scholarship missing givebutter_discount_code_id"), {
      action: "processGivebutterPayment.discount",
      extra: { scholarship_id: scholarship.id },
    });
    // Conservative: do nothing. Admin manually triages.
  } else {
    // API-verified flip. Source of truth: Givebutter says the code was used.
    // Single GET adds ~300ms to webhook latency on discounted payments only.
    let gbCode: GbDiscountCode | null = null;
    try {
      gbCode = await client.getDiscountCode(scholarship.givebutter_discount_code_id);
    } catch (err) {
      // Transient API failure — leave the scholarship as assigned and let the
      // reconciliation cron catch up via the snapshot-refresh path. Log and
      // FALL THROUGH: the rest of processGivebutterPayment (payment row upsert,
      // dues_payments, email, push) must still run. Do NOT `return` here —
      // that would skip the entire downstream payment processing on a
      // transient Givebutter outage.
      logError(err, {
        action: "processGivebutterPayment.getDiscountCode",
        extra: { scholarship_id: scholarship.id, gb_code_id: scholarship.givebutter_discount_code_id },
      });
    }

    if (gbCode && gbCode.used > 0) {
      await admin.from("scholarships").update({
        status: "used",
        used_at: new Date().toISOString(),
        gb_used: gbCode.used,             // authoritative — not synthetic
        gb_active: gbCode.active,
        gb_last_synced_at: new Date().toISOString(),
      }).eq("id", scholarship.id);
    } else if (gbCode) {
      // Discount on payment but THIS scholarship's code shows used=0 in Givebutter.
      // Means a different code was used (likely the wrong-code-mismatch scenario).
      // Do NOT flip the scholarship. Alert so admin can verify which code was used.
      logWarning("Discount on payment but member's scholarship code shows used=0", {
        action: "processGivebutterPayment.discountMismatch",
        extra: { scholarship_id: scholarship.id, totalDiscount, transaction_id: payload.data.id },
      });
    }
    // gbCode === null (API failure) → no scholarship update; reconciliation
    // cron will surface drift if it persists. Payment flow continues normally.
  }
}
```

**Refund-reversal flow** in `applyRefundToPayment` (lines ~995-1010 today): drops the scholarship discount-code reactivation block. Reverts `status='assigned'`, clears `used_at`, leaves Givebutter's `used` counter alone (Givebutter does not decrement on refund). **Adds a Sentry/admin alert** when this happens so admin gets an explicit prompt to decide whether to reactivate the code via `updateScholarshipStatus(_, 'assigned')` (which calls `PATCH active=true`):

```ts
logWarning("Scholarship reverted to assigned after refund — code in Givebutter still inactive", {
  action: "applyRefundToPayment.scholarshipRevert",
  extra: { scholarship_id, gb_code_id, payer_id: payer.id },
  level: "warning",  // Sentry-routed
});
```

Variable name fix: snippet uses `currentYear` (already in scope at `processGivebutterPayment` ~line 629 today) not `year`.

Deleted: `src/lib/services/scholarship-sync.ts`. All `discount_codes` and `discounts_applied` references removed from page-data loaders and cache invalidation.

### Webhook-activity cron — `src/lib/givebutter/sync-webhook-activities.ts`

`syncFailedWebhookActivities()`:
1. Watermark: newest local `webhook_logs.created_at` minus **24h** overlap (widened from 1h to absorb clock skew + late-arriving older activities). First run: last 7 days.
2. Walk `/v1/webhooks/{GIVEBUTTER_WEBHOOK_ID}/activities?status=failed`, paginated. Stop early once activity older than watermark.
3. **Primary dedupe** by `webhook_logs.givebutter_activity_id = act.id` — exact match on Givebutter's own UUID, robust against payload-shape changes. The unique partial index on that column makes the dedupe SELECT cheap.
4. **Secondary dedupe** (for activities replayed by Givebutter with a new id but the same business event) by `(provider, event_type, payload->'data'->>'id')`. Skip if either match.
5. Insert as `processing_status='failed'` with:
   - `givebutter_activity_id = act.id` (drives future dedupe)
   - `payload = act.payload` (full envelope)
   - `error_message` records Givebutter's `response` field (truncated to 500 chars)

**Null `data.id` rows**: payloads where the data id can't be extracted are still inserted (with `givebutter_activity_id` as the unique dedupe key) but with a Sentry alert tagged `gb.activity.unknown_event_shape` — these are the most likely candidates for the next failure mode of that kind.

Cron at `/api/cron/givebutter-webhook-activities` runs every 15 min. Sentry alert when `inserted > 0` so the admin gets pinged to hit "Retry All Failed".

### Transaction reconciliation cron — `src/lib/givebutter/sync-transactions.ts`

`syncTransactionReconciliation()`:
1. Watermark on `updated_at`: newest local `payments.updated_at` minus 24h overlap.
2. Walk `/v1/transactions?updated_since=...`, paginated.
3. For each `tx`:
   - Lookup ALL `payments WHERE givebutter_transaction_id = tx.id` (no `.single()` — a single Givebutter transaction can produce multiple `payments` rows if the local data model ever splits dues).
   - If empty: log "missing payment row" + insert/upsert a row in `transaction_reconciliation_skipped (transaction_id, reason, first_seen_at, last_seen_at, alert_sent)` with dedupe-by-`transaction_id` so repeat alerts are suppressed (Sentry fires only on first sighting).
   - If `local.payment_status = 'succeeded' && tx.transactions[0].refunded = true`: enqueue `pgmq.send('gb_refund_apply', { transaction_id: tx.id, refunded_at: tx.transactions[0].refunded_at, amount: tx.transactions[0].amount })`. Consumer iterates payments-by-transaction inside `applyRefundToPayment`.
   - If `local.payment_status != 'succeeded'` or `refunded=false`: no-op.

Cron at `/api/cron/givebutter-transaction-reconciliation` runs hourly.

**Idempotency: conditional-UPDATE refund pattern.** Today's `applyRefundToPayment` uses a read-then-write guard (`if (paymentRow.payment_status === 'refunded') skip`). Two simultaneous workers (e.g., webhook `refund.created` racing with the reconciliation queue consumer) can both pass the read and both write. Replace with a conditional UPDATE:

```ts
const { data: claimed } = await admin
  .from("payments")
  .update({ payment_status: "refunded", refunded_at: refundedAt })
  .eq("id", paymentId)
  .eq("payment_status", "succeeded")     // atomic claim
  .select("id");

if (!claimed || claimed.length === 0) {
  // Already refunded by a concurrent worker — exit clean, no side effects.
  logInfo("Refund already applied to payment, skipping", { action: "applyRefundToPayment", extra: { paymentId } });
  return { skipped: true };
}

// Side effects (scholarship revert, notification) only run if we claimed the transition.
```

This makes downstream side effects (scholarship revert from `used→assigned`, admin alert, refund-events insert) gated on having won the row-level atomic claim, so a stale queue message arriving after a legitimate re-use will hit the guard and exit clean.

Migration 00271 also creates:

```sql
CREATE TABLE transaction_reconciliation_skipped (
  transaction_id   TEXT PRIMARY KEY,
  reason           TEXT NOT NULL,
  first_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  alert_sent       BOOLEAN NOT NULL DEFAULT FALSE
);
ALTER TABLE transaction_reconciliation_skipped ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admin read" ON transaction_reconciliation_skipped
  FOR SELECT TO authenticated USING (
    EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid()
            AND (role IN ('admin','super_admin') OR 'finance' = ANY(admin_roles)))
  );
CREATE POLICY "Service role full access" ON transaction_reconciliation_skipped
  FOR ALL TO service_role USING (true) WITH CHECK (true);
```

Admin UI surfaces this table at `/admin/settings/givebutter` (under a "Reconciliation gaps" section) so it can be triaged proactively.

### Queue layer — `pgmq`

**Why pgmq (not SQS+Lambda like the email pipeline)**: the SES pipeline lives in AWS for vendor-locked reasons (SES email delivery + IAM). The Givebutter sync workloads are pure database orchestration — producers and consumers both already need Supabase access. Routing through SQS would add a network hop, a second SDK, and a second secrets surface for no behavioral benefit. pgmq keeps Givebutter-related infra colocated with the data it operates on, and the consumer (Supabase Edge Function) can `service_role` against the same DB without crossing AWS boundaries. Cost: two queue technologies long-term. Mitigated by clear domain boundaries (email = AWS, Givebutter = Supabase) documented here and in CLAUDE.md.

Three queues:
- `gb_webhook_replay` — body: `{ webhook_log_id: uuid }`
- `gb_refund_apply` — body: `{ transaction_id: text, refunded_at: text, amount: numeric }`
- `gb_orphan_code_cleanup` — body: `{ gb_code_id: int, attempted_at: text }`

**Producers** (synchronous, return instantly):
- `retryAllFailed()` server action: replaces sequential processing with `pgmq.send` per failed row. Returns `{ queued: N }` to admin UI. The admin page also exposes a "Queue status" widget showing `pgmq.q_gb_webhook_replay` depth + most-recent archive entries, so the admin has a feedback loop after clicking.
- `syncTransactionReconciliation`: enqueues per detected refund.
- `createScholarship` compensating-action: enqueues orphan cleanup on rollback DELETE failure.

**Consumer** — Supabase Edge Function `supabase/functions/givebutter-queue-consumer/index.ts`:
- Triggered by `pg_cron` every minute.
- `pgmq.read('<queue>', vt=300, qty=10)` per queue. Visibility timeout `300s` (5 min) so the processor can run Resend + Expo + several Supabase round-trips without the message becoming visible again mid-execution. (60s was too tight given that `processGivebutterPayment` calls `sendEmail` which is rate-limited via the existing p-queue at concurrency 1 / 500ms interval — bursts can exceed 60s.)
- Each message dispatched to extracted processors (see DI refactor below).
- On success: `pgmq.delete`.
- **Transient vs permanent failure classification**:
  - Transient (don't count against retry budget): network errors, 5xx from Givebutter/Resend, 429 rate-limit, `connection refused` from Supabase. Visibility expires → message reappears for retry.
  - Permanent (count against retry budget): 4xx validation errors (other than 429), Zod parse failures, business-logic invariant violations.
- **Retry budget**: 8 attempts on transient failures, 3 attempts on permanent failures. Decision made per-message based on the most recent error class. After exhaustion → `pgmq.archive` → Sentry alert.
- **Idempotency assumed at the processor level**: `processGivebutterPayment` already idempotently upserts payment rows; the refund conditional-UPDATE pattern (see "Transaction reconciliation") makes refund handling idempotent. The Edge Function does NOT need its own dedupe layer.

**Operational runbook**:

Inspect queue:
```sql
SELECT * FROM pgmq.q_gb_webhook_replay ORDER BY enqueued_at;
SELECT * FROM pgmq.a_gb_webhook_replay ORDER BY archived_at DESC LIMIT 50;
```

Redrive from archive (after fixing the underlying issue):
```sql
SELECT pgmq.send('gb_webhook_replay', body)
FROM pgmq.a_gb_webhook_replay
WHERE archived_at >= '2026-06-04T00:00:00Z';
```

Purge stuck queue (last resort, requires admin coordination):
```sql
DELETE FROM pgmq.q_gb_webhook_replay WHERE read_ct >= 10;
```

Document these in `docs/runbooks/givebutter-queue.md` alongside the SES DLQ redrive command already in CLAUDE.md.

### Processor DI refactor

The Edge Function and the existing webhook route both need to invoke the same processing logic. Today `processGivebutterPayment` / `processGivebutterTicket` / `applyRefundToPayment` live in `src/lib/webhooks/givebutter.ts` and import Next-specific helpers (`@/lib/supabase/server`, `@/lib/email/client`, etc.).

Extract into a Next-agnostic module:

```
src/lib/givebutter/processors/
  process-payment.ts      <- pure function: (deps, payload) => Promise<Result>
  process-ticket.ts
  apply-refund.ts
  types.ts                <- shared deps interface
```

Each function takes a `Deps` interface containing the supabase admin client, sendEmail fn, sendPush fn, logger, etc. The Next route constructs `Deps` from existing helpers; the Edge Function constructs `Deps` from Deno-compatible alternatives:

- `admin`: `createClient<Database>(SUPABASE_URL, SERVICE_ROLE)` directly from `@supabase/supabase-js` (no Next cookies dependency on Edge).
- `sendEmail`: Resend Deno SDK.
- `sendPush`: Expo push API is plain HTTPS; works in Deno.
- `logger`: Sentry Deno SDK.

React Email templates need verification in Deno; if they pull Node-only deps, generate the HTML in a pre-step or use a Deno-compatible renderer. Phase 1 milestone: prove a single template renders cleanly in Deno before committing to this path. (Phase 1 step 4b — the DI refactor — is gated on the Phase 1 step 4a Deno render POC succeeding.)

Tests: existing vitest tests for the processors stay; they test the pure functions directly. New Deno test runs the Edge Function harness with a sample message.

## Three-phase rollout

### Phase 1 — Foundation (non-breaking)

Multiple sub-PRs preferred (each below in its own PR):

1. **Migration 00271** + `pgmq` extension + queue creation.
2. **`GivebutterClient`** + Zod schemas + unit tests.
3. **`syncGivebutterCatalog`** + admin page + daily cron + tier picker.
4a. **Deno render POC** — proves a single React Email template (`PaymentConfirmationEmail`) renders cleanly in a minimal Edge Function harness. If POC fails: fall back to "pre-render HTML in the producer; pass rendered string in queue message" and add a message-size budget (cap at 256KB; pgmq message body limit is generous but emails average ~30-80KB). Phase 1 step 4b (Processor DI refactor) is gated on step 4a's result.
4b. **Processor DI refactor** — extracts `processGivebutterPayment`/etc into pure functions with injected deps. Next webhook route imports + calls them. Behavior unchanged. Existing tests pass without modification.
5. **Supabase Edge Function `givebutter-queue-consumer`** deployed (idle — no producers yet). Verifies the Deno port works end-to-end against a manually-enqueued test message via `pgmq.send` from psql.

Env vars added to `.env.example` + Vercel: `GIVEBUTTER_API_TOKEN`, `GIVEBUTTER_WEBHOOK_ID`.

After merge: admin runs catalog sync, picks Base Dues tier. Prod behavior unchanged.

### Phase 2 — Backfill

**Maintenance mode required**: scholarship CRUD writes must be paused during backfill to prevent a race where a row is inserted (legacy flow) after the script has walked past its position. Add a feature flag `SCHOLARSHIPS_MAINTENANCE_MODE` (env var, read by server actions at start). When set, `createScholarship` / `updateScholarshipStatus` / `markScholarshipExpired` / `deleteScholarship` / `markScholarshipUsed` return `ConflictError("Scholarships are temporarily read-only for migration; try again in a few minutes")`. Admin-facing banner on `/admin/scholarships` surfaces the same message.

**Explicit ordering for the cutover**:
1. Set `SCHOLARSHIPS_MAINTENANCE_MODE=true` in Vercel (production env).
2. Wait ~30s for in-flight server actions to settle.
3. Run the backfill script locally with prod env.
4. Review orphans report; triage manually.
5. Re-run the script once more (catches any rows inserted *just before* maintenance mode flipped on; idempotent).
6. Deploy Phase 3 PR.
7. Remove `SCHOLARSHIPS_MAINTENANCE_MODE` from Vercel.

Script `scripts/backfill-givebutter-scholarship-codes.ts`. For each `scholarships WHERE givebutter_discount_code_id IS NULL`:

1. Lookup local `promo_code` text (locally uppercased on insert today).
2. `GET /v1/campaigns/{base_dues_campaign_id}/discount-codes` (paginated, cursor-style if API supports `since_id`; otherwise page-numbered with a single re-walk if `last_page` changed mid-run).
3. Match: `gbCode.code.toUpperCase() === local.promo_code`. (Both sides uppercased for compare.)
4. **Multi-match handling**: if the script finds >1 Givebutter code matching the same local `promo_code` (possible if a code was created in multiple year-campaigns), **error out** — don't pick first. Append `{ scholarship_id, promo_code, matched_gb_ids }` to a `conflicts-YYYYMMDD.csv` report; require admin to manually resolve before re-running.
5. Single-match path: update `givebutter_discount_code_id`, `gb_active`, `gb_used`, `gb_last_synced_at`.
6. No-match path: append to `orphans-YYYYMMDD.csv` `(scholarship_id, user_id, promo_code, year, reason)`.

Output report:
```
Backfilled:    N
Orphaned:      K   → orphans-YYYYMMDD.csv
Conflicts:     M   → conflicts-YYYYMMDD.csv (RESOLVE MANUALLY before re-run)
Errors:        0
```

Backfill is idempotent (only touches `WHERE givebutter_discount_code_id IS NULL`). Safe to re-run.

### Phase 3 — Cut over writes + drop legacy

Single PR:

1. Replace `src/app/(portal)/admin/scholarships/actions.ts` per the "Scholarship CRUD" section.
2. Simplify `src/lib/webhooks/givebutter.ts` per the "Webhook flow simplification" section.
3. Delete `src/lib/services/scholarship-sync.ts`.
4. Add `syncFailedWebhookActivities` + cron + producer wiring.
5. Add `syncTransactionReconciliation` + cron + producer wiring.
6. Flip `retryAllFailed()` server action to enqueue (Section 12).
7. Activate the Edge Function consumer (was idle in Phase 1).
8. Migration 00272 (drop `discount_codes`, `discounts_applied`, RPC, FK column).
9. `pnpm db:types`.

Pre-merge safety net: `pg_dump discount_codes discounts_applied > pre-drop-$(date +%Y%m%d).sql`, committed to a private repo for retention.

Rollback plan: revert the PR. Data restored from the dump if needed.

## Testing

### Unit (vitest)

- `GivebutterClient`: mock `fetch`; assert URL, headers, body for each method; assert Zod parse; assert retry on 429 honors `Retry-After`; assert error mapping.
- `syncGivebutterCatalog`: mock client; assert pagination walks all pages; assert `onConflict:'id'` upserts; assert campaign→items linkage.
- `syncFailedWebhookActivities`: mock client; assert dedupe by `(provider, event_type, payload->data->>id)`; assert stale-watermark entries are skipped with `continue` (not early-return); assert empty `data.id` rows are still inserted (using `givebutter_activity_id` as the dedupe key) AND emit a Sentry-tagged warning (`gb.activity.unknown_event_shape`) so the next payload-shape shift surfaces explicitly instead of silently dropping.
- `syncTransactionReconciliation`: mock client; assert missing-payment alert; assert refund enqueue; assert already-refunded rows skipped.
- `scholarships/actions.ts` rewrite: mock client + admin; assert hard-fail-on-API-error leaves no scholarship row; assert 422 → `ConflictError`; assert snapshot columns populated.
- `webhooks/givebutter.ts` simplified block: assert scholarship status + snapshot updated; assert no calls to `discount_codes` or `discounts_applied`.
- Processor extraction: existing tests run against the new pure functions; assert no Next-specific imports leak into the extracted module.

### Integration (vitest + local Supabase)

- `createScholarship` → simulate `transaction.succeeded` webhook with `discount > 0` → assert `scholarships.status='used'`, `gb_used=1`, `gb_active=false`.
- `markScholarshipExpired` → `updateScholarshipStatus(_, 'assigned')` → assert `client.updateDiscountCode` called with right `active` values, snapshot updated.
- Refund cycle: `transaction.succeeded refunded=true` webhook → assert `applyRefundToPayment` runs; second webhook is idempotent (skipped).

### Edge Function (Deno test)

- Harness instantiates processors with mock deps, dispatches a sample queue message, asserts the processor was invoked with the expected payload.

### Skipped-by-default live test

- `givebutter.live.test.ts.skip` — `GIVEBUTTER_TEST_TOKEN` env-gated; covers `listCampaigns` round-trip. Run manually before each release touching the client.

### Manual smoke

- After Phase 1: catalog sync populates rows; tier picker writes `givebutter_active_tier`.
- After Phase 2: backfill report shows zero errors; orphans triaged.
- After Phase 3: create test scholarship → verify code appears in Givebutter UI; expire → verify `active=false`; delete → verify gone.

## Rollout + operational concerns

### Env vars (Vercel + `.env.example`)

- `GIVEBUTTER_API_TOKEN` (new). Bearer token from Givebutter dashboard → Settings → API.
  - **Scope**: Givebutter tokens are workspace-wide (no fine-grained scoping). Token has read + write across discount codes, campaigns, tickets, transactions, webhooks. Treat as a secret of the same sensitivity as `STRIPE_SECRET_KEY`.
  - **Rotation procedure**: generate new token in Givebutter UI → set in Vercel for all envs (production, preview, development) → redeploy → revoke old token in Givebutter UI. ~5 min hands-on; no downtime if done in that order (overlap window where both work).
  - **Owner**: Nick. Document rotation date in `docs/runbooks/secrets-rotation.md` (existing file or create).
- `GIVEBUTTER_WEBHOOK_ID` = `YOUR_GIVEBUTTER_WEBHOOK_ID` (the active `Waffles2` webhook). Set once; stable.
- Existing `GIVEBUTTER_WEBHOOK_SECRET` unchanged.
- `SCHOLARSHIPS_MAINTENANCE_MODE` (Phase 2 only; remove after cutover). Boolean env var. Server actions check it at the top of the function.

**Local dev**:
- `.env.example` documents `GIVEBUTTER_API_TOKEN=<from-team-1password>` (real value not committed).
- Devs use the same prod token for local development (Givebutter doesn't offer a separate sandbox tenant). To avoid accidental writes during dev, the `GivebutterClient` constructor reads a separate `GIVEBUTTER_API_READONLY=true` env var; when set, mutating methods (`createDiscountCode`, `updateDiscountCode`, `deleteDiscountCode`) throw at call time instead of executing. Default this to `true` in `.env.example` so devs are read-only unless they explicitly opt in.
- The skipped-by-default live test (`givebutter.live.test.ts.skip`) reads its token from `GIVEBUTTER_TEST_TOKEN` — same value as `GIVEBUTTER_API_TOKEN` in practice, but the separate name signals intent and prevents accidental CI use of the prod token.

**`GivebutterClient` lifecycle**: instantiated per-request in server actions and crons. Constructor validates env vars; failure throws synchronously with a clear message. Per-request instantiation avoids a stale-token problem during rotation (next request picks up the new token from the env).

### Cron schedule (`vercel.ts`)

- `/api/cron/givebutter-catalog-sync` — daily 03:00 UTC.
- `/api/cron/givebutter-webhook-activities` — every 15 min.
- `/api/cron/givebutter-transaction-reconciliation` — hourly.
- (Queue consumer is triggered by Supabase `pg_cron`, not Vercel cron — every minute.)

### Rate limits

Givebutter limits aren't documented precisely; client retries 429 with `Retry-After` backoff. Sync jobs paginate at default 20/page (catalog ~50 pages worst-case; activity sync watermarked; reconciliation watermarked). Steady-state load ~10 req/min from us. Headroom is fine.

### Monitoring

- Sentry alert when `syncFailedWebhookActivities` inserts > 0 (admin retry needed).
- Sentry alert when `syncTransactionReconciliation` finds a NEW missing-payment row (dedupe via `transaction_reconciliation_skipped.alert_sent` so repeat hits don't flood).
- Sentry alert when queue consumer archives a message (retry budget exhausted) — separate tags for transient-exhausted vs permanent-exhausted.
- Sentry alert when `client.createDiscountCode` 5xx in admin server actions.
- Sentry alert when `applyRefundToPayment` reverts a scholarship `used → assigned` — explicit prompt for admin to decide whether to reactivate the Givebutter code.
- Sentry alert when `webhook_logs.givebutter_activity_id IS NULL` rows are inserted (tag `gb.activity.unknown_event_shape`) — next-payload-shift early warning.
- Daily Sentry check: `givebutter_active_tier` row references a campaign whose `status != 'active'` OR `last_synced_at < now() - 48h`.
- Admin-facing UI on `/admin/settings/givebutter`:
  - Queue depth widget (`pgmq.q_gb_webhook_replay` + `pgmq.q_gb_refund_apply` + `pgmq.q_gb_orphan_code_cleanup` counts).
  - Recent archive entries (last 7 days).
  - Reconciliation gaps table (`transaction_reconciliation_skipped`).

### Pre-rollout checklist

- [ ] `GIVEBUTTER_API_TOKEN`, `GIVEBUTTER_WEBHOOK_ID` set in Vercel (all environments).
- [ ] Disable or delete the stale `Waffles` webhook (`YOUR_OLD_GIVEBUTTER_WEBHOOK_ID`) in Givebutter UI — failing since April, generates noise.
- [ ] Run catalog sync, verify tier picker.
- [ ] Phase 2 backfill report reviewed; orphans triaged.
- [ ] `pg_dump discount_codes discounts_applied > pre-drop-$(date +%Y%m%d).sql` committed to private retention before Phase 3 merge.
- [ ] Sanity-check `givebutter_active_tier` row points at the current camp year's Base Dues campaign.

## Open questions

- React Email template rendering in Deno — needs proof-of-concept in Phase 1 before committing to the full processor extraction. If templates can't render cleanly in Deno, fallback: pre-render HTML in the producer and pass the rendered string in the queue message.
- POC result (2026-06-04): direct Deno import of `@react-email/render` failed via esm.sh with Prettier `createRequire` remote URL and `dom-serializer` module resolution errors. Decision: use producer-rendered HTML strings for queue messages unless a Deno-compatible renderer is introduced later.
- Givebutter API rate limits — undocumented. If 429s become common, drop the per-15-min activity sync to per-hour, and / or move catalog sync off the hot path.

## Decisions log (review pass — 2026-06-03)

Brainstorming + two-reviewer audit (code-reviewer + silent-failure-hunter) drove the following explicit decisions:

| # | Decision | Driving finding |
|---|----------|-----------------|
| D1 | Webhook discount block calls `client.getDiscountCode` to verify `used > 0` before flipping the scholarship. Authoritative snapshot in one place. | code-reviewer C3, silent-failure C6 (wrong-code mismatch). |
| D2 | `markScholarshipUsed` admin action uses the same API-verified path — no more "best-effort" snapshot refresh. | silent-failure C1, code-reviewer C2 (snapshot semantic divergence). |
| D3 | `markScholarshipExpired` and reactivation flow use remote-then-local ordering (PATCH first, local update only on API success). | silent-failure I3, code-reviewer S1. |
| D4 | `createScholarship` adds a pre-flight `listDiscountCodes` check + enqueues `gb_orphan_code_cleanup` on rollback-DELETE failure. | silent-failure C2, code-reviewer I4. |
| D5 | Catalog sync loads all pages into memory before any DB writes; tier picker live-validates campaign status on submit; daily Sentry check on active-tier drift. | silent-failure C3. |
| D6 | Phase 2 backfill requires `SCHOLARSHIPS_MAINTENANCE_MODE=true` env var to freeze CRUD; explicit step ordering documented. Multi-match in backfill errors out instead of picking first. | silent-failure C4. |
| D7 | `applyRefundToPayment` uses a conditional UPDATE (atomic claim on `payment_status='succeeded' → 'refunded'`) to make idempotency race-safe across webhook + queue consumer. | silent-failure C5. |
| D8 | Keep `pgmq` (not pivot to SQS+Lambda). Rationale: Givebutter sync is pure DB orchestration; no AWS dependency justifies the hop. Runbook + transient/permanent retry distinction added. | code-reviewer I11. |
| D9 | `webhook_logs.givebutter_activity_id` (text + unique partial index) is the primary dedupe key; payload-shape-derived id is a secondary fallback. Null-id rows still ingested + alerted. | code-reviewer I8, silent-failure I1. |
| D10 | Cache `invalidate.*` helpers explicitly named (`settingsGivebutter`, updated `adminScholarships`). No new `revalidatePath` outside the helper file. | code-reviewer C4. |
| D11 | Phase 1 step 4 split into 4a (Deno React Email render POC) + 4b (DI refactor gated on 4a). Fallback: pre-render HTML in producer with 256KB message-size budget. | code-reviewer I6. |
| D12 | RLS policies + `CHECK (tier IN ...)` on new tables; explicit `updated_at` set on upsert + trigger; FK constraint dropped before DROP COLUMN in 00272. | code-reviewer I1, I2, I9. |
| D13 | xstate deferred. Lifecycle is too simple; revisit on a future cross-domain orchestration. | Brainstorming evaluation. |
| D14 | Portal "Issue refund" button → Givebutter API (Use case B) deferred to a follow-up spec. Financial-impact behavior change deserves separate review. | Brainstorming explicit non-goal. |

## Related work

- PR #397 (Givebutter Zod quirks: numeric `fee_covered`, null `phone`) — merged. The webhook-activities sync (Section 7) is what would have surfaced those two members' failures automatically.
- Resend Contact Sync (memory) — same hub-and-spoke pattern (identifyFromDb → destinations). The Givebutter client follows the same "single typed client, structured errors, Zod-validated responses" shape.
- SES email pipeline — uses AWS SQS + Lambda. This work introduces Supabase Queues (pgmq) for Givebutter-related workloads. Different provider; same principle (decouple producer + consumer, retry semantics, DLQ).
