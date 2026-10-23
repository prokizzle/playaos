# Givebutter Direct API — Phase 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the non-breaking foundation for direct Givebutter API integration: new tables + pgmq queues, a typed `GivebutterClient`, catalog sync, admin settings page + tier picker, daily crons, processor DI refactor, and an idle Edge Function consumer.

**Architecture:** Single shared `GivebutterClient` wraps all Givebutter REST endpoints with Zod-validated responses + 429 retry. Catalog cache populated via load-then-upsert RPC (atomic). Existing webhook processors extracted into pure functions with injected deps so the same logic runs in both the Next webhook route and the Supabase Edge Function consumer. No existing behavior changes after merge.

**Tech Stack:** Next.js 15 App Router server actions, Supabase (Postgres + pgmq + Edge Functions / Deno), Zod, vitest, biome, DaisyUI.

**Spec:** [`docs/superpowers/specs/2026-06-03-givebutter-direct-api-integration-design.md`](../specs/2026-06-03-givebutter-direct-api-integration-design.md)

---

## File structure

**Created:**
- `supabase/migrations/00271_givebutter_direct_integration.sql`
- `src/lib/givebutter/client.ts`
- `src/lib/givebutter/schemas.ts`
- `src/lib/givebutter/errors.ts`
- `src/lib/givebutter/client.test.ts`
- `src/lib/givebutter/sync-catalog.ts`
- `src/lib/givebutter/sync-catalog.test.ts`
- `src/lib/givebutter/processors/types.ts`
- `src/lib/givebutter/processors/process-payment.ts`
- `src/lib/givebutter/processors/process-ticket.ts`
- `src/lib/givebutter/processors/apply-refund.ts`
- `src/lib/givebutter/processors/process-payment.test.ts`
- `src/lib/givebutter/processors/process-ticket.test.ts`
- `src/lib/givebutter/processors/apply-refund.test.ts`
- `src/app/(portal)/admin/settings/givebutter/page.tsx`
- `src/app/(portal)/admin/settings/givebutter/actions.ts`
- `src/app/(portal)/admin/settings/givebutter/tier-picker.tsx`
- `src/app/(portal)/admin/settings/givebutter/sync-button.tsx`
- `src/app/api/cron/givebutter-catalog-sync/route.ts`
- `src/app/api/cron/givebutter-tier-drift-check/route.ts`
- `supabase/functions/givebutter-queue-consumer/index.ts`
- `supabase/functions/givebutter-queue-consumer/deno.json`
- `supabase/functions/_shared/email-render-poc.ts` (POC artifact; delete or generalize after Task 13)

**Modified:**
- `src/lib/webhooks/givebutter.ts` — wire to extracted processors
- `src/lib/cache/invalidate.ts` — add `settingsGivebutter`
- `src/types/database.ts` — regen via `pnpm db:types`
- `.env.example` — add `GIVEBUTTER_API_TOKEN`, `GIVEBUTTER_WEBHOOK_ID`, `GIVEBUTTER_API_READONLY`
- `vercel.ts` — add two cron entries

---

## Task 1: Schema migration — catalog tables + RLS + triggers

**Files:**
- Create: `supabase/migrations/00271_givebutter_direct_integration.sql`

- [ ] **Step 1.1: Confirm existing update_updated_at function exists**

Run: `grep -n 'CREATE OR REPLACE FUNCTION update_updated_at' supabase/migrations/*.sql | head -3`
Expected: at least one match (existing helper used by other tables).

- [ ] **Step 1.2: Write the migration**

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

-- Scholarships gains Givebutter id + snapshot columns
ALTER TABLE scholarships
  ADD COLUMN givebutter_discount_code_id INT,
  ADD COLUMN gb_active   BOOLEAN,
  ADD COLUMN gb_used     INT,
  ADD COLUMN gb_last_synced_at TIMESTAMPTZ;
CREATE UNIQUE INDEX idx_scholarships_gb_code_id
  ON scholarships(givebutter_discount_code_id)
  WHERE givebutter_discount_code_id IS NOT NULL;

-- webhook_logs gains Givebutter activity id (defensive dedupe)
ALTER TABLE webhook_logs
  ADD COLUMN givebutter_activity_id TEXT;
CREATE UNIQUE INDEX idx_webhook_logs_gb_activity
  ON webhook_logs(givebutter_activity_id)
  WHERE givebutter_activity_id IS NOT NULL;

-- Reconciliation gap tracking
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

-- pgmq extension + queues
CREATE EXTENSION IF NOT EXISTS pgmq;
SELECT pgmq.create('gb_webhook_replay');
SELECT pgmq.create('gb_refund_apply');
SELECT pgmq.create('gb_orphan_code_cleanup');

-- Atomic catalog upsert RPC: takes JSON arrays, upserts both tables in one transaction
CREATE OR REPLACE FUNCTION sync_givebutter_catalog_txn(
  campaigns_json JSONB,
  items_json     JSONB
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  c JSONB;
  i JSONB;
BEGIN
  FOR c IN SELECT jsonb_array_elements(campaigns_json) LOOP
    INSERT INTO givebutter_campaigns (id, code, title, type, status, url, raw, last_synced_at, updated_at)
    VALUES (
      (c->>'id')::int,
      c->>'code',
      c->>'title',
      c->>'type',
      c->>'status',
      c->>'url',
      c,
      NOW(),
      NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
      code           = EXCLUDED.code,
      title          = EXCLUDED.title,
      type           = EXCLUDED.type,
      status         = EXCLUDED.status,
      url            = EXCLUDED.url,
      raw            = EXCLUDED.raw,
      last_synced_at = NOW(),
      updated_at     = NOW();
  END LOOP;

  FOR i IN SELECT jsonb_array_elements(items_json) LOOP
    INSERT INTO givebutter_campaign_items (id, campaign_id, name, price, subtype, active, raw, last_synced_at, updated_at)
    VALUES (
      (i->>'id')::int,
      (i->>'campaign_id')::int,
      i->>'name',
      (i->>'price')::numeric,
      i->>'subtype',
      (i->>'active')::boolean,
      i,
      NOW(),
      NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
      campaign_id    = EXCLUDED.campaign_id,
      name           = EXCLUDED.name,
      price          = EXCLUDED.price,
      subtype        = EXCLUDED.subtype,
      active         = EXCLUDED.active,
      raw            = EXCLUDED.raw,
      last_synced_at = NOW(),
      updated_at     = NOW();
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION sync_givebutter_catalog_txn(JSONB, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sync_givebutter_catalog_txn(JSONB, JSONB) TO service_role;
```

- [ ] **Step 1.3: Apply locally and regenerate types**

```bash
supabase db push --local
pnpm db:types
```

Expected: migration applies cleanly; `src/types/database.ts` shows new tables + columns.

- [ ] **Step 1.4: Sanity-check RLS**

In Supabase Studio (`http://127.0.0.1:54323`), confirm RLS is enabled on the four new public-schema tables.

- [ ] **Step 1.5: Commit**

```bash
git add supabase/migrations/00271_givebutter_direct_integration.sql src/types/database.ts
git commit -m "feat(givebutter): schema + pgmq queues for direct API integration"
```

---

## Task 2: `GivebutterClient` — errors module + base class

**Files:**
- Create: `src/lib/givebutter/errors.ts`
- Create: `src/lib/givebutter/client.ts` (base class only)

- [ ] **Step 2.1: Write the errors module**

```ts
// src/lib/givebutter/errors.ts
export type GivebutterErrorCode =
  | "rate_limited"
  | "not_found"
  | "validation"
  | "auth"
  | "server"
  | "network";

export class GivebutterApiError extends Error {
  readonly status: number;
  readonly code: GivebutterErrorCode;
  readonly responseBody: unknown;

  constructor(message: string, status: number, code: GivebutterErrorCode, responseBody: unknown) {
    super(message);
    this.name = "GivebutterApiError";
    this.status = status;
    this.code = code;
    this.responseBody = responseBody;
  }
}

export function classifyStatus(status: number): GivebutterErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 422) return "validation";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "validation";
}
```

- [ ] **Step 2.2: Write the base client class with auth + retry**

```ts
// src/lib/givebutter/client.ts
import { logError, logInfo } from "@/lib/errors/logger";
import { GivebutterApiError, classifyStatus } from "./errors";

const BASE_URL = "https://api.givebutter.com/v1";
const MAX_RETRIES_429 = 3;
const MAX_RETRIES_5XX = 1;

export interface GivebutterClientOptions {
  token?: string;
  /** When true, mutating methods throw before hitting the network. Default reads GIVEBUTTER_API_READONLY env var. */
  readonly?: boolean;
}

export class GivebutterClient {
  private readonly token: string;
  private readonly readonly: boolean;

  constructor(opts: GivebutterClientOptions = {}) {
    this.token = opts.token ?? process.env.GIVEBUTTER_API_TOKEN ?? "";
    if (!this.token) throw new Error("GIVEBUTTER_API_TOKEN not configured");
    this.readonly = opts.readonly ?? process.env.GIVEBUTTER_API_READONLY === "true";
  }

  protected assertWritable(method: string): void {
    if (this.readonly) {
      throw new GivebutterApiError(
        `GivebutterClient is read-only; ${method} blocked. Unset GIVEBUTTER_API_READONLY to enable writes.`,
        403,
        "auth",
        null,
      );
    }
  }

  protected async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    action = `givebutter:${method.toLowerCase()}`,
  ): Promise<T> {
    let attempts429 = 0;
    let attempts5xx = 0;
    const url = `${BASE_URL}${path}`;

    while (true) {
      let resp: Response;
      try {
        resp = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logError(err, { action, extra: { path, kind: "network" } });
        throw new GivebutterApiError(`Network error: ${message}`, 0, "network", null);
      }

      if (resp.status === 429 && attempts429 < MAX_RETRIES_429) {
        const retryAfter = parseRetryAfter(resp.headers.get("Retry-After"));
        attempts429++;
        await sleep(retryAfter);
        continue;
      }
      if (resp.status >= 500 && attempts5xx < MAX_RETRIES_5XX) {
        attempts5xx++;
        await sleep(500 * attempts5xx);
        continue;
      }

      let parsed: unknown;
      try {
        parsed = resp.status === 204 ? null : await resp.json();
      } catch {
        parsed = null;
      }

      if (resp.ok) {
        logInfo(`${action} ok`, { action, extra: { path, status: resp.status } });
        return parsed as T;
      }

      const code = classifyStatus(resp.status);
      logError(`${action} failed: ${resp.status}`, { action, extra: { path, status: resp.status, body: parsed } });
      throw new GivebutterApiError(
        `${method} ${path} failed: ${resp.status}`,
        resp.status,
        code,
        parsed,
      );
    }
  }
}

function parseRetryAfter(header: string | null): number {
  if (!header) return 1000;
  const asInt = Number.parseInt(header, 10);
  if (!Number.isNaN(asInt)) return Math.min(asInt * 1000, 30_000);
  const asDate = Date.parse(header);
  if (!Number.isNaN(asDate)) return Math.max(0, Math.min(asDate - Date.now(), 30_000));
  return 1000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
```

- [ ] **Step 2.3: Verify typecheck passes**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: no errors.

- [ ] **Step 2.4: Commit**

```bash
git add src/lib/givebutter/errors.ts src/lib/givebutter/client.ts
git commit -m "feat(givebutter): client base class with auth + 429/5xx retry"
```

---

## Task 3: Zod schemas for Givebutter responses

**Files:**
- Create: `src/lib/givebutter/schemas.ts`

- [ ] **Step 3.1: Write the schemas**

These reflect the actual shapes observed in API probes during brainstorming.

```ts
// src/lib/givebutter/schemas.ts
import { z } from "zod";

export const gbPaginatedMetaSchema = z.object({
  current_page: z.number(),
  last_page: z.number(),
  per_page: z.number(),
  total: z.number(),
}).passthrough();

export const gbPaginatedSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    links: z.object({
      first: z.string().nullable(),
      last: z.string().nullable(),
      prev: z.string().nullable(),
      next: z.string().nullable(),
    }).passthrough(),
    meta: gbPaginatedMetaSchema,
  }).passthrough();

export const gbDiscountCodeSchema = z.object({
  id: z.number(),
  campaign_id: z.number(),
  code: z.string(),
  type: z.string(),         // "fixed" | "percentage"
  amount: z.number(),
  used: z.coerce.number(),  // API sometimes ships as string ("1") — coerce to number
  uses: z.coerce.number().nullable(),
  active: z.boolean(),
  items: z.array(z.number()).optional(),
  all_items: z.boolean().optional(),
  total_discount: z.string().optional(),
  starts_at: z.string().nullable(),
  expires_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
}).passthrough();
export type GbDiscountCode = z.infer<typeof gbDiscountCodeSchema>;

export const gbCampaignSchema = z.object({
  id: z.number(),
  code: z.string(),
  title: z.string(),
  type: z.string(),
  status: z.string(),
  url: z.string().nullable().optional(),
  event_id: z.number().nullable().optional(),
}).passthrough();
export type GbCampaign = z.infer<typeof gbCampaignSchema>;

export const gbCampaignItemSchema = z.object({
  id: z.number(),
  campaign_id: z.number(),
  name: z.string(),
  description: z.string().nullable().optional(),
  price: z.string(),                // decimal string, e.g. "995.00"
  total_quantity: z.number().nullable().optional(),
  subtype: z.string().nullable().optional(),
  active: z.boolean(),
  retail_price: z.string().nullable().optional(),
}).passthrough();
export type GbCampaignItem = z.infer<typeof gbCampaignItemSchema>;

export const gbWebhookActivitySchema = z.object({
  id: z.string(),
  webhook_id: z.string(),
  status: z.string(),                 // "succeeded" | "failed"
  status_description: z.string().nullable(),
  event: z.string(),
  url: z.string(),
  payload: z.unknown(),               // we don't validate the inner payload here
  response: z.unknown(),
  created_at: z.string(),
  updated_at: z.string(),
}).passthrough();
export type GbWebhookActivity = z.infer<typeof gbWebhookActivitySchema>;

export const gbTransactionLineItemSchema = z.object({
  type: z.string(),
  subtype: z.string().optional(),
  description: z.string(),
  price: z.number(),
  discount: z.number(),
  total: z.number(),
  quantity: z.number(),
}).passthrough();

export const gbTransactionInnerSchema = z.object({
  id: z.string(),
  amount: z.number(),
  refunded: z.boolean().optional(),
  refunded_at: z.string().nullable().optional(),
  captured: z.boolean().optional(),
  line_items: z.array(gbTransactionLineItemSchema),
}).passthrough();

export const gbTransactionSchema = z.object({
  id: z.string(),
  campaign_id: z.number().optional(),
  status: z.string(),
  amount: z.number(),
  email: z.string(),
  first_name: z.string(),
  last_name: z.string(),
  payment_method: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  transactions: z.array(gbTransactionInnerSchema).optional(),
}).passthrough();
export type GbTransaction = z.infer<typeof gbTransactionSchema>;
```

- [ ] **Step 3.2: Verify typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: no errors.

- [ ] **Step 3.3: Commit**

```bash
git add src/lib/givebutter/schemas.ts
git commit -m "feat(givebutter): Zod schemas for API responses"
```

---

## Task 4: `GivebutterClient` — discount-codes methods

**Files:**
- Modify: `src/lib/givebutter/client.ts`

- [ ] **Step 4.1: Write failing test for `listDiscountCodes`**

Create `src/lib/givebutter/client.test.ts`:

```ts
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

import { GivebutterClient } from "./client";
import { GivebutterApiError } from "./errors";

vi.stubEnv("GIVEBUTTER_API_TOKEN", "test-token");

describe("GivebutterClient — discount codes", () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("listDiscountCodes hits the campaign-scoped path with Bearer auth", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        data: [{
          id: 1, campaign_id: 42, code: "TEST", type: "fixed", amount: 100,
          used: 0, uses: 1, active: true, starts_at: null, expires_at: null,
          created_at: "2026-01-01 00:00:00", updated_at: "2026-01-01 00:00:00",
        }],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.listDiscountCodes(42);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns/42/discount-codes?page=1",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
      }),
    );
    expect(result.data[0].code).toBe("TEST");
  });

  it("createDiscountCode is blocked in readonly mode", async () => {
    const client = new GivebutterClient({ readonly: true });
    await expect(
      client.createDiscountCode(42, { code: "X", type: "fixed", amount: 100, uses: 1, items: [1], all_items: false, active: true }),
    ).rejects.toThrow(GivebutterApiError);
  });
});
```

- [ ] **Step 4.2: Run the test — verify it fails**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts`
Expected: FAIL with "client.listDiscountCodes is not a function".

- [ ] **Step 4.3: Implement the discount-codes methods**

Add these as **normal instance methods inside the `GivebutterClient` class** (not via `Class.prototype` augmentation). Using prototype mutation bypasses TypeScript visibility checks on `protected request` / `protected assertWritable`, makes refactors riskier, and can break under bundling/minification.

In `src/lib/givebutter/client.ts`, add the body shapes above the class then add the methods inside the class body alongside `request`/`assertWritable`:

```ts
import { gbDiscountCodeSchema, gbPaginatedSchema } from "./schemas";
import type { GbDiscountCode } from "./schemas";

const listDiscountCodesResponseSchema = gbPaginatedSchema(gbDiscountCodeSchema);

export interface GbCreateDiscountCodeBody {
  code: string;
  type: "fixed" | "percentage";
  amount: number;
  uses: number;
  items: number[];
  all_items: boolean;
  active: boolean;
}

export interface GbUpdateDiscountCodeBody {
  active?: boolean;
  amount?: number;
  uses?: number;
}

function unwrapData(raw: unknown): unknown {
  return raw && typeof raw === "object" && "data" in raw ? (raw as { data: unknown }).data : raw;
}

// === Inside the existing `class GivebutterClient { ... }` body ===

async listDiscountCodes(campaignId: number, opts: { page?: number } = {}) {
  const page = opts.page ?? 1;
  const raw = await this.request<unknown>(
    "GET",
    `/campaigns/${campaignId}/discount-codes?page=${page}`,
    undefined,
    "givebutter:listDiscountCodes",
  );
  return listDiscountCodesResponseSchema.parse(raw);
}

async getDiscountCode(id: number): Promise<GbDiscountCode> {
  const raw = await this.request<unknown>("GET", `/discount-codes/${id}`, undefined, "givebutter:getDiscountCode");
  return gbDiscountCodeSchema.parse(unwrapData(raw));
}

async createDiscountCode(campaignId: number, body: GbCreateDiscountCodeBody): Promise<GbDiscountCode> {
  this.assertWritable("createDiscountCode");
  const raw = await this.request<unknown>("POST", `/campaigns/${campaignId}/discount-codes`, body, "givebutter:createDiscountCode");
  return gbDiscountCodeSchema.parse(unwrapData(raw));
}

async updateDiscountCode(id: number, body: GbUpdateDiscountCodeBody): Promise<GbDiscountCode> {
  this.assertWritable("updateDiscountCode");
  const raw = await this.request<unknown>("PATCH", `/discount-codes/${id}`, body, "givebutter:updateDiscountCode");
  return gbDiscountCodeSchema.parse(unwrapData(raw));
}

async deleteDiscountCode(id: number): Promise<void> {
  this.assertWritable("deleteDiscountCode");
  await this.request<unknown>("DELETE", `/discount-codes/${id}`, undefined, "givebutter:deleteDiscountCode");
}
```

Apply the same "inside the class body" pattern to all method additions in Tasks 5 and 6 below — drop the `declare module "./client"` augmentation blocks and the `Class.prototype.* =` assignments. Methods on a class are inferred by TypeScript automatically; no augmentation needed.

- [ ] **Step 4.4: Run the test — verify it passes**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 4.5: Commit**

```bash
git add src/lib/givebutter/client.ts src/lib/givebutter/client.test.ts
git commit -m "feat(givebutter): discount-codes client methods + Zod validation"
```

---

## Task 5: `GivebutterClient` — campaigns + items methods

**Files:**
- Modify: `src/lib/givebutter/client.ts`
- Modify: `src/lib/givebutter/client.test.ts`

- [ ] **Step 5.1: Write failing test for `listCampaigns` + `getCampaign` + `listCampaignTicketItems`**

Append to `src/lib/givebutter/client.test.ts`:

```ts
describe("GivebutterClient — campaigns + items", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("listCampaigns walks paginated response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        data: [{ id: 100, code: "ABC", title: "Test", type: "event", status: "active", url: null }],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.listCampaigns();
    expect(result.data[0].title).toBe("Test");
    expect(result.meta.last_page).toBe(1);
  });

  it("listCampaignTicketItems hits the items/tickets path", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        data: [{ id: 1, campaign_id: 100, name: "Base Dues", price: "995.00", subtype: "physical", active: true }],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listCampaignTicketItems(100);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns/100/items/tickets?page=1",
      expect.objectContaining({ method: "GET" }),
    );
  });
});
```

- [ ] **Step 5.2: Run test — verify fails**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts -t 'campaigns'`
Expected: FAIL.

- [ ] **Step 5.3: Implement methods (inside the class body, not via prototype)**

Above the class declaration:

```ts
import { gbCampaignSchema, gbCampaignItemSchema } from "./schemas";
import type { GbCampaign, GbCampaignItem } from "./schemas";

const listCampaignsResponseSchema = gbPaginatedSchema(gbCampaignSchema);
const listCampaignItemsResponseSchema = gbPaginatedSchema(gbCampaignItemSchema);
```

Inside the `class GivebutterClient { ... }` body, add:

```ts
async listCampaigns(opts: { page?: number } = {}) {
  const page = opts.page ?? 1;
  const raw = await this.request<unknown>("GET", `/campaigns?page=${page}`, undefined, "givebutter:listCampaigns");
  return listCampaignsResponseSchema.parse(raw);
}

async getCampaign(id: number): Promise<GbCampaign> {
  const raw = await this.request<unknown>("GET", `/campaigns/${id}`, undefined, "givebutter:getCampaign");
  // Defensive: match the unwrap pattern used by getDiscountCode + getTransaction.
  // Live probe of /v1/campaigns/{id} returned the resource at top level (no
  // `data` envelope), but if Givebutter ever ships an envelope for single
  // GETs the way they do for lists, this keeps parsing working.
  return gbCampaignSchema.parse(unwrapData(raw));
}

async listCampaignTicketItems(campaignId: number, opts: { page?: number } = {}) {
  const page = opts.page ?? 1;
  const raw = await this.request<unknown>(
    "GET",
    `/campaigns/${campaignId}/items/tickets?page=${page}`,
    undefined,
    "givebutter:listCampaignTicketItems",
  );
  return listCampaignItemsResponseSchema.parse(raw);
}
```

- [ ] **Step 5.4: Run test — verify passes**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5.5: Commit**

```bash
git add src/lib/givebutter/client.ts src/lib/givebutter/client.test.ts
git commit -m "feat(givebutter): campaigns + items client methods"
```

---

## Task 6: `GivebutterClient` — webhook-activities + transactions

**Files:**
- Modify: `src/lib/givebutter/client.ts`
- Modify: `src/lib/givebutter/client.test.ts`

- [ ] **Step 6.1: Write failing test**

Append to `src/lib/givebutter/client.test.ts`:

```ts
describe("GivebutterClient — webhook activities + transactions", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("listWebhookActivities filters by status", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        data: [],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listWebhookActivities("abc-123", { status: "failed" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks/abc-123/activities?status=failed&page=1",
      expect.anything(),
    );
  });

  it("listTransactions supports updated_since query", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({
        data: [],
        links: { first: null, last: null, prev: null, next: null },
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listTransactions({ updatedSince: "2026-06-01T00:00:00Z" });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("updated_since=2026-06-01T00%3A00%3A00Z"),
      expect.anything(),
    );
  });
});
```

- [ ] **Step 6.2: Run — verify fails**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts -t 'webhook activities'`
Expected: FAIL.

- [ ] **Step 6.3: Implement methods (inside the class body, not via prototype)**

Above the class:

```ts
import { gbWebhookActivitySchema, gbTransactionSchema } from "./schemas";
import type { GbWebhookActivity, GbTransaction } from "./schemas";

const listWebhookActivitiesResponseSchema = gbPaginatedSchema(gbWebhookActivitySchema);
const listTransactionsResponseSchema = gbPaginatedSchema(gbTransactionSchema);
```

Inside the `class GivebutterClient { ... }` body, add:

```ts
async listWebhookActivities(
  webhookId: string,
  opts: { status?: "succeeded" | "failed"; page?: number } = {},
) {
  const page = opts.page ?? 1;
  const params = new URLSearchParams();
  if (opts.status) params.set("status", opts.status);
  params.set("page", String(page));
  const raw = await this.request<unknown>(
    "GET",
    `/webhooks/${webhookId}/activities?${params.toString()}`,
    undefined,
    "givebutter:listWebhookActivities",
  );
  return listWebhookActivitiesResponseSchema.parse(raw);
}

async listTransactions(opts: { page?: number; updatedSince?: string } = {}) {
  const page = opts.page ?? 1;
  const params = new URLSearchParams();
  params.set("page", String(page));
  if (opts.updatedSince) params.set("updated_since", opts.updatedSince);
  const raw = await this.request<unknown>(
    "GET",
    `/transactions?${params.toString()}`,
    undefined,
    "givebutter:listTransactions",
  );
  return listTransactionsResponseSchema.parse(raw);
}

async getTransaction(id: string): Promise<GbTransaction> {
  const raw = await this.request<unknown>("GET", `/transactions/${id}`, undefined, "givebutter:getTransaction");
  return gbTransactionSchema.parse(unwrapData(raw));
}
```

- [ ] **Step 6.4: Run — verify passes**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 6.5: Commit**

```bash
git add src/lib/givebutter/client.ts src/lib/givebutter/client.test.ts
git commit -m "feat(givebutter): webhook-activities + transactions client methods"
```

---

## Task 7: `GivebutterClient` — 429 retry + error mapping tests

**Files:**
- Modify: `src/lib/givebutter/client.test.ts`

- [ ] **Step 7.1: Write failing tests for retry + error semantics**

Append to `src/lib/givebutter/client.test.ts`:

```ts
describe("GivebutterClient — retry + error mapping", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("retries on 429 honoring Retry-After header (seconds)", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return new Response("", { status: 429, headers: { "Retry-After": "0" } });
      }
      return new Response(JSON.stringify({
        data: { id: 1, campaign_id: 42, code: "T", type: "fixed", amount: 1, used: 0, uses: 1, active: true, starts_at: null, expires_at: null, created_at: "x", updated_at: "x" },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const client = new GivebutterClient({ readonly: false });
    const result = await client.getDiscountCode(1);
    expect(calls).toBe(2);
    expect(result.id).toBe(1);
  });

  it("maps 422 to validation error code", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Duplicate code" }), { status: 422 }),
    );
    const client = new GivebutterClient({ readonly: false });
    await expect(
      client.createDiscountCode(42, { code: "X", type: "fixed", amount: 1, uses: 1, items: [1], all_items: false, active: true }),
    ).rejects.toMatchObject({ code: "validation", status: 422 });
  });

  it("maps 404 to not_found", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Not found" }), { status: 404 }),
    );
    const client = new GivebutterClient({ readonly: false });
    await expect(client.getDiscountCode(99999)).rejects.toMatchObject({ code: "not_found" });
  });

  it("retries 5xx once then surfaces server error", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      return new Response("", { status: 502 });
    });
    const client = new GivebutterClient({ readonly: false });
    await expect(client.getDiscountCode(1)).rejects.toMatchObject({ code: "server", status: 502 });
    expect(calls).toBe(2); // original + 1 retry
  });
});
```

- [ ] **Step 7.2: Run — confirm passes**

Run: `pnpm vitest run src/lib/givebutter/client.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 7.3: Commit**

```bash
git add src/lib/givebutter/client.test.ts
git commit -m "test(givebutter): 429 retry + 4xx/5xx error mapping"
```

---

## Task 8: `syncGivebutterCatalog` implementation

**Files:**
- Create: `src/lib/givebutter/sync-catalog.ts`
- Create: `src/lib/givebutter/sync-catalog.test.ts`

- [ ] **Step 8.1: Write failing test**

```ts
// src/lib/givebutter/sync-catalog.test.ts
import { describe, expect, it, vi } from "vitest";

import { syncGivebutterCatalog } from "./sync-catalog";

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    rpc: vi.fn().mockResolvedValue({ error: null }),
  })),
}));

const listCampaigns = vi.fn();
const listCampaignTicketItems = vi.fn();
vi.mock("./client", () => ({
  GivebutterClient: vi.fn(() => ({
    listCampaigns,
    listCampaignTicketItems,
  })),
}));

vi.mock("@/lib/errors/logger", () => ({ logInfo: vi.fn(), logError: vi.fn() }));

describe("syncGivebutterCatalog", () => {
  it("walks all campaign pages then all item pages, calls RPC once", async () => {
    listCampaigns
      .mockResolvedValueOnce({
        data: [{ id: 1, code: "A", title: "C1", type: "event", status: "active" }],
        meta: { current_page: 1, last_page: 2, per_page: 1, total: 2 },
      })
      .mockResolvedValueOnce({
        data: [{ id: 2, code: "B", title: "C2", type: "event", status: "active" }],
        meta: { current_page: 2, last_page: 2, per_page: 1, total: 2 },
      });
    listCampaignTicketItems
      .mockResolvedValueOnce({ data: [{ id: 10, campaign_id: 1, name: "T1", price: "100.00", subtype: "physical", active: true }], meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 } })
      .mockResolvedValueOnce({ data: [{ id: 20, campaign_id: 2, name: "T2", price: "200.00", subtype: "physical", active: true }], meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 } });

    const result = await syncGivebutterCatalog();

    expect(listCampaigns).toHaveBeenCalledTimes(2);
    expect(listCampaignTicketItems).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ campaigns: { upserted: 2 }, items: { upserted: 2 } });
  });

  it("aborts before any DB write if a page errors", async () => {
    listCampaigns.mockRejectedValue(new Error("network blip"));
    await expect(syncGivebutterCatalog()).rejects.toThrow("network blip");
  });
});
```

- [ ] **Step 8.2: Run — verify fails**

Run: `pnpm vitest run src/lib/givebutter/sync-catalog.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 8.3: Implement**

```ts
// src/lib/givebutter/sync-catalog.ts
import { logInfo } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import { GivebutterClient } from "./client";
import type { GbCampaign, GbCampaignItem } from "./schemas";

async function walkAll<T>(fetcher: (page: number) => Promise<{ data: T[]; meta: { current_page: number; last_page: number } }>): Promise<T[]> {
  const out: T[] = [];
  let page = 1;
  while (true) {
    const { data, meta } = await fetcher(page);
    out.push(...data);
    if (meta.current_page >= meta.last_page) break;
    page++;
  }
  return out;
}

export async function syncGivebutterCatalog(): Promise<{
  campaigns: { upserted: number };
  items: { upserted: number };
}> {
  const client = new GivebutterClient({ readonly: false });
  const admin = createServiceClient();

  // Load EVERYTHING into memory first. Any page failure aborts before DB writes.
  const campaigns: GbCampaign[] = await walkAll((p) => client.listCampaigns({ page: p }));

  const items: GbCampaignItem[] = [];
  for (const c of campaigns) {
    const list = await walkAll((p) => client.listCampaignTicketItems(c.id, { page: p }));
    items.push(...list);
  }

  // Single transactional upsert via RPC.
  // biome-ignore lint/suspicious/noExplicitAny: RPC arg shape known but not in generated types yet
  const { error } = await (admin as any).rpc("sync_givebutter_catalog_txn", {
    campaigns_json: campaigns,
    items_json: items,
  });
  if (error) throw new Error(`sync_givebutter_catalog_txn failed: ${error.message}`);

  logInfo("syncGivebutterCatalog complete", {
    action: "syncGivebutterCatalog",
    extra: { campaigns: campaigns.length, items: items.length },
  });

  return { campaigns: { upserted: campaigns.length }, items: { upserted: items.length } };
}
```

- [ ] **Step 8.4: Run — verify passes**

Run: `pnpm vitest run src/lib/givebutter/sync-catalog.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 8.5: Commit**

```bash
git add src/lib/givebutter/sync-catalog.ts src/lib/givebutter/sync-catalog.test.ts
git commit -m "feat(givebutter): catalog sync (load-then-upsert via RPC)"
```

---

## Task 9: Cache invalidation helper

**Files:**
- Modify: `src/lib/cache/invalidate.ts`
- Modify: `src/lib/cache/invalidate.test.ts`

- [ ] **Step 9.1: Add the helper**

Read `src/lib/cache/invalidate.ts` and locate the `invalidate` object. Add:

```ts
settingsGivebutter: () => {
  revalidatePath("/admin/settings/givebutter");
},
```

And update `adminScholarships` to also revalidate `/admin/settings/givebutter`:

```ts
adminScholarships: () => {
  revalidatePath("/admin/scholarships");
  revalidatePath("/admin/settings/givebutter");
},
```

- [ ] **Step 9.2: Add test cases**

Read `src/lib/cache/invalidate.test.ts`. Add:

```ts
it("settingsGivebutter revalidates /admin/settings/givebutter", () => {
  invalidate.settingsGivebutter();
  expect(revalidatePathMock).toHaveBeenCalledWith("/admin/settings/givebutter");
});

it("adminScholarships also revalidates settingsGivebutter", () => {
  invalidate.adminScholarships();
  expect(revalidatePathMock).toHaveBeenCalledWith("/admin/scholarships");
  expect(revalidatePathMock).toHaveBeenCalledWith("/admin/settings/givebutter");
});
```

- [ ] **Step 9.3: Run + verify**

Run: `pnpm vitest run src/lib/cache/invalidate.test.ts`
Expected: PASS including new cases.

- [ ] **Step 9.4: Commit**

```bash
git add src/lib/cache/invalidate.ts src/lib/cache/invalidate.test.ts
git commit -m "feat(cache): invalidate.settingsGivebutter helper"
```

---

## Task 10: Admin settings page — read-only shell

**Files:**
- Create: `src/app/(portal)/admin/settings/givebutter/page.tsx`

- [ ] **Step 10.1: Write the page**

```tsx
// src/app/(portal)/admin/settings/givebutter/page.tsx
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { requireAdminRole } from "@/lib/auth/abilities";
import { createServiceClient } from "@/lib/supabase/server";

import { SyncButton } from "./sync-button";
import { TierPicker } from "./tier-picker";

export const dynamic = "force-dynamic";

export default async function GivebutterSettingsPage() {
  const allowed = await requireAdminRole("finance");
  if (!allowed) redirect("/admin");

  const admin = createServiceClient();
  const [{ data: campaigns }, { data: items }, { data: activeTier }] = await Promise.all([
    admin.from("givebutter_campaigns").select("id, title, status, last_synced_at").order("title"),
    admin.from("givebutter_campaign_items").select("id, campaign_id, name, price, active").order("name"),
    admin.from("givebutter_active_tier").select("tier, campaign_id, item_id").eq("tier", "base_dues").maybeSingle(),
  ]);

  return (
    <main className="container mx-auto space-y-4 p-4">
      <PageHeader title="Givebutter Settings" subtitle="Catalog cache + active-tier configuration" />

      <section className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title">Catalog</h2>
        </div>
        <div className="card-body space-y-2">
          <p className="text-sm opacity-70">
            {(campaigns?.length ?? 0)} campaigns, {(items?.length ?? 0)} ticket items cached.
          </p>
          <SyncButton />
        </div>
      </section>

      <section className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title">Base Dues tier</h2>
        </div>
        <div className="card-body">
          <TierPicker
            campaigns={campaigns ?? []}
            items={items ?? []}
            activeTier={activeTier ?? null}
          />
        </div>
      </section>
    </main>
  );
}
```

- [ ] **Step 10.2: Verify it compiles**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -20`
Expected: errors only for the not-yet-implemented `SyncButton` / `TierPicker` components (next tasks).

---

## Task 11: Admin settings — server actions

**Files:**
- Create: `src/app/(portal)/admin/settings/givebutter/actions.ts`

- [ ] **Step 11.1: Write the actions**

```ts
"use server";

import { invalidate } from "@/lib/cache";
import { ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { hasAdminRole } from "@/lib/auth/roles";
import type { Result } from "@/lib/errors/result";
import { GivebutterClient } from "@/lib/givebutter/client";
import { syncGivebutterCatalog } from "@/lib/givebutter/sync-catalog";
import { createServiceClient } from "@/lib/supabase/server";

async function requireFinance() {
  await requireAuth();
  if (!(await hasAdminRole("finance"))) throw new ForbiddenError("Finance admin access required");
}

export async function runCatalogSync(): Promise<Result<{ campaigns: number; items: number }>> {
  return withErrorHandling(
    async () => {
      await requireFinance();
      const result = await syncGivebutterCatalog();
      invalidate.settingsGivebutter();
      return { campaigns: result.campaigns.upserted, items: result.items.upserted };
    },
    { action: "runCatalogSync" },
  );
}

export interface SetActiveTierInput {
  tier: "base_dues";
  campaignId: number;
  itemId: number;
}

export async function setActiveTier(input: SetActiveTierInput): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireFinance();
      const admin = createServiceClient();
      const client = new GivebutterClient();

      // Live re-validate campaign status before committing.
      const campaign = await client.getCampaign(input.campaignId);
      if (campaign.status !== "active") {
        throw new ConflictError("Campaign is no longer active in Givebutter; re-run catalog sync");
      }

      // biome-ignore lint/suspicious/noExplicitAny: new table not yet in generated types
      const { error } = await (admin as any).from("givebutter_active_tier").upsert(
        { tier: input.tier, campaign_id: input.campaignId, item_id: input.itemId, updated_at: new Date().toISOString() },
        { onConflict: "tier" },
      );
      if (error) throw new Error(error.message);

      invalidate.settingsGivebutter();
    },
    { action: "setActiveTier" },
  );
}
```

- [ ] **Step 11.2: Verify compile**

Run: `npx tsc --noEmit -p tsconfig.json 2>&1 | head -20`

- [ ] **Step 11.3: Commit**

```bash
git add src/app/(portal)/admin/settings/givebutter/actions.ts
git commit -m "feat(admin): Givebutter settings server actions"
```

---

## Task 12: Admin settings — client components

**Files:**
- Create: `src/app/(portal)/admin/settings/givebutter/sync-button.tsx`
- Create: `src/app/(portal)/admin/settings/givebutter/tier-picker.tsx`

- [ ] **Step 12.1: Write `SyncButton`**

```tsx
"use client";

import { useState, useTransition } from "react";

import { runCatalogSync } from "./actions";

export function SyncButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className="btn btn-primary"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            setMessage(null);
            const result = await runCatalogSync();
            if (result.success) {
              setMessage(`Synced ${result.data.campaigns} campaigns, ${result.data.items} items.`);
            } else {
              setMessage(`Error: ${result.error.message}`);
            }
          });
        }}
      >
        {pending ? "Syncing..." : "Sync catalog from Givebutter"}
      </button>
      {message && <span className="text-sm opacity-70">{message}</span>}
    </div>
  );
}
```

- [ ] **Step 12.2: Write `TierPicker`**

```tsx
"use client";

import { useState, useTransition } from "react";

import { setActiveTier } from "./actions";

interface Campaign { id: number; title: string; status: string }
interface Item { id: number; campaign_id: number; name: string; active: boolean }
interface ActiveTier { tier: string; campaign_id: number; item_id: number }

interface TierPickerProps {
  campaigns: Campaign[];
  items: Item[];
  activeTier: ActiveTier | null;
}

export function TierPicker({ campaigns, items, activeTier }: TierPickerProps) {
  const [campaignId, setCampaignId] = useState<number | null>(activeTier?.campaign_id ?? null);
  const [itemId, setItemId] = useState<number | null>(activeTier?.item_id ?? null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const activeCampaigns = campaigns.filter((c) => c.status === "active");
  const activeItems = items.filter((i) => i.campaign_id === campaignId && i.active);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (campaignId == null || itemId == null) return;
        startTransition(async () => {
          setMessage(null);
          const result = await setActiveTier({ tier: "base_dues", campaignId, itemId });
          setMessage(result.success ? "Saved." : `Error: ${result.error.message}`);
        });
      }}
      className="grid grid-cols-1 gap-4 sm:flex sm:flex-wrap sm:items-end"
    >
      <fieldset className="fieldset">
        <legend className="fieldset-legend">Campaign</legend>
        <select
          className="select select-bordered w-full sm:w-72"
          value={campaignId ?? ""}
          onChange={(e) => { setCampaignId(Number(e.target.value) || null); setItemId(null); }}
        >
          <option value="">Choose…</option>
          {activeCampaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Item</legend>
        <select
          className="select select-bordered w-full sm:w-72"
          value={itemId ?? ""}
          onChange={(e) => setItemId(Number(e.target.value) || null)}
          disabled={campaignId == null}
        >
          <option value="">Choose…</option>
          {activeItems.map((i) => (
            <option key={i.id} value={i.id}>{i.name}</option>
          ))}
        </select>
      </fieldset>

      <button type="submit" className="btn btn-primary" disabled={pending || campaignId == null || itemId == null}>
        {pending ? "Saving..." : "Save Base Dues tier"}
      </button>

      {message && <span className="text-sm opacity-70 sm:basis-full">{message}</span>}
    </form>
  );
}
```

- [ ] **Step 12.3: Verify compile + lint**

Run: `npx tsc --noEmit -p tsconfig.json && npx biome check src/app/\(portal\)/admin/settings/givebutter/`
Expected: clean.

- [ ] **Step 12.4: Commit**

```bash
git add "src/app/(portal)/admin/settings/givebutter/"
git commit -m "feat(admin): Givebutter settings page with sync + tier picker"
```

---

## Task 13: Daily catalog-sync cron + drift-check cron

**Files:**
- Create: `src/app/api/cron/givebutter-catalog-sync/route.ts`
- Create: `src/app/api/cron/givebutter-tier-drift-check/route.ts`
- Modify: `vercel.ts`

- [ ] **Step 13.1: Write catalog-sync cron route**

Use the existing cron-auth pattern (look at one existing cron under `src/app/api/cron/` to match the project's CRON_SECRET handling).

```ts
import { type NextRequest, NextResponse } from "next/server";

import { logError, logInfo } from "@/lib/errors/logger";
import { syncGivebutterCatalog } from "@/lib/givebutter/sync-catalog";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncGivebutterCatalog();
    logInfo("givebutter-catalog-sync cron complete", { action: "cron:givebutterCatalogSync", extra: result });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    logError(error, { action: "cron:givebutterCatalogSync" });
    return NextResponse.json({ error: "Sync failed" }, { status: 500 });
  }
}
```

- [ ] **Step 13.2: Write drift-check cron route**

```ts
import { type NextRequest, NextResponse } from "next/server";

import { logError, logWarning } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const STALE_MS = 48 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createServiceClient();
  // biome-ignore lint/suspicious/noExplicitAny: new tables not yet in generated types
  const { data: tier, error } = await (admin as any)
    .from("givebutter_active_tier")
    .select("tier, campaign_id, item_id")
    .eq("tier", "base_dues")
    .maybeSingle();
  if (error) {
    logError(error, { action: "cron:givebutterTierDriftCheck" });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!tier) {
    logWarning("No active Base Dues tier configured", { action: "cron:givebutterTierDriftCheck" });
    return NextResponse.json({ ok: true, drift: "no_tier_configured" });
  }

  // biome-ignore lint/suspicious/noExplicitAny: as above
  const { data: campaign } = await (admin as any)
    .from("givebutter_campaigns")
    .select("status, last_synced_at")
    .eq("id", tier.campaign_id)
    .maybeSingle();

  const lastSyncMs = campaign?.last_synced_at ? Date.now() - new Date(campaign.last_synced_at).getTime() : Infinity;
  if (campaign?.status !== "active" || lastSyncMs > STALE_MS) {
    logWarning("Active Base Dues tier drifted", {
      action: "cron:givebutterTierDriftCheck",
      extra: { campaign_id: tier.campaign_id, status: campaign?.status, lastSyncMs },
    });
    return NextResponse.json({ ok: true, drift: "stale_or_inactive" });
  }
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 13.3: Wire crons in `vercel.ts`**

Open `vercel.ts`. Locate the existing `crons` array. Add:

```ts
{ path: "/api/cron/givebutter-catalog-sync", schedule: "0 3 * * *" },        // daily 03:00 UTC
{ path: "/api/cron/givebutter-tier-drift-check", schedule: "0 13 * * *" },   // daily 13:00 UTC
```

- [ ] **Step 13.4: Commit**

```bash
git add src/app/api/cron/givebutter-catalog-sync/ src/app/api/cron/givebutter-tier-drift-check/ vercel.ts
git commit -m "feat(givebutter): daily catalog sync + tier drift cron"
```

---

## Task 14: Env vars

**Files:**
- Modify: `.env.example`

- [ ] **Step 14.1: Add env vars**

Append to `.env.example`:

```bash
# Givebutter API integration (Phase 1 onwards)
GIVEBUTTER_API_TOKEN=  # from team 1Password — workspace-wide Bearer token
GIVEBUTTER_WEBHOOK_ID=YOUR_GIVEBUTTER_WEBHOOK_ID  # active "Waffles2" webhook
GIVEBUTTER_API_READONLY=true  # local dev safety: blocks mutating methods. Set false to enable writes.
```

- [ ] **Step 14.2: Set local dev secrets**

Get `GIVEBUTTER_API_TOKEN` from team 1Password, add to local `.env.local`. Restart `pnpm dev`.

- [ ] **Step 14.3: Smoke test the settings page**

Open `http://localhost:3000/admin/settings/givebutter`. Sign in as admin/finance. Page should render with 0 campaigns initially. Set `GIVEBUTTER_API_READONLY=false` temporarily, click "Sync catalog from Givebutter". Expect: campaign count populates. Revert `GIVEBUTTER_API_READONLY=true` after testing.

- [ ] **Step 14.4: Commit**

```bash
git add .env.example
git commit -m "chore: add Givebutter env vars to .env.example"
```

- [ ] **Step 14.5: Set production env vars in Vercel**

Manual step. In Vercel project → Settings → Environment Variables:
- `GIVEBUTTER_API_TOKEN` (Production + Preview): from 1Password.
- `GIVEBUTTER_WEBHOOK_ID` (Production + Preview): `YOUR_GIVEBUTTER_WEBHOOK_ID`.
- `GIVEBUTTER_API_READONLY` (Production + Preview): unset (defaults to writable). Set to `true` in Preview if desired.

---

## Task 15: Deno React Email render POC

**Files:**
- Create: `supabase/functions/_shared/email-render-poc.ts`

- [ ] **Step 15.1: Locate a simple template to test**

Run: `ls src/lib/email/templates/`
Expected: includes `payment-confirmation.tsx`.

- [ ] **Step 15.2: Write the POC**

```ts
// supabase/functions/_shared/email-render-poc.ts
// POC: prove that React Email templates render in a Deno Edge Function.
// Outcome decides whether Phase 1 step 4b uses (a) direct imports OR (b) producer-rendered HTML strings.

import { render } from "https://esm.sh/@react-email/render@latest";
import React from "https://esm.sh/react@18.3.1";

// Note: the actual PaymentConfirmationEmail can't be imported from `src/` cross-runtime.
// For the POC, inline a minimal email mirroring its structure.
const TestEmail = () =>
  React.createElement("html", null,
    React.createElement("body", null,
      React.createElement("h1", null, "Payment received"),
      React.createElement("p", null, "Thanks for your $400 payment."),
    ),
  );

export async function runPoc(): Promise<{ ok: boolean; html?: string; error?: string }> {
  try {
    const html = await render(React.createElement(TestEmail));
    return { ok: html.length > 0, html: html.slice(0, 200) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
```

- [ ] **Step 15.3: Run the POC locally via Supabase functions serve**

```bash
supabase functions serve --no-verify-jwt
# In another shell:
curl http://127.0.0.1:54321/functions/v1/_shared/email-render-poc
```

If `runPoc()` returns `{ ok: true }`, **DECISION**: proceed with Task 16 (DI refactor with direct imports). If it errors, **DECISION**: redesign Task 16 to pass pre-rendered HTML strings via the queue message body instead.

- [ ] **Step 15.4: Document the outcome**

Append a line to `docs/superpowers/specs/2026-06-03-givebutter-direct-api-integration-design.md` "Open questions" section recording the POC result.

- [ ] **Step 15.5: Commit**

```bash
git add supabase/functions/_shared/email-render-poc.ts docs/superpowers/specs/
git commit -m "chore(givebutter): Deno React Email render POC + decision recorded"
```

---

## Task 16: Processor extraction — types

**Files:**
- Create: `src/lib/givebutter/processors/types.ts`

- [ ] **Step 16.1: Define the shared `Deps` interface**

```ts
// src/lib/givebutter/processors/types.ts
import type { SupabaseClient } from "@supabase/supabase-js";

import type { sendEmail } from "@/lib/email/client";
import type { sendPush } from "@/lib/notifications/push";
import type { Database } from "@/types/database";

export interface ProcessorDeps {
  admin: SupabaseClient<Database>;
  sendEmail: typeof sendEmail;
  sendPush: typeof sendPush;
  logInfo: (msg: string, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
  logError: (err: unknown, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
  logWarning: (msg: string, ctx?: { action?: string; extra?: Record<string, unknown> }) => void;
}

export interface ProcessorResult {
  success: boolean;
  userId?: string;
  refund?: boolean;
  skipped?: boolean;
}
```

- [ ] **Step 16.2: Verify typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`

- [ ] **Step 16.3: Commit**

```bash
git add src/lib/givebutter/processors/types.ts
git commit -m "feat(givebutter): processor Deps interface"
```

---

## Task 17: Extract `processGivebutterPayment` into pure function

**Files:**
- Create: `src/lib/givebutter/processors/process-payment.ts`
- Create: `src/lib/givebutter/processors/process-payment.test.ts`

- [ ] **Step 17.1: Copy + adapt existing `processGivebutterPayment`**

Read `src/lib/webhooks/givebutter.ts` lines 506-925 (the `processGivebutterPayment` function). Replicate the function in `src/lib/givebutter/processors/process-payment.ts` with the following changes:
- Function signature: `export async function processGivebutterPayment(deps: ProcessorDeps, payload: GivebutterPayload, rawPayload: string, existingLogId?: string): Promise<ProcessorResult>`.
- Replace `const admin = createServiceClient()` with `const { admin, sendEmail, sendPush, logInfo, logError } = deps`.
- Replace every `logError(...)` / `logInfo(...)` / `logWarning(...)` call to use `deps.logError` / etc.
- Replace `sendEmail(...)` call with `deps.sendEmail(...)`.
- Replace `sendPush(...)` call with `deps.sendPush(...)`.
- Replace `identifyFromDb(...)` call: leave the import + call as-is for now (analytics is best-effort; cross-runtime port can come later).
- Replace `track(...)` call: leave as-is for the same reason.

The body of the function is unchanged otherwise.

- [ ] **Step 17.2: Write a regression test**

Create `src/lib/givebutter/processors/process-payment.test.ts`. Mirror the existing `src/lib/webhooks/givebutter.test.ts` test for the happy-path payment, but invoking the new pure function with mocked `Deps`:

```ts
import { describe, expect, it, vi } from "vitest";

import { processGivebutterPayment } from "./process-payment";
import type { ProcessorDeps } from "./types";

vi.mock("@/lib/analytics", () => ({
  EVENTS: { PAYMENT_RECEIVED: "Payment Received" },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/email/templates/payment-confirmation", () => ({
  PaymentConfirmationEmail: vi.fn(() => "mock"),
}));
vi.mock("@/lib/email/templates/donation-thanks", () => ({
  DonationThanksEmail: vi.fn(() => "mock"),
}));
vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn().mockResolvedValue({ subject: "S", baseContent: null, templateContent: null }),
}));
vi.mock("@/lib/payments/activate-if-paid", () => ({ activateIfPaid: vi.fn().mockResolvedValue(false) }));
vi.mock("@/lib/payments/member-dues-status", () => ({
  getMemberDuesStatus: vi.fn().mockResolvedValue({ data: { has_paid_base_dues: false }, error: null }),
}));
vi.mock("@/lib/app-url", () => ({ getAppUrl: () => "http://localhost:3000" }));

function makeDeps(supabase: unknown): ProcessorDeps {
  return {
    // biome-ignore lint/suspicious/noExplicitAny: test double
    admin: supabase as any,
    sendEmail: vi.fn().mockResolvedValue({ success: true }),
    sendPush: vi.fn().mockResolvedValue(undefined),
    logInfo: vi.fn(),
    logError: vi.fn(),
    logWarning: vi.fn(),
  };
}

describe("processGivebutterPayment (extracted)", () => {
  it.todo("returns success on a minimal happy-path payment — port from src/lib/webhooks/givebutter.test.ts");
});
```

The full test is ported from the existing `src/lib/webhooks/givebutter.test.ts`. The implementer mirrors at least one happy-path test to prove behavioral parity.

- [ ] **Step 17.3: Verify typecheck + tests**

Run: `npx tsc --noEmit -p tsconfig.json && pnpm vitest run src/lib/givebutter/processors/process-payment.test.ts`
Expected: PASS.

- [ ] **Step 17.4: Commit**

```bash
git add src/lib/givebutter/processors/process-payment.ts src/lib/givebutter/processors/process-payment.test.ts
git commit -m "refactor(givebutter): extract processGivebutterPayment with deps injection"
```

---

## Task 18: Extract `processGivebutterTicket`

**Files:**
- Create: `src/lib/givebutter/processors/process-ticket.ts`
- Create: `src/lib/givebutter/processors/process-ticket.test.ts`

- [ ] **Step 18.1: Copy + adapt**

Same recipe as Task 17 applied to `processGivebutterTicket` (lines 293-504 of `src/lib/webhooks/givebutter.ts`). Signature: `export async function processGivebutterTicket(deps: ProcessorDeps, payload: GivebutterTicketPayload, rawPayload: string, existingLogId?: string): Promise<ProcessorResult>`.

The `createMemberFromTicket` helper (lines 166-291) is also moved into this file as a local helper. Update its calls to use `deps.admin` etc.

- [ ] **Step 18.2: Port one happy-path test** following the same shape as Task 17.

- [ ] **Step 18.3: Verify + commit**

```bash
pnpm vitest run src/lib/givebutter/processors/process-ticket.test.ts
git add src/lib/givebutter/processors/process-ticket.ts src/lib/givebutter/processors/process-ticket.test.ts
git commit -m "refactor(givebutter): extract processGivebutterTicket with deps injection"
```

---

## Task 19: Extract `applyRefundToPayment`

**Files:**
- Create: `src/lib/givebutter/processors/apply-refund.ts`
- Create: `src/lib/givebutter/processors/apply-refund.test.ts`

- [ ] **Step 19.1: Copy + adapt**

Same recipe applied to `applyRefundToPayment` + `processRefund` (lines 938-1058 of `src/lib/webhooks/givebutter.ts`). Signature: `export async function applyRefundToPayment(deps: ProcessorDeps, paymentId: string, payer: RefundPayer, refundedAt: string, transactionId?: string, amount?: number): Promise<{ skipped: boolean }>`.

Replace `notifyAdminsOfMemberChange(...)` call: keep import + call as-is for now (Phase 3 will refactor).

- [ ] **Step 19.2: Port one happy-path test.**

- [ ] **Step 19.3: Verify + commit**

```bash
pnpm vitest run src/lib/givebutter/processors/apply-refund.test.ts
git add src/lib/givebutter/processors/apply-refund.ts src/lib/givebutter/processors/apply-refund.test.ts
git commit -m "refactor(givebutter): extract applyRefundToPayment with deps injection"
```

---

## Task 20: Wire Next webhook route to extracted processors

**Files:**
- Modify: `src/lib/webhooks/givebutter.ts`

- [ ] **Step 20.1: Replace internal definitions with thin wrappers**

In `src/lib/webhooks/givebutter.ts`, **replace** the bodies of `processGivebutterPayment`, `processGivebutterTicket`, and `applyRefundToPayment` with calls to the extracted versions. Keep the original exported names so existing callers continue to work:

```ts
import { processGivebutterPayment as processPaymentImpl } from "@/lib/givebutter/processors/process-payment";
import { processGivebutterTicket as processTicketImpl } from "@/lib/givebutter/processors/process-ticket";
import { applyRefundToPayment as applyRefundImpl } from "@/lib/givebutter/processors/apply-refund";
import { sendEmail } from "@/lib/email/client";
import { sendPush } from "@/lib/notifications/push";
import { logInfo, logError, logWarning } from "@/lib/errors/logger";

function nextDeps() {
  return {
    admin: createServiceClient(),
    sendEmail,
    sendPush,
    logInfo,
    logError,
    logWarning,
  };
}

export async function processGivebutterPayment(payload: GivebutterPayload, rawPayload: string, existingLogId?: string) {
  return processPaymentImpl(nextDeps(), payload, rawPayload, existingLogId);
}
export async function processGivebutterTicket(payload: GivebutterTicketPayload, rawPayload: string, existingLogId?: string) {
  return processTicketImpl(nextDeps(), payload, rawPayload, existingLogId);
}
export async function applyRefundToPayment(admin: ReturnType<typeof createServiceClient>, paymentId: string, payer: RefundPayer, refundedAt: string, transactionId?: string, amount?: number) {
  return applyRefundImpl({ ...nextDeps(), admin }, paymentId, payer, refundedAt, transactionId, amount);
}
```

Delete the duplicated function bodies. Keep `categorizeGivebutterLineItem`, `determineGivebutterDuesType`, and the Zod schemas in place — they're still imported elsewhere.

- [ ] **Step 20.2: Run the existing webhook test suite**

Run: `pnpm vitest run src/lib/webhooks/givebutter.test.ts`
Expected: **126/126 PASS** (no regressions). If anything fails, fix before continuing.

- [ ] **Step 20.3: Run the full suite to confirm no broader breakage**

Run: `pnpm vitest run`
Expected: green.

- [ ] **Step 20.4: Commit**

```bash
git add src/lib/webhooks/givebutter.ts
git commit -m "refactor(givebutter): webhook route delegates to extracted processors"
```

---

## Task 21: Supabase Edge Function — `givebutter-queue-consumer` (idle)

**Files:**
- Create: `supabase/functions/givebutter-queue-consumer/index.ts`
- Create: `supabase/functions/givebutter-queue-consumer/deno.json`

- [ ] **Step 21.1: Write the consumer**

```ts
// supabase/functions/givebutter-queue-consumer/index.ts
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VT_SECONDS = 300;
const BATCH_SIZE = 10;

interface QueueMessage {
  msg_id: number;
  read_ct: number;
  message: unknown;
}

const QUEUES = ["gb_webhook_replay", "gb_refund_apply", "gb_orphan_code_cleanup"] as const;

async function readQueue(supabase: ReturnType<typeof createClient>, queue: string): Promise<QueueMessage[]> {
  // biome-ignore lint/suspicious/noExplicitAny: pgmq types not in supabase-js
  const { data, error } = await (supabase.schema("pgmq") as any).rpc("read", {
    queue_name: queue,
    vt: VT_SECONDS,
    qty: BATCH_SIZE,
  });
  if (error) {
    console.error(`pgmq.read failed on ${queue}:`, error);
    return [];
  }
  return (data ?? []) as QueueMessage[];
}

async function processMessage(supabase: ReturnType<typeof createClient>, queue: string, msg: QueueMessage): Promise<{ ok: boolean; permanent: boolean }> {
  // Phase 1: idle consumer. No producers exist yet. Just log + delete to prove plumbing works.
  console.log(`[${queue}] received msg_id=${msg.msg_id} read_ct=${msg.read_ct}`, msg.message);
  // biome-ignore lint/suspicious/noExplicitAny: pgmq types
  await (supabase.schema("pgmq") as any).rpc("delete", { queue_name: queue, msg_id: msg.msg_id });
  return { ok: true, permanent: false };
}

Deno.serve(async () => {
  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);
  const summary: Record<string, number> = {};

  for (const queue of QUEUES) {
    const messages = await readQueue(supabase, queue);
    summary[queue] = messages.length;
    for (const msg of messages) {
      await processMessage(supabase, queue, msg);
    }
  }

  return new Response(JSON.stringify({ ok: true, summary }), {
    headers: { "Content-Type": "application/json" },
  });
});
```

- [ ] **Step 21.2: Add deno.json**

```json
{
  "imports": {
    "@supabase/supabase-js": "https://esm.sh/@supabase/supabase-js@2"
  }
}
```

- [ ] **Step 21.3: Deploy locally**

```bash
supabase functions serve givebutter-queue-consumer --no-verify-jwt
```

- [ ] **Step 21.4: Enqueue a test message via SQL**

```bash
supabase db reset --no-seed   # if needed for a clean slate; otherwise skip
psql "$(supabase status --output env | grep DATABASE_URL | cut -d'=' -f2-)" -c \
  "SELECT pgmq.send('gb_webhook_replay', '{\"webhook_log_id\":\"00000000-0000-0000-0000-000000000000\"}'::jsonb);"
```

- [ ] **Step 21.5: Invoke the function**

```bash
curl -s http://127.0.0.1:54321/functions/v1/givebutter-queue-consumer
```

Expected: response body shows `{"ok":true,"summary":{"gb_webhook_replay":1,"gb_refund_apply":0,"gb_orphan_code_cleanup":0}}`. Server log shows the test message body printed.

- [ ] **Step 21.6: Schedule via pg_cron**

```sql
SELECT cron.schedule(
  'givebutter-queue-consumer',
  '* * * * *',
  $$ SELECT net.http_get('https://<project-ref>.supabase.co/functions/v1/givebutter-queue-consumer') $$
);
```

Use the production project ref. This is a manual step performed during Phase 1 rollout.

- [ ] **Step 21.7: Commit**

```bash
git add supabase/functions/givebutter-queue-consumer/
git commit -m "feat(givebutter): idle Edge Function queue consumer"
```

---

## Task 22: End-to-end smoke test + Phase 1 completion checklist

- [ ] **Step 22.1: Verify all tests green**

Run: `pnpm vitest run`
Expected: zero failures.

- [ ] **Step 22.2: Verify typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: clean.

- [ ] **Step 22.3: Verify biome**

Run: `npx biome check`
Expected: clean (or only project-pre-existing warnings).

- [ ] **Step 22.4: Manual smoke — admin settings page**

Hit `/admin/settings/givebutter`. Click "Sync catalog". Open the tier picker and pick Base Dues + the W&H Base Dues item. Save. Reload page; confirm tier shows as set.

- [ ] **Step 22.5: Manual smoke — webhook still works**

Trigger a test webhook via Givebutter dashboard "test" flow or by re-sending the local fixture. Confirm `processGivebutterPayment` runs (check `webhook_logs` for the new row in `processed` state).

- [ ] **Step 22.6: Final phase-1 commit + push**

```bash
git status     # confirm clean
git log --oneline origin/main..HEAD   # review all phase-1 commits
git push origin main:fix/gb-phase1-foundation   # or create a branch
gh pr create --title "Givebutter Phase 1 — Foundation" --body "..."
```

---

## Phase 1 done when:
- All tests green (`pnpm vitest run`).
- Typecheck + biome clean.
- Admin settings page renders, sync + tier picker work in local + Vercel preview.
- Webhook route's existing test suite passes against the extracted processors (proves DI refactor didn't break behavior).
- Edge Function consumer accepts a manually-enqueued test message in local and prod (smoke).
- `GIVEBUTTER_API_TOKEN` + `GIVEBUTTER_WEBHOOK_ID` set in Vercel for all envs.

**Phase 2 (backfill) is unblocked at this point.**
