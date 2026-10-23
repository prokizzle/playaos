# Givebutter Direct API — Phase 3: Cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cut writes over to the Givebutter API as the source of truth. Rewrite scholarship CRUD to push to Givebutter, simplify the webhook discount block to verify via API, add the reconciliation crons + active queue consumer, flip "Retry All Failed" to enqueue, then drop the legacy `discount_codes` + `discounts_applied` tables.

**Architecture:** All scholarship lifecycle operations now read/write Givebutter via `GivebutterClient` and persist a snapshot locally. Webhook payment block calls `getDiscountCode` to confirm `used > 0` before flipping a scholarship — fixes the wrong-code mismatch the spec called out. Webhook-activity and transaction reconciliation crons enqueue work; the Edge consumer (previously idle) now dispatches to the extracted processors. Conditional `UPDATE … WHERE payment_status='succeeded'` makes refund handling race-safe.

**Tech Stack:** Same as Phases 1–2: Next.js 15 App Router, Supabase + pgmq, `GivebutterClient`, vitest.

**Spec:** [`docs/superpowers/specs/2026-06-03-givebutter-direct-api-integration-design.md`](../specs/2026-06-03-givebutter-direct-api-integration-design.md)

**Depends on:** Phase 1 + Phase 2 plans merged + deployed. `scholarships.givebutter_discount_code_id` populated for all non-expired rows. `SCHOLARSHIPS_MAINTENANCE_MODE` removed from Vercel.

---

## File structure

**Created:**
- `supabase/migrations/00272_drop_legacy_discount_tables.sql`
- `src/lib/givebutter/sync-webhook-activities.ts`
- `src/lib/givebutter/sync-webhook-activities.test.ts`
- `src/lib/givebutter/sync-transactions.ts`
- `src/lib/givebutter/sync-transactions.test.ts`
- `src/app/api/cron/givebutter-webhook-activities/route.ts`
- `src/app/api/cron/givebutter-transaction-reconciliation/route.ts`
- `docs/runbooks/givebutter-queue.md`

**Modified:**
- `src/lib/webhooks/givebutter.ts` — `nextDeps()` factory gains the `GivebutterClient` instance so the processors can be invoked with the new dep
- `src/lib/givebutter/processors/process-payment.ts` — accept `client` in Deps; implement API-verified discount flip; populate `webhook_logs.givebutter_activity_id` from envelope id
- `src/lib/givebutter/processors/process-ticket.ts` — populate `webhook_logs.givebutter_activity_id` from envelope id
- `src/lib/givebutter/processors/apply-refund.ts` — conditional UPDATE; add `client` to Deps; alert on scholarship revert
- `src/app/(portal)/admin/scholarships/actions.ts` — rewrite create/update/expire/delete/markUsed; add refresh action
- `src/app/(portal)/admin/scholarships/page-data.ts` — read new snapshot columns; drop `discount_codes` joins
- `src/app/(portal)/admin/scholarships/page.tsx` — show snapshot + add per-row refresh button
- `src/app/(portal)/admin/webhooks/actions.ts` — `retryAllFailed` enqueues instead of synchronously processing
- `src/lib/givebutter/processors/types.ts` — `ProcessorDeps` gains `client: GivebutterClient`
- `supabase/functions/givebutter-queue-consumer/index.ts` — dispatch to extracted processors (no longer idle)
- `vercel.ts` — add two cron entries

(`src/app/api/webhooks/givebutter/route.ts` does NOT change — signature verify + dispatch only; the `webhook_logs` insert lives in the processors.)

**Deleted:**
- `src/lib/services/scholarship-sync.ts`

---

## Task 1: Extend `ProcessorDeps` with `client`

**Files:**
- Modify: `src/lib/givebutter/processors/types.ts`

- [ ] **Step 1.1: Add the client field**

```ts
import type { GivebutterClient } from "@/lib/givebutter/client";

export interface ProcessorDeps {
  admin: SupabaseClient<Database>;
  client: GivebutterClient;   // NEW
  sendEmail: typeof sendEmail;
  sendPush: typeof sendPush;
  logInfo: (msg: string, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
  logError: (err: unknown, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
  logWarning: (msg: string, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
}
```

- [ ] **Step 1.2: Update the Next route-side `nextDeps()` to construct the client**

In `src/lib/webhooks/givebutter.ts`:

```ts
import { GivebutterClient } from "@/lib/givebutter/client";

function nextDeps() {
  return {
    admin: createServiceClient(),
    client: new GivebutterClient(),
    sendEmail,
    sendPush,
    logInfo,
    logError,
    logWarning,
  };
}
```

- [ ] **Step 1.3: Update each test that mocks `ProcessorDeps`** to include a `client` mock:

```ts
{
  admin: ...,
  client: { getDiscountCode: vi.fn(), updateDiscountCode: vi.fn(), /* etc per test */ } as unknown as GivebutterClient,
  ...
}
```

- [ ] **Step 1.4: Verify typecheck + tests**

Run: `npx tsc --noEmit -p tsconfig.json && pnpm vitest run`

- [ ] **Step 1.5: Commit**

```bash
git add src/lib/givebutter/processors/types.ts src/lib/webhooks/givebutter.ts src/lib/givebutter/processors/*.test.ts
git commit -m "feat(givebutter): processor deps gain GivebutterClient"
```

---

## Task 2: API-verified discount block in `processGivebutterPayment`

**Files:**
- Modify: `src/lib/givebutter/processors/process-payment.ts`
- Modify: `src/lib/givebutter/processors/process-payment.test.ts`

- [ ] **Step 2.1: Write failing test for the API-verified flip**

```ts
it("API-verifies discount: flips scholarship to used when GB shows used>0", async () => {
  const getDiscountCode = vi.fn().mockResolvedValue({
    id: 123, used: 1, active: false, code: "TEST", campaign_id: 42, type: "fixed", amount: 100, uses: 1,
    starts_at: null, expires_at: null, created_at: "x", updated_at: "x",
  });
  const updateMock = vi.fn(() => Promise.resolve({ error: null }));
  // ... build mockSupabase that returns a scholarship row with givebutter_discount_code_id=123 ...
  // ... assert `update` was called with { status: 'used', gb_used: 1, gb_active: false, ... }
});

it("logs warning when discount applied but scholarship.gb_used=0", async () => {
  const getDiscountCode = vi.fn().mockResolvedValue({ id: 123, used: 0, /* ... */ });
  const logWarning = vi.fn();
  // ... assert update was NOT called; logWarning was called with 'discountMismatch' action ...
});

it("logs warning when discount applied but no assigned scholarship for this member/year", async () => {
  // ... mock supabase returns no row ...
  // ... assert logWarning called with 'processGivebutterPayment.discount' action ...
});
```

- [ ] **Step 2.2: Run — verify failing**

Run: `pnpm vitest run src/lib/givebutter/processors/process-payment.test.ts -t 'API-verifies'`
Expected: FAIL.

- [ ] **Step 2.3: Implement the new block**

Replace the existing discount section in `processGivebutterPayment` (the part that does `totalDiscount > 0` logic) with:

```ts
const totalDiscount = computeTotalDiscount(lineItems);
if (totalDiscount > 0) {
  const { data: scholarship } = await admin
    .from("scholarships")
    .select("id, givebutter_discount_code_id, discount_amount")
    .eq("user_id", payer.id)
    .eq("year", currentYear)
    .eq("status", "assigned")
    .maybeSingle();

  if (!scholarship) {
    deps.logWarning("Discount on payment without matching assigned scholarship", {
      action: "processGivebutterPayment.discount",
      extra: { user_id: payer.id, year: currentYear, totalDiscount, transaction_id: payload.data.id },
    });
  } else if (!scholarship.givebutter_discount_code_id) {
    deps.logError(new Error("Scholarship missing givebutter_discount_code_id"), {
      action: "processGivebutterPayment.discount",
      extra: { scholarship_id: scholarship.id },
    });
  } else {
    let gbCode;
    try {
      gbCode = await deps.client.getDiscountCode(scholarship.givebutter_discount_code_id);
    } catch (err) {
      deps.logError(err, {
        action: "processGivebutterPayment.getDiscountCode",
        extra: { scholarship_id: scholarship.id, gb_code_id: scholarship.givebutter_discount_code_id },
      });
      // Don't abort the whole webhook; reconciliation will catch up later.
      gbCode = null;
    }

    if (gbCode && gbCode.used > 0) {
      const { error: updateError } = await admin.from("scholarships").update({
        status: "used",
        used_at: new Date().toISOString(),
        gb_used: gbCode.used,
        gb_active: gbCode.active,
        gb_last_synced_at: new Date().toISOString(),
      }).eq("id", scholarship.id);
      if (updateError) throw new Error(`Failed to mark scholarship used: ${updateError.message}`);
    } else if (gbCode) {
      deps.logWarning("Discount on payment but member's scholarship code shows used=0", {
        action: "processGivebutterPayment.discountMismatch",
        extra: { scholarship_id: scholarship.id, totalDiscount, transaction_id: payload.data.id },
      });
    }
  }
}
```

Remove the previous discount block entirely (the one that touched `discount_codes`, `discounts_applied`, `increment_discount_code_usage`).

- [ ] **Step 2.4: Run tests — verify pass**

Run: `pnpm vitest run src/lib/givebutter/processors/process-payment.test.ts`
Expected: PASS (existing tests + new).

- [ ] **Step 2.5: Commit**

```bash
git add src/lib/givebutter/processors/process-payment.ts src/lib/givebutter/processors/process-payment.test.ts
git commit -m "feat(givebutter): API-verified scholarship flip in webhook"
```

---

## Task 3: Conditional-UPDATE refund pattern in `applyRefundToPayment`

**Files:**
- Modify: `src/lib/givebutter/processors/apply-refund.ts`
- Modify: `src/lib/givebutter/processors/apply-refund.test.ts`

- [ ] **Step 3.1: Write failing test**

```ts
it("returns skipped:true when payment already refunded (conditional UPDATE returns 0 rows)", async () => {
  // mock admin.from('payments').update(...).eq(...).eq('payment_status','succeeded').select(...)
  // → returns { data: [], error: null }
  // → assert side effects (scholarship revert, notification) NOT called
  // → assert returns { skipped: true }
});

it("alerts admin when scholarship reverts from used to assigned after refund", async () => {
  // ... full refund happy path ...
  // ... assert logWarning called with 'applyRefundToPayment.scholarshipRevert' action ...
});
```

- [ ] **Step 3.2: Implement the conditional UPDATE**

Replace the early-skip read-then-write at the top of `applyRefundToPayment`:

```ts
// Atomic claim — UPDATE only fires if payment_status is currently 'succeeded'.
const { data: claimed, error: claimError } = await admin
  .from("payments")
  .update({ payment_status: "refunded", refunded_at: refundedAt })
  .eq("id", paymentId)
  .eq("payment_status", "succeeded")
  .select("id");

if (claimError) throw new Error(`Failed to claim refund on payment ${paymentId}: ${claimError.message}`);

if (!claimed || claimed.length === 0) {
  deps.logInfo(`Payment ${paymentId} already refunded, skipping`, { action: "applyRefundToPayment" });
  return { skipped: true };
}

// All side effects below ONLY run when we won the claim.
// ... dues_payments update ...
// ... bike rental revert ...
// ... scholarship revert ...
```

Within the scholarship revert section, add the alert:

```ts
if (revertedScholarship) {
  deps.logWarning("Scholarship reverted to assigned after refund — code in Givebutter still inactive", {
    action: "applyRefundToPayment.scholarshipRevert",
    extra: { scholarship_id: revertedScholarship.id, gb_code_id: revertedScholarship.givebutter_discount_code_id, payer_id: payer.id },
  });
}
```

Remove the old `discount_codes` reactivation block entirely.

- [ ] **Step 3.3: Run tests — verify pass**

Run: `pnpm vitest run src/lib/givebutter/processors/apply-refund.test.ts`
Expected: PASS.

- [ ] **Step 3.4: Commit**

```bash
git add src/lib/givebutter/processors/apply-refund.ts src/lib/givebutter/processors/apply-refund.test.ts
git commit -m "fix(givebutter): conditional UPDATE refund + scholarship revert alert"
```

---

## Task 4: Processors — populate `givebutter_activity_id`

**Files:**
- Modify: `src/lib/givebutter/processors/process-payment.ts`
- Modify: `src/lib/givebutter/processors/process-ticket.ts`

(`src/app/api/webhooks/givebutter/route.ts` does NOT change — the `webhook_logs` insert lives in the processors today and stays there. Route only verifies signature + dispatches.)

- [ ] **Step 4.1: Extract envelope id from raw payload**

Givebutter posts the envelope `{ id: 'd033e390-...', event: ..., data: ... }` (verified against captured payloads). The envelope `id` is Givebutter's webhook-activity id — same UUID returned by `GET /v1/webhooks/{id}/activities`. We surface it as `webhook_logs.givebutter_activity_id` so future activity-sync passes can dedupe robustly.

Update `processGivebutterPayment` and `processGivebutterTicket` to set this field when inserting `webhook_logs`:

In both processors, locate the `webhook_logs` INSERT and add the column:

```ts
const parsed = JSON.parse(rawPayload) as { id?: string };
const { data: log } = await admin
  .from("webhook_logs")
  .insert({
    provider: "givebutter",
    event_type: payload.event,
    payload: JSON.parse(rawPayload) as unknown as Json,
    processing_status: "pending",
    givebutter_activity_id: parsed.id ?? null,
  })
  .select("id")
  .single();
```

- [ ] **Step 4.2: Update tests** to assert the column is populated.

- [ ] **Step 4.3: Verify**

Run: `pnpm vitest run src/lib/givebutter/processors/`

- [ ] **Step 4.4: Commit**

```bash
git add src/lib/givebutter/processors/process-payment.ts src/lib/givebutter/processors/process-ticket.ts src/lib/givebutter/processors/*.test.ts
git commit -m "feat(webhooks): populate webhook_logs.givebutter_activity_id"
```

---

## Task 5: `syncFailedWebhookActivities` cron + impl

**Files:**
- Create: `src/lib/givebutter/sync-webhook-activities.ts`
- Create: `src/lib/givebutter/sync-webhook-activities.test.ts`
- Create: `src/app/api/cron/givebutter-webhook-activities/route.ts`

- [ ] **Step 5.1: Write failing test**

```ts
import { describe, expect, it, vi } from "vitest";
import { syncFailedWebhookActivities } from "./sync-webhook-activities";

vi.mock("./client", () => ({
  GivebutterClient: vi.fn(() => ({
    listWebhookActivities: vi.fn().mockResolvedValue({
      data: [
        { id: "act-1", webhook_id: "wh", status: "failed", status_description: "Failed",
          event: "transaction.succeeded", url: "x",
          payload: { id: "env-1", event: "transaction.succeeded", data: { id: "tx-1" } },
          response: { error: "Invalid payload" },
          created_at: "2026-06-03T22:00:00+00:00", updated_at: "2026-06-03T22:00:00+00:00",
        },
      ],
      meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
    }),
  })),
}));

const mockChain = (data: unknown, error: unknown = null) => {
  const obj: Record<string, unknown> = {};
  const self = Object.assign(Promise.resolve({ data, error }), {
    select: vi.fn(() => self),
    eq: vi.fn(() => self),
    filter: vi.fn(() => self),
    order: vi.fn(() => self),
    limit: vi.fn(() => Promise.resolve({ data, error })),
    insert: vi.fn(() => Promise.resolve({ error: null })),
    maybeSingle: vi.fn(() => Promise.resolve({ data, error })),
  });
  // biome-ignore lint/suspicious/noExplicitAny: chain
  return self as any;
};

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          select: vi.fn(() => mockChain([{ created_at: "2026-06-01T00:00:00+00:00" }])),
          insert: vi.fn(() => Promise.resolve({ error: null })),
        };
      }
      return mockChain([]);
    }),
  })),
}));

describe("syncFailedWebhookActivities", () => {
  it("inserts new failed activity into webhook_logs", async () => {
    vi.stubEnv("GIVEBUTTER_WEBHOOK_ID", "wh");
    const result = await syncFailedWebhookActivities();
    expect(result.inserted).toBeGreaterThanOrEqual(1);
  });
});
```

- [ ] **Step 5.2: Implement**

```ts
// src/lib/givebutter/sync-webhook-activities.ts
import { logError, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import { GivebutterClient } from "./client";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_RUN_DAYS = 7;

export async function syncFailedWebhookActivities(): Promise<{
  scanned: number;
  inserted: number;
  skipped: number;
}> {
  const webhookId = process.env.GIVEBUTTER_WEBHOOK_ID;
  if (!webhookId) throw new Error("GIVEBUTTER_WEBHOOK_ID not configured");

  const client = new GivebutterClient();
  const admin = createServiceClient();

  // Watermark: newest local webhook_logs.created_at minus 24h overlap.
  const { data: newest } = await admin
    .from("webhook_logs")
    .select("created_at")
    .eq("provider", "givebutter")
    .order("created_at", { ascending: false })
    .limit(1);
  const watermark =
    newest && newest.length > 0
      ? new Date(new Date(newest[0].created_at).getTime() - ONE_DAY_MS)
      : new Date(Date.now() - FIRST_RUN_DAYS * 24 * 60 * 60 * 1000);

  let scanned = 0;
  let inserted = 0;
  let skipped = 0;

  for (let page = 1; ; page++) {
    const { data, meta } = await client.listWebhookActivities(webhookId, { status: "failed", page });
    scanned += data.length;

    for (const act of data) {
      // Givebutter's activity list isn't guaranteed strictly newest-first across
      // pages. Skip individual stale entries with `continue` instead of bailing
      // out of the whole sync — otherwise newer activities on the same or later
      // pages get silently missed.
      if (new Date(act.created_at) < watermark) { skipped++; continue; }

      // Primary dedupe: by activity id.
      // biome-ignore lint/suspicious/noExplicitAny: new column not in types yet
      const { data: existingByActivity } = await (admin as any)
        .from("webhook_logs")
        .select("id")
        .eq("givebutter_activity_id", act.id)
        .limit(1);
      if (existingByActivity && existingByActivity.length > 0) { skipped++; continue; }

      // Secondary dedupe: by payload data.id.
      const dataId = (() => {
        if (act.payload && typeof act.payload === "object" && "data" in act.payload) {
          const d = (act.payload as { data?: { id?: unknown } }).data;
          if (d && typeof d === "object" && "id" in d) return String(d.id);
        }
        return null;
      })();

      if (dataId) {
        const { data: existing } = await admin
          .from("webhook_logs")
          .select("id")
          .eq("provider", "givebutter")
          .eq("event_type", act.event)
          .filter("payload->data->>id", "eq", dataId)
          .limit(1);
        if (existing && existing.length > 0) { skipped++; continue; }
      } else {
        logWarning("Givebutter activity payload missing data.id", {
          action: "syncFailedWebhookActivities",
          extra: { activity_id: act.id, tag: "gb.activity.unknown_event_shape" },
        });
      }

      // biome-ignore lint/suspicious/noExplicitAny: new column
      const { error: insertError } = await (admin as any).from("webhook_logs").insert({
        provider: "givebutter",
        event_type: act.event,
        payload: act.payload as Json,
        processing_status: "failed",
        givebutter_activity_id: act.id,
        error_message: `Pulled from Givebutter activity ${act.id}. Response: ${JSON.stringify(act.response).slice(0, 500)}`,
        created_at: act.created_at,
        processed_at: new Date().toISOString(),
      });
      if (insertError) {
        logError(insertError, { action: "syncFailedWebhookActivities", extra: { activity_id: act.id } });
        continue;
      }
      inserted++;
    }

    if (meta.current_page >= meta.last_page) break;
  }

  return { scanned, inserted, skipped };
}
```

- [ ] **Step 5.3: Write cron route**

```ts
// src/app/api/cron/givebutter-webhook-activities/route.ts
import { type NextRequest, NextResponse } from "next/server";
import { logError, logInfo } from "@/lib/errors/logger";
import { syncFailedWebhookActivities } from "@/lib/givebutter/sync-webhook-activities";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncFailedWebhookActivities();
    if (result.inserted > 0) {
      logInfo(`Inserted ${result.inserted} failed Givebutter webhook activities; admin retry required`, {
        action: "cron:givebutterWebhookActivities",
        extra: result,
      });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutterWebhookActivities" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
```

- [ ] **Step 5.4: Add cron entry in `vercel.ts`**

```ts
{ path: "/api/cron/givebutter-webhook-activities", schedule: "*/15 * * * *" },
```

- [ ] **Step 5.5: Run tests + commit**

```bash
pnpm vitest run src/lib/givebutter/sync-webhook-activities.test.ts
git add src/lib/givebutter/sync-webhook-activities.ts src/lib/givebutter/sync-webhook-activities.test.ts src/app/api/cron/givebutter-webhook-activities/ vercel.ts
git commit -m "feat(givebutter): webhook-activity sync cron (every 15 min)"
```

---

## Task 6: `syncTransactionReconciliation` + cron

**Files:**
- Create: `src/lib/givebutter/sync-transactions.ts`
- Create: `src/lib/givebutter/sync-transactions.test.ts`
- Create: `src/app/api/cron/givebutter-transaction-reconciliation/route.ts`

- [ ] **Step 6.1: Write failing test**

```ts
import { describe, expect, it, vi } from "vitest";
import { syncTransactionReconciliation } from "./sync-transactions";

vi.mock("./client", () => ({
  GivebutterClient: vi.fn(() => ({
    listTransactions: vi.fn().mockResolvedValue({
      data: [
        // Refunded transaction matching a local 'succeeded' payment
        { id: "tx-refunded", status: "succeeded", amount: 100, email: "x", first_name: "X", last_name: "Y",
          payment_method: "card", created_at: "x", updated_at: "x",
          transactions: [{ id: "inner", amount: 100, refunded: true, refunded_at: "2026-06-04T00:00:00Z", line_items: [] }],
        },
        // Missing local payment
        { id: "tx-missing", status: "succeeded", amount: 50, email: "y", first_name: "A", last_name: "B",
          payment_method: "card", created_at: "x", updated_at: "x",
          transactions: [{ id: "inner-2", amount: 50, refunded: false, line_items: [] }],
        },
      ],
      meta: { current_page: 1, last_page: 1, per_page: 20, total: 2 },
    }),
  })),
}));

// ... mock supabase client with payments table behavior + rpc ...
// Expected behavior:
// - tx-refunded → enqueues pgmq.send for gb_refund_apply
// - tx-missing → upserts row in transaction_reconciliation_skipped + Sentry alert

describe("syncTransactionReconciliation", () => {
  it("enqueues refund + records missing payment", async () => {
    const result = await syncTransactionReconciliation();
    expect(result.refundsEnqueued).toBe(1);
    expect(result.missingPayments).toBe(1);
  });
});
```

- [ ] **Step 6.2: Implement**

```ts
// src/lib/givebutter/sync-transactions.ts
import { logError, logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import { GivebutterClient } from "./client";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_RUN_DAYS = 7;

export async function syncTransactionReconciliation(): Promise<{
  scanned: number;
  refundsEnqueued: number;
  missingPayments: number;
}> {
  const client = new GivebutterClient();
  const admin = createServiceClient();

  // Watermark on payments.updated_at minus 24h overlap.
  const { data: newest } = await admin
    .from("payments")
    .select("updated_at")
    .order("updated_at", { ascending: false })
    .limit(1);
  const watermark =
    newest && newest.length > 0
      ? new Date(new Date(newest[0].updated_at).getTime() - ONE_DAY_MS)
      : new Date(Date.now() - FIRST_RUN_DAYS * 24 * 60 * 60 * 1000);

  let scanned = 0;
  let refundsEnqueued = 0;
  let missingPayments = 0;

  for (let page = 1; ; page++) {
    const { data, meta } = await client.listTransactions({ page, updatedSince: watermark.toISOString() });
    scanned += data.length;

    for (const tx of data) {
      const { data: payments } = await admin
        .from("payments")
        .select("id, payment_status")
        .eq("givebutter_transaction_id", tx.id);

      if (!payments || payments.length === 0) {
        // Record gap; dedupe via PK upsert
        // biome-ignore lint/suspicious/noExplicitAny: new table
        const { error: upsertError } = await (admin as any).from("transaction_reconciliation_skipped").upsert(
          {
            transaction_id: tx.id,
            reason: "no_local_payment_row",
            last_seen_at: new Date().toISOString(),
            alert_sent: true,
          },
          { onConflict: "transaction_id" },
        );
        if (upsertError) {
          logError(upsertError, { action: "syncTransactionReconciliation", extra: { transaction_id: tx.id } });
          continue;
        }
        missingPayments++;
        continue;
      }

      const inner = tx.transactions?.[0];
      if (!inner) continue;
      if (inner.refunded === true && payments.some((p) => p.payment_status === "succeeded")) {
        // biome-ignore lint/suspicious/noExplicitAny: pgmq.send not in types
        const { error: sendError } = await (admin.schema("pgmq") as any).rpc("send", {
          queue_name: "gb_refund_apply",
          message: { transaction_id: tx.id, refunded_at: inner.refunded_at, amount: inner.amount },
        });
        if (sendError) {
          logError(sendError, { action: "syncTransactionReconciliation", extra: { transaction_id: tx.id } });
          continue;
        }
        refundsEnqueued++;
      }
    }

    if (meta.current_page >= meta.last_page) break;
  }

  logInfo(`syncTransactionReconciliation complete`, {
    action: "syncTransactionReconciliation",
    extra: { scanned, refundsEnqueued, missingPayments },
  });
  return { scanned, refundsEnqueued, missingPayments };
}
```

- [ ] **Step 6.3: Write cron route**

```ts
import { type NextRequest, NextResponse } from "next/server";
import { logError } from "@/lib/errors/logger";
import { syncTransactionReconciliation } from "@/lib/givebutter/sync-transactions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncTransactionReconciliation();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutterTransactionReconciliation" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
```

- [ ] **Step 6.4: Add cron entry**

In `vercel.ts`:

```ts
{ path: "/api/cron/givebutter-transaction-reconciliation", schedule: "0 * * * *" },
```

- [ ] **Step 6.5: Run + commit**

```bash
pnpm vitest run src/lib/givebutter/sync-transactions.test.ts
git add src/lib/givebutter/sync-transactions.ts src/lib/givebutter/sync-transactions.test.ts src/app/api/cron/givebutter-transaction-reconciliation/ vercel.ts
git commit -m "feat(givebutter): hourly transaction reconciliation cron"
```

---

## Task 7: Scholarship CRUD rewrite — `createScholarship` + `markScholarshipExpired`

**Files:**
- Modify: `src/app/(portal)/admin/scholarships/actions.ts`
- Modify: `src/app/(portal)/admin/scholarships/actions.test.ts`

- [ ] **Step 7.1: Write failing tests for the new `createScholarship`**

```ts
it("createScholarship POSTs to Givebutter then inserts local row with the returned id", async () => {
  const createDiscountCode = vi.fn().mockResolvedValue({
    id: 9001, code: "TEST", active: true, used: 0, campaign_id: 42, amount: 100, uses: 1, type: "fixed",
    starts_at: null, expires_at: null, created_at: "x", updated_at: "x",
  });
  // ... mock listDiscountCodes returns empty for pre-flight ...
  // ... mock supabase upsert active_tier returns campaign 42, item 100 ...
  // ... assert local scholarships.insert called with givebutter_discount_code_id=9001
});

it("createScholarship rolls back via DELETE when local INSERT fails", async () => {
  const createDiscountCode = vi.fn().mockResolvedValue({ id: 9002 /* ... */ });
  const deleteDiscountCode = vi.fn();
  // ... mock supabase insert returns error ...
  // ... assert deleteDiscountCode(9002) called ...
});

it("createScholarship enqueues orphan cleanup when rollback DELETE also fails", async () => {
  // ... mock both insert and deleteDiscountCode failing ...
  // ... assert pgmq.send called with queue=gb_orphan_code_cleanup, message containing gb_code_id=9002 ...
});
```

- [ ] **Step 7.2: Implement `createScholarship`**

```ts
export async function createScholarship(input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      requireNotInMaintenanceMode();
      await requireAuth();
      await requireScholarshipRole();
      const admin = createServiceClient();
      const client = new GivebutterClient();

      const year = input.year ?? new Date().getFullYear();
      const code = input.promoCode.toUpperCase();

      // 1. Resolve active Base Dues tier.
      // biome-ignore lint/suspicious/noExplicitAny: new table
      const { data: tier, error: tierError } = await (admin as any)
        .from("givebutter_active_tier")
        .select("campaign_id, item_id")
        .eq("tier", "base_dues")
        .maybeSingle();
      if (tierError || !tier) throw new ConflictError("Base Dues campaign not configured. Run catalog sync + tier picker.");

      // 2. Validate cached campaign status.
      // biome-ignore lint/suspicious/noExplicitAny: new table
      const { data: campaignRow } = await (admin as any)
        .from("givebutter_campaigns")
        .select("status")
        .eq("id", tier.campaign_id)
        .maybeSingle();
      if (!campaignRow || campaignRow.status !== "active") {
        throw new ConflictError("Active Base Dues campaign is archived; re-run catalog sync + tier picker");
      }

      // 3. Pre-flight existence check — walk ALL pages, not just page 1.
      // A single-page check misses collisions when the campaign has >20 codes,
      // which would surface as a 422 from the POST below and force the
      // compensating-DELETE/orphan-cleanup path. Cheap to walk: a campaign
      // with hundreds of codes is still a handful of small pages.
      let collision: { id: number; code: string } | undefined;
      for (let page = 1; ; page++) {
        const list = await client.listDiscountCodes(tier.campaign_id, { page });
        collision = list.data.find((c) => c.code.toUpperCase() === code);
        if (collision) break;
        if (list.meta.current_page >= list.meta.last_page) break;
      }
      if (collision) throw new ConflictError(`Promo code "${code}" already exists in Givebutter`);

      // 4. POST to Givebutter.
      let gbCode;
      try {
        gbCode = await client.createDiscountCode(tier.campaign_id, {
          code,
          type: "fixed",
          amount: input.discountAmount,
          uses: 1,
          items: [tier.item_id],
          all_items: false,
          active: true,
        });
      } catch (err) {
        if (err instanceof GivebutterApiError && err.status === 422) {
          throw new ConflictError(`Promo code "${code}" already exists in Givebutter`);
        }
        throw err;
      }

      // 5. Insert local row; on failure, rollback the Givebutter create.
      const insertResult = await admin.from("scholarships").insert({
        user_id: input.userId,
        promo_code: code,
        discount_amount: input.discountAmount,
        givebutter_discount_code_id: gbCode.id,
        gb_active: gbCode.active,
        gb_used: gbCode.used,
        gb_last_synced_at: new Date().toISOString(),
        reason: input.reason ?? null,
        year,
        status: "assigned",
      }).select().single();

      if (insertResult.error) {
        try {
          await client.deleteDiscountCode(gbCode.id);
        } catch (deleteErr) {
          // Compensating DELETE itself failed → enqueue retry, alert.
          try {
            // biome-ignore lint/suspicious/noExplicitAny: pgmq
            await (admin.schema("pgmq") as any).rpc("send", {
              queue_name: "gb_orphan_code_cleanup",
              message: { gb_code_id: gbCode.id, attempted_at: new Date().toISOString() },
            });
          } catch (enqueueErr) {
            logError(enqueueErr, {
              action: "createScholarship.enqueueOrphanCleanup",
              extra: { orphan_gb_code_id: gbCode.id, level: "critical" },
            });
          }
          logError(deleteErr, {
            action: "createScholarship.rollbackDelete",
            extra: { orphan_gb_code_id: gbCode.id },
          });
        }
        throw new Error(insertResult.error.message);
      }

      invalidate.adminScholarships();
      track(input.userId, EVENTS.SCHOLARSHIP_CREATED, { promoCode: code, discountAmount: input.discountAmount });
      return insertResult.data;
    },
    { action: "createScholarship" },
  );
}
```

- [ ] **Step 7.3: Implement `markScholarshipExpired`**

```ts
export async function markScholarshipExpired(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;
  if (isScholarshipsInMaintenanceMode()) {
    redirect(`/admin/scholarships?error=${encodeURIComponent("Scholarships are temporarily read-only.")}`);
  }

  const admin = createServiceClient();
  const client = new GivebutterClient();

  // 1. Fetch scholarship.
  const { data: scholarship, error: fetchError } = await admin
    .from("scholarships")
    .select("id, status, givebutter_discount_code_id")
    .eq("id", scholarshipId)
    .single();
  if (fetchError || !scholarship) { logError(fetchError, { action: "markScholarshipExpired" }); return; }

  assertValidScholarshipTransition(scholarship.status as ScholarshipStatus, "expired");

  // 2. REMOTE-FIRST: PATCH active=false in Givebutter.
  let gbCode;
  if (scholarship.givebutter_discount_code_id) {
    try {
      gbCode = await client.updateDiscountCode(scholarship.givebutter_discount_code_id, { active: false });
    } catch (err) {
      logError(err, { action: "markScholarshipExpired.updateDiscountCode", extra: { scholarship_id: scholarshipId } });
      redirect(`/admin/scholarships?error=${encodeURIComponent("Failed to deactivate code in Givebutter; try again.")}`);
    }
  }

  // 3. LOCAL: only after API success.
  const { error: updateError } = await admin
    .from("scholarships")
    .update({
      status: "expired",
      gb_active: gbCode?.active ?? false,
      gb_used: gbCode?.used,
      gb_last_synced_at: new Date().toISOString(),
    })
    .eq("id", scholarshipId);
  if (updateError) {
    logError(updateError, { action: "markScholarshipExpired.localUpdate" });
    return;
  }

  invalidate.adminScholarships();
}
```

- [ ] **Step 7.4: Run tests + commit**

```bash
pnpm vitest run src/app/\(portal\)/admin/scholarships/actions.test.ts
git add src/app/\(portal\)/admin/scholarships/
git commit -m "feat(scholarships): create + expire push to Givebutter (remote-first)"
```

---

## Task 8: Scholarship CRUD — `updateScholarshipStatus`, `markScholarshipUsed`, `deleteScholarship`, `refreshScholarshipFromGivebutter`

**Files:**
- Modify: `src/app/(portal)/admin/scholarships/actions.ts`
- Modify: `src/app/(portal)/admin/scholarships/actions.test.ts`

- [ ] **Step 8.1: Implement `updateScholarshipStatus`**

Rewrites the existing function. New `assigned` reactivation path:

```ts
if (status === "assigned" && existing.givebutter_discount_code_id) {
  // Remote-first.
  await client.updateDiscountCode(existing.givebutter_discount_code_id, { active: true });
}
// ... local update ...
// Snapshot refresh on success.
```

Drop all `discount_codes` mutations + `scholarship-sync` calls.

- [ ] **Step 8.2: Implement `markScholarshipUsed`**

```ts
export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;
  if (isScholarshipsInMaintenanceMode()) {
    redirect(`/admin/scholarships?error=${encodeURIComponent("Scholarships are temporarily read-only.")}`);
  }

  const typedSupabase = createServiceClient();
  const client = new GivebutterClient();
  const { data: scholarship } = await typedSupabase
    .from("scholarships")
    .select("id, user_id, year, status, givebutter_discount_code_id")
    .eq("id", scholarshipId)
    .single();
  if (!scholarship) return;

  assertValidScholarshipTransition(scholarship.status as ScholarshipStatus, "used");

  // Succeeded payment gate (unchanged).
  let userHasSucceededPayment = false;
  let paymentLookupFailed = false;
  try {
    userHasSucceededPayment = await hasSucceededPayment(typedSupabase, scholarship.user_id);
  } catch (err) {
    logError(err, { action: "markScholarshipUsed.hasSucceededPayment", extra: { scholarshipId } });
    paymentLookupFailed = true;
  }
  if (paymentLookupFailed) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(PAYMENT_LOOKUP_DEGRADED_MESSAGE)}`);
  }
  if (!userHasSucceededPayment) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(NO_SUCCEEDED_PAYMENT_MESSAGE)}`);
  }

  // Authoritative snapshot via getDiscountCode (hard-fail on API error).
  if (!scholarship.givebutter_discount_code_id) {
    redirect(`/admin/scholarships?error=${encodeURIComponent("Scholarship has no Givebutter code linked.")}`);
  }
  let gbCode;
  try {
    gbCode = await client.getDiscountCode(scholarship.givebutter_discount_code_id);
  } catch (err) {
    logError(err, { action: "markScholarshipUsed.getDiscountCode" });
    redirect(`/admin/scholarships?error=${encodeURIComponent("Failed to verify code state in Givebutter; try again.")}`);
  }

  const { error } = await typedSupabase
    .from("scholarships")
    .update({
      status: "used",
      used_at: new Date().toISOString(),
      gb_used: gbCode.used,
      gb_active: gbCode.active,
      gb_last_synced_at: new Date().toISOString(),
    })
    .eq("id", scholarshipId);
  if (error) { logError(error, { action: "markScholarshipUsed.update" }); return; }

  invalidate.adminScholarships();
}
```

- [ ] **Step 8.3: Implement `deleteScholarship`**

```ts
export async function deleteScholarship(scholarshipId: string) {
  return withErrorHandling(
    async () => {
      requireNotInMaintenanceMode();
      await requireAuth();
      await requireScholarshipRole();
      const admin = createServiceClient();
      const client = new GivebutterClient();

      const { data: scholarship, error: fetchError } = await admin
        .from("scholarships")
        .select("id, givebutter_discount_code_id")
        .eq("id", scholarshipId)
        .single();
      if (fetchError || !scholarship) throw new Error("Scholarship not found");

      // REMOTE-FIRST.
      if (scholarship.givebutter_discount_code_id) {
        try {
          await client.deleteDiscountCode(scholarship.givebutter_discount_code_id);
        } catch (err) {
          if (err instanceof GivebutterApiError && err.status === 404) {
            // Already gone in Givebutter; continue with local delete.
          } else {
            throw err;
          }
        }
      }

      const { error: deleteError } = await admin.from("scholarships").delete().eq("id", scholarshipId);
      if (deleteError) throw new Error(deleteError.message);

      invalidate.adminScholarships();
    },
    { action: "deleteScholarship" },
  );
}
```

- [ ] **Step 8.4: Implement `refreshScholarshipFromGivebutter`**

```ts
export async function refreshScholarshipFromGivebutter(scholarshipId: string): Promise<Result<{ gb_active: boolean; gb_used: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const admin = createServiceClient();
      const client = new GivebutterClient();

      const { data: scholarship } = await admin
        .from("scholarships")
        .select("id, givebutter_discount_code_id")
        .eq("id", scholarshipId)
        .single();
      if (!scholarship?.givebutter_discount_code_id) {
        throw new ConflictError("No Givebutter code linked to this scholarship");
      }

      const gbCode = await client.getDiscountCode(scholarship.givebutter_discount_code_id);

      const { error: updateError } = await admin
        .from("scholarships")
        .update({
          gb_active: gbCode.active,
          gb_used: gbCode.used,
          gb_last_synced_at: new Date().toISOString(),
        })
        .eq("id", scholarshipId);
      if (updateError) throw new Error(updateError.message);

      invalidate.adminScholarships();
      return { gb_active: gbCode.active, gb_used: gbCode.used };
    },
    { action: "refreshScholarshipFromGivebutter" },
  );
}
```

- [ ] **Step 8.5: Delete the imports of removed helpers**

Remove `deactivateDiscountCode`, `reactivateDiscountCode`, `syncDiscountCodeUsage` imports. Remove all references.

- [ ] **Step 8.6: Run tests + commit**

```bash
pnpm vitest run src/app/\(portal\)/admin/scholarships/actions.test.ts
git add src/app/\(portal\)/admin/scholarships/actions.ts src/app/\(portal\)/admin/scholarships/actions.test.ts
git commit -m "feat(scholarships): update/used/delete/refresh push to Givebutter"
```

---

## Task 9: Per-row "Refresh from Givebutter" UI button

**Files:**
- Modify: `src/app/(portal)/admin/scholarships/page.tsx` (or wherever the list renders)

- [ ] **Step 9.1: Add the button next to each scholarship row**

The current page renders scholarships in a list/table. For each row, add a button that calls `refreshScholarshipFromGivebutter(scholarship.id)` via a client component, similar to the existing form actions. Show inline message on success/error.

(Implementation mirrors `SyncButton` from Phase 1. Create `src/app/(portal)/admin/scholarships/refresh-button.tsx`.)

- [ ] **Step 9.2: Test the UX locally.**

- [ ] **Step 9.3: Commit**

```bash
git add "src/app/(portal)/admin/scholarships/"
git commit -m "feat(scholarships): per-row refresh button"
```

---

## Task 10: `retryAllFailed` → enqueue

**Files:**
- Modify: `src/app/(portal)/admin/webhooks/actions.ts`
- Modify: any existing test for `retryAllFailed`

- [ ] **Step 10.1: Replace sequential processing with enqueue**

```ts
export async function retryAllFailed(): Promise<Result<{ queued: number }>> {
  return withErrorHandling(
    async () => {
      const admin = await requireAdmin();

      const { data: failedLogs, error } = await admin
        .from("webhook_logs")
        .select("id")
        .eq("processing_status", "failed");
      if (error) throw new Error(`Failed to fetch failed webhooks: ${error.message}`);

      let queued = 0;
      for (const log of failedLogs ?? []) {
        // biome-ignore lint/suspicious/noExplicitAny: pgmq
        const { error: sendError } = await (admin.schema("pgmq") as any).rpc("send", {
          queue_name: "gb_webhook_replay",
          message: { webhook_log_id: log.id },
        });
        if (sendError) {
          logError(sendError, { action: "retryAllFailed.enqueue", extra: { webhook_log_id: log.id } });
          continue;
        }
        queued++;
      }

      invalidate.adminWebhooks();
      return { queued };
    },
    { action: "retryAllFailed" },
  );
}
```

Existing `retryWebhook(id)` (single retry) can stay synchronous, since it's a single-row operation.

- [ ] **Step 10.2: Update UI feedback** — the existing "Retry All Failed" button surfaces `result.data.queued` as "Queued N for replay".

- [ ] **Step 10.3: Run + commit**

```bash
pnpm vitest run src/app/\(portal\)/admin/webhooks/
git add src/app/\(portal\)/admin/webhooks/
git commit -m "feat(webhooks): retryAllFailed enqueues to pgmq"
```

---

## Task 11: Edge Function consumer — dispatch to processors

**Files:**
- Modify: `supabase/functions/givebutter-queue-consumer/index.ts`

- [ ] **Step 11.1: Implement message dispatch**

Replace the `processMessage` stub from Phase 1 with real dispatch logic. The consumer needs to:
1. Read message body.
2. For `gb_webhook_replay`: fetch `webhook_logs` row by id, dispatch to `processGivebutterPayment` or `processGivebutterTicket` based on `event_type`.
3. For `gb_refund_apply`: fetch all `payments` for `transaction_id`, dispatch each to `applyRefundToPayment`.
4. For `gb_orphan_code_cleanup`: call `client.deleteDiscountCode(gb_code_id)`.

Implementation note: import the extracted processors into the Edge Function. Build a `ProcessorDeps` instance using Deno-compatible imports (Resend Deno SDK for sendEmail; `fetch` for Expo push; `console.log/error/warn` for logger).

```ts
import { processGivebutterPayment } from "../../../src/lib/givebutter/processors/process-payment.ts";
import { processGivebutterTicket } from "../../../src/lib/givebutter/processors/process-ticket.ts";
import { applyRefundToPayment } from "../../../src/lib/givebutter/processors/apply-refund.ts";
```

If the Deno render POC (Phase 1 Task 15) showed React Email templates DON'T render, use the fallback: producers pre-render HTML and pass it in the message body. In that case, the consumer's `sendEmail` becomes a thin wrapper that ships the pre-rendered HTML straight to Resend.

Each queue gets:
- Transient errors → don't delete, let visibility expire (auto-retry). Track `read_ct`.
- Permanent errors (4xx validation) → archive immediately. `pgmq.archive(queue, msg_id)` + console.error → Sentry forwarder.
- Success → `pgmq.delete(queue, msg_id)`.

Cap retries: 8 transient, 3 permanent. Track per-message via `read_ct`.

- [ ] **Step 11.2: Deploy + smoke test**

```bash
supabase functions deploy givebutter-queue-consumer
```

Enqueue a test message via the admin "Retry All Failed" button against a known-failed `webhook_logs` row. Verify the Edge Function picks it up and processes successfully.

- [ ] **Step 11.3: Commit**

```bash
git add supabase/functions/givebutter-queue-consumer/
git commit -m "feat(givebutter): Edge consumer dispatches to extracted processors"
```

---

## Task 12: Drop legacy tables — migration 00272

**Files:**
- Create: `supabase/migrations/00272_drop_legacy_discount_tables.sql`

- [ ] **Step 12.1: Take a snapshot dump BEFORE merging the PR**

```bash
pg_dump "$DATABASE_URL_PROD" -t discount_codes -t discounts_applied > pre-drop-$(date +%Y%m%d).sql
```

Store the dump in a private retention location (1Password attachment or private repo). DO NOT commit to public repo.

- [ ] **Step 12.2: Write the migration**

```sql
-- 00272_drop_legacy_discount_tables.sql
DROP TABLE IF EXISTS discounts_applied;

ALTER TABLE scholarships DROP CONSTRAINT IF EXISTS scholarships_discount_code_id_fkey;
ALTER TABLE scholarships DROP COLUMN IF EXISTS discount_code_id;

DROP TABLE IF EXISTS discount_codes;
DROP FUNCTION IF EXISTS increment_discount_code_usage(uuid);
```

- [ ] **Step 12.3: Apply locally + regen types**

```bash
supabase db push --local
pnpm db:types
```

- [ ] **Step 12.4: Delete `scholarship-sync.ts`**

```bash
rm src/lib/services/scholarship-sync.ts
```

Verify no remaining imports:

```bash
grep -rn 'scholarship-sync' src/ 2>/dev/null
```

Expected: zero results.

- [ ] **Step 12.5: Remove any remaining `discount_codes`/`discounts_applied` references**

Search and remove from:
- `src/app/(portal)/admin/scholarships/page-data.ts`
- `src/lib/cache/invalidate.ts` (if any)
- type imports

- [ ] **Step 12.6: Run full test suite**

```bash
pnpm vitest run && npx tsc --noEmit -p tsconfig.json && npx biome check
```

Expected: all green.

- [ ] **Step 12.7: Commit**

```bash
git add supabase/migrations/00272_drop_legacy_discount_tables.sql src/types/database.ts
git rm src/lib/services/scholarship-sync.ts
git add -A
git commit -m "chore(givebutter): drop discount_codes, discounts_applied, RPC, sync helper"
```

---

## Task 13: Queue operational runbook

**Files:**
- Create: `docs/runbooks/givebutter-queue.md`

- [ ] **Step 13.1: Write the runbook**

```markdown
# Givebutter Queue Runbook

## Queues

- `gb_webhook_replay` — webhook payloads pending replay (admin or activity sync produced)
- `gb_refund_apply` — refunds detected by reconciliation cron
- `gb_orphan_code_cleanup` — Givebutter discount codes orphaned by create-rollback failures

## Inspect

```sql
-- live queue depth
SELECT count(*) FROM pgmq.q_gb_webhook_replay;
SELECT count(*) FROM pgmq.q_gb_refund_apply;
SELECT count(*) FROM pgmq.q_gb_orphan_code_cleanup;

-- recent archived (failures)
SELECT * FROM pgmq.a_gb_webhook_replay ORDER BY archived_at DESC LIMIT 50;

-- in-flight messages with high read_ct
SELECT msg_id, read_ct, enqueued_at, message
FROM pgmq.q_gb_webhook_replay
WHERE read_ct > 3 ORDER BY read_ct DESC;
```

## Redrive from archive (after fix)

```sql
SELECT pgmq.send('gb_webhook_replay', body)
FROM pgmq.a_gb_webhook_replay
WHERE archived_at >= '2026-06-04T00:00:00Z';
```

## Purge stuck (last resort)

```sql
DELETE FROM pgmq.q_gb_webhook_replay WHERE read_ct >= 10;
```

## Common failures

- "Webhook log not found" → producer enqueued a `webhook_log_id` that has since been deleted. Archive the message; investigate why the log was deleted.
- 429 from Givebutter on `gb_refund_apply` consumer → transient; will auto-retry. If sustained > 30 min, raise via Sentry alert; consider pausing the reconciliation cron.
- Repeated 4xx on a message → permanent; will archive after 3 attempts. Inspect archive table for the payload.

## Sentry alerts

- `gb.queue.archive` — message archived after retry budget exhausted.
- `gb.queue.activity.unknown_event_shape` — Givebutter shipped a new payload shape we don't recognize.
- `gb.scholarship.revert_after_refund` — scholarship reverted to assigned; admin must decide whether to reactivate the Givebutter code.

## Comparing to email pipeline

The SES email pipeline uses AWS SQS + Lambda. See `CLAUDE.md` for redrive commands there. The two queue systems are intentionally separate:
- AWS owns email delivery (SES) → SQS+Lambda colocated.
- Supabase owns Givebutter sync state → pgmq + Edge Function colocated.
```

- [ ] **Step 13.2: Commit**

```bash
git add docs/runbooks/givebutter-queue.md
git commit -m "docs: Givebutter queue operational runbook"
```

---

## Task 14: Final integration smoke + PR

- [ ] **Step 14.1: Full local checks**

```bash
pnpm vitest run && npx tsc --noEmit -p tsconfig.json && npx biome check
```

- [ ] **Step 14.2: Manual smoke checklist** (run against Vercel preview)

- [ ] Create a test scholarship via `/admin/scholarships` form. Confirm code appears in Givebutter UI (manual visual check on the Givebutter dashboard).
- [ ] Expire the test scholarship. Confirm `active=false` in Givebutter.
- [ ] Reactivate (`updateScholarshipStatus(_, 'assigned')`). Confirm `active=true` in Givebutter.
- [ ] Delete. Confirm code is gone in Givebutter.
- [ ] Trigger the `givebutter-webhook-activities` cron manually (curl the cron route with `Authorization: Bearer $CRON_SECRET`). Confirm any failed activities show up in `/admin/webhooks`.
- [ ] Click "Retry All Failed". Confirm queue-depth widget shows messages enqueued. After ~1 minute, confirm depth returns to 0 and `webhook_logs` rows flip to `processed`.
- [ ] Trigger `givebutter-transaction-reconciliation` manually. If a known refunded transaction exists in Givebutter that's still `succeeded` locally, confirm `gb_refund_apply` queue accepts a message and consumer processes it.

- [ ] **Step 14.3: Push + PR**

```bash
git push -u origin fix/gb-phase3-cutover
gh pr create --title "Givebutter Phase 3 — Cutover" --body "$(cat <<'EOF'
## Summary

Cuts scholarship CRUD and webhook discount handling over to direct Givebutter API. Adds webhook-activity + transaction reconciliation crons that enqueue work for the Edge Function consumer. Drops the legacy `discount_codes` + `discounts_applied` tables.

Fixes the wrong-code mismatch (Motivation #3): webhook now calls `getDiscountCode` to verify `used > 0` before flipping a scholarship.

## Phases

- **Phase 1** (already merged): foundation — client, catalog sync, processor DI refactor, idle consumer.
- **Phase 2** (already merged): backfill — scholarship Givebutter ids populated.
- **Phase 3** (this PR): cutover.

## Test plan

- [x] Vitest: all green.
- [x] Typecheck: clean.
- [x] Biome: clean.
- [x] Local smoke: create / expire / reactivate / delete scholarship; verify Givebutter UI reflects each.
- [x] Webhook-activity cron: manually triggered; failed activities appear in `/admin/webhooks`.
- [x] Retry All Failed: queue depth widget shows enqueue; messages drain.
- [x] Transaction reconciliation cron: known refund detected; consumer processes.

## Migration safety net

`pg_dump discount_codes discounts_applied` taken before merge; stored in 1Password.

## Rollback

Revert the PR. If rollback after merge, restore from the pre-drop dump.
EOF
)"
```

- [ ] **Step 14.4: Production rollout checklist** (post-merge)

- [ ] Verify Vercel deploy succeeded.
- [ ] Apply migration 00272 to prod: `supabase db push --linked` (only if not run by Vercel's migration step).
- [ ] Run `givebutter-catalog-sync` cron once manually to populate.
- [ ] Run `givebutter-webhook-activities` cron once manually.
- [ ] Hit "Retry All Failed" in `/admin/webhooks` (the 3 rows from the 2026-06-03 incident — and any others picked up by the new sync — will drain through the queue).
- [ ] Disable the stale `Waffles` webhook (`YOUR_OLD_GIVEBUTTER_WEBHOOK_ID`) in Givebutter UI to stop duplicate failures.

---

## Phase 3 done when:

- PR merged.
- Vercel deploy green.
- Migration 00272 applied; `pnpm db:types` regenerated.
- `discount_codes`, `discounts_applied`, RPC removed; no broken references.
- Crons running; queues operational.
- All smoke checks pass against prod.
- Stale `Waffles` webhook disabled in Givebutter UI.

**Givebutter direct API integration complete.**
