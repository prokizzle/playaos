# Givebutter Outbound API Client + Webhook Re-home — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the outbound Givebutter HTTP client, re-home the per-org webhook receiver (deleted in #574, previously PLA-656 #518), and add portal-data helpers for campaign + discount code operations — Phase 1 of deep Givebutter integration.

**Architecture:** A typed HTTP client in `@playa-os/portal-infra` wrapping `api.givebutter.com/v1/` (Bearer auth via per-org `givebutter_integrations.api_key`). The existing per-org webhook route (PLA-656, deleted in #574) is recovered and re-homed into `services/api`. Portal-data helpers layer on top of the HTTP client for specific surfaces (campaigns, discount codes). ADR-032 pattern (db-injected, Result-returning).

**Tech Stack:** TypeScript, Zod (response validation), Vitest, Hono, Supabase.

**Spec:** `docs/superpowers/specs/2026-06-06-givebutter-api-surfaces.md`
**Recovery ref:** git `86229f19` (PLA-656 #518 — per-org webhook resolution)

---

## File Structure

- **Create** `packages/portal-infra/src/integrations/givebutter/client.ts` — typed HTTP client with `list`/`create`/`update`/`delete` for each surface.
- **Create** `packages/portal-infra/src/integrations/givebutter/client.test.ts` — client tests.
- **Create** `services/api/src/api/webhooks/givebutter.ts` — Hono webhook route (recovered from `86229f19:src/app/api/webhooks/givebutter/route.ts`).
- **Create** `services/api/src/api/webhooks/__tests__/givebutter.test.ts` — webhook route tests.
- **Modify** `services/api/src/index.ts` — mount the webhook route.
- **Modify** `packages/portal-infra/src/webhooks/` — re-home `verifyGivebutterSignature` from deleted `src/lib/webhooks/verify-signature.ts`.
- **Create** `packages/portal-data/src/givebutter/campaigns.ts` — campaign-list + discount-code helpers.
- **Create** `packages/portal-data/src/givebutter/campaigns.test.ts` — tests.

### Reference facts (verified)
- `givebutter_integrations` table EXISTS in live DB and Drizzle schema (`packages/db/src/schema/schema.ts:245`). Columns: `id`, `orgId`, `apiKey`, `webhookSecret`, `isActive`, `createdAt`, `updatedAt`. Unique on `orgId`. Admin-only RLS.
- `verifyGivebutterSignature(payload, signature, secret)` from git `86229f19` — Givebutter sends the webhook secret **verbatim** in the `signature` header (not HMAC). Constant-time comparison via `timingSafeEqual`.
- Givebutter API base: `https://api.givebutter.com/v1/`, auth: `Authorization: Bearer <api_key>`.
- No existing outbound HTTP client pattern in portal-infra.

---

## Task 1: Givebutter HTTP client

**Files:**
- Create: `packages/portal-infra/src/integrations/givebutter/client.ts`
- Create: `packages/portal-infra/src/integrations/givebutter/client.test.ts`

**Step 1: Write the failing test**

Create `packages/portal-infra/src/integrations/givebutter/client.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGivebutterClient } from "./client";

beforeEach(() => {
  vi.restoreAllMocks();
});

function mockFetch(status: number, body: unknown) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

describe("createGivebutterClient", () => {
  it("lists campaigns with Bearer auth", async () => {
    mockFetch(200, { data: [{ id: 1, title: "Camp" }], links: {}, meta: {} });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.campaigns.list();
    expect(result.data).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith("https://api.givebutter.com/v1/campaigns", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer gb_key_123" }),
    }));
  });

  it("creates a discount code", async () => {
    mockFetch(200, { data: { id: 5, code: "EARLY25", type: "percentage", amount: 25 } });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.campaigns.discountCodes.create(1, { code: "EARLY25", type: "percentage", amount: 25, active: true });
    expect(result.code).toBe("EARLY25");
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("https://api.givebutter.com/v1/campaigns/1/discount-codes");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toMatchObject({ code: "EARLY25", type: "percentage", amount: 25 });
  });

  it("throws on non-2xx responses", async () => {
    mockFetch(422, { message: "Validation error", errors: { title: ["required"] } });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    await expect(client.campaigns.create({ title: "", type: "fundraise" })).rejects.toMatchObject({ status: 422 });
  });
});
```

**Step 2: Run → verify FAIL**

Run: `npx vitest run packages/portal-infra/src/integrations/givebutter/client.test.ts`

**Step 3: Implement the client**

Create `packages/portal-infra/src/integrations/givebutter/client.ts`:

```ts
const BASE_URL = "https://api.givebutter.com/v1";

class GivebutterApiError extends Error {
  constructor(public status: number, message: string, public errors?: unknown) {
    super(message);
    this.name = "GivebutterApiError";
  }
}

async function request<T>(
  apiKey: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE_URL}${path}`, init);
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new GivebutterApiError(res.status, errorBody.message ?? "Givebutter API error", errorBody.errors);
  }
  return res.json() as Promise<T>;
}

function crud<T, C = T>(path: string) {
  return (apiKey: string) => ({
    list: (params?: Record<string, string>): Promise<{ data: T[]; links: unknown; meta: unknown }> =>
      request(apiKey, "GET", path + (params ? "?" + new URLSearchParams(params).toString() : "")),
    get: (id: number): Promise<{ data: T }> =>
      request(apiKey, "GET", `${path}/${id}`),
    create: (body: Omit<C, "id">): Promise<{ data: T }> =>
      request(apiKey, "POST", path, body),
    update: (id: number, body: Partial<C>): Promise<{ data: T }> =>
      request(apiKey, "PUT", `${path}/${id}`, body),
    delete: (id: number): Promise<void> =>
      request(apiKey, "DELETE", `${path}/${id}`),
  });
}

export function createGivebutterClient(opts: { apiKey: string }) {
  const { apiKey } = opts;
  return {
    campaigns: {
      ...crud("/campaigns")(apiKey),
      discountCodes: {
        list: (campaignId: number) => request(apiKey, "GET", `/campaigns/${campaignId}/discount-codes`),
        get: (campaignId: number, id: number) => request(apiKey, "GET", `/campaigns/${campaignId}/discount-codes/${id}`),
        create: (campaignId: number, body: Record<string, unknown>) => request(apiKey, "POST", `/campaigns/${campaignId}/discount-codes`, body),
        update: (campaignId: number, id: number, body: Record<string, unknown>) => request(apiKey, "PUT", `/campaigns/${campaignId}/discount-codes/${id}`, body),
        delete: (campaignId: number, id: number) => request(apiKey, "DELETE", `/campaigns/${campaignId}/discount-codes/${id}`),
      },
      tickets: {
        list: (campaignId: number) => request(apiKey, "GET", `/campaigns/${campaignId}/items/tickets`),
        get: (campaignId: number, id: number) => request(apiKey, "GET", `/campaigns/${campaignId}/items/tickets/${id}`),
        create: (campaignId: number, body: Record<string, unknown>) => request(apiKey, "POST", `/campaigns/${campaignId}/items/tickets`, body),
      },
    },
    transactions: {
      ...crud("/transactions")(apiKey),
    },
  };
}

export { GivebutterApiError };
export type GivebutterClient = ReturnType<typeof createGivebutterClient>;
```

**Step 4: Run → verify PASS**

**Step 5: Commit**

```bash
git add packages/portal-infra/src/integrations/givebutter/client.ts packages/portal-infra/src/integrations/givebutter/client.test.ts
git commit -m "feat(givebutter): outbound HTTP client — campaigns, discount codes, tickets, transactions"
```

---

## Task 2: Re-home webhook signature verifier

**Files:**
- Create: `packages/portal-infra/src/webhooks/givebutter.ts`

**Step 1: Recover from git**

```bash
mkdir -p packages/portal-infra/src/webhooks
git show 86229f19:src/lib/webhooks/verify-signature.ts > packages/portal-infra/src/webhooks/givebutter.ts
```

Keep only the `verifyGivebutterSignature` function. Delete `verifyCrowdedSignature` (it's a different integration). Add a module-level comment noting the recovery source.

**Step 2: Commit**

```bash
git add packages/portal-infra/src/webhooks/givebutter.ts
git commit -m "feat(givebutter): re-home webhook signature verifier (PLA-656 recovery)"
```

---

## Task 3: Re-home per-org webhook route

**Files:**
- Create: `services/api/src/api/webhooks/givebutter.ts`
- Create: `services/api/src/api/webhooks/__tests__/givebutter.test.ts`
- Modify: `services/api/src/index.ts`

**Step 1: Recover the deleted route from git**

```bash
mkdir -p services/api/src/api/webhooks services/api/src/api/webhooks/__tests__
git show 86229f19:src/app/api/webhooks/givebutter/route.ts > services/api/src/api/webhooks/givebutter.ts
```

**Step 2: Adapt to Hono**

Convert the Next.js `Route Handler` to a Hono route:
- Replace `request: NextRequest` with `c.req.raw as unknown as NextRequest`
- Replace `apiError`/`apiSuccess` with `c.json({ error }, status)` / `c.json(data, status)`
- Replace `embedApiHeaders()` with none (global CORS handles it)
- Mount at `app.route("/api/webhooks/givebutter", givebutterWebhook)` in `services/api/src/index.ts`

**Step 3: Write route tests**

Create `services/api/src/api/webhooks/__tests__/givebutter.test.ts`:
- Mock `dbAdmin.query.givebutterIntegrations.findFirst` → returns integration row
- Mock `verifyGivebutterSignature` → true
- Mock `processGivebutterPayment` / `processGivebutterTicket`
- Test: 200 on valid webhook with matching secret; 401 when signature doesn't match any org; 400 when `signature` header is missing

**Step 4: Mount in index.ts**

Add `app.route("/api/webhooks/givebutter", givebutterWebhook);` in `services/api/src/index.ts`.

**Step 5: Verify + commit**

```bash
npx vitest run services/api/src/api/webhooks services/api/src/index.ts
pnpm --filter @playa-os/api run build
git add services/api/src/api/webhooks services/api/src/index.ts
git commit -m "feat(api): re-home Givebutter per-org webhook receiver (PLA-656 recovery)"
```

---

## Task 4: Portal-data campaign + discount code helpers

**Files:**
- Create: `packages/portal-data/src/givebutter/campaigns.ts`
- Create: `packages/portal-data/src/givebutter/campaigns.test.ts`

**Step 1: Write failing tests**

Create `packages/portal-data/src/givebutter/campaigns.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";
import { createDiscountCodeForOrg, listCampaignsForOrg } from "./campaigns";

vi.mock("@playa-os/portal-infra/integrations/givebutter/client", () => ({
  createGivebutterClient: () => ({
    campaigns: {
      list: vi.fn().mockResolvedValue({ data: [{ id: 1, title: "Camp" }] }),
      discountCodes: {
        create: vi.fn().mockResolvedValue({ data: { id: 5, code: "EARLY25" } }),
      },
    },
  }),
}));

const dbMock = { query: { givebutterIntegrations: { findFirst: vi.fn() } } };

describe("listCampaignsForOrg", () => {
  it("returns campaigns when integration is active", async () => {
    (dbMock.query.givebutterIntegrations.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({ apiKey: "k", isActive: true });
    const result = await listCampaignsForOrg({ db: dbMock as never, orgId: "org-1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
  });

  it("returns not_found when integration is not set up", async () => {
    (dbMock.query.givebutterIntegrations.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const result = await listCampaignsForOrg({ db: dbMock as never, orgId: "org-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_found");
  });
});
```

**Step 2: Run → verify FAIL**

**Step 3: Implement**

Create `packages/portal-data/src/givebutter/campaigns.ts`:

```ts
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type { DbSchema } from "@playa-os/db/client";
import { givebutterIntegrations } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { createGivebutterClient, type GivebutterApiError } from "@playa-os/portal-infra/integrations/givebutter/client";
import { eq } from "drizzle-orm";

type Db = PostgresJsDatabase<DbSchema>;

type GbResult<T> = { ok: true; value: T } | { ok: false; code: "not_found" | "integration_inactive" | "internal"; error: string };

async function getApiKey(db: Db, orgId: string): Promise<string | null> {
  const row = await db.query.givebutterIntegrations.findFirst({
    where: eq(givebutterIntegrations.orgId, orgId),
    columns: { apiKey: true, isActive: true },
  });
  if (!row || !row.isActive) return null;
  return row.apiKey;
}

export async function listCampaignsForOrg(input: { db: Db; orgId: string }): Promise<GbResult<unknown[]>> {
  const { db, orgId } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const client = createGivebutterClient({ apiKey });
    const result = await client.campaigns.list();
    return { ok: true, value: result.data };
  } catch (err) {
    logError(err, { action: "givebutter/listCampaigns", extra: { orgId } });
    return { ok: false, code: "internal", error: "Failed to list campaigns" };
  }
}

export async function createDiscountCodeForOrg(input: {
  db: Db;
  orgId: string;
  campaignId: number;
  code: string;
  type: string;
  amount: number;
  active?: boolean;
}): Promise<GbResult<unknown>> {
  const { db, orgId, campaignId, ...codeData } = input;
  try {
    const apiKey = await getApiKey(db, orgId);
    if (!apiKey) return { ok: false, code: "not_found", error: "Givebutter integration not configured or inactive" };
    const client = createGivebutterClient({ apiKey });
    const result = await client.campaigns.discountCodes.create(campaignId, codeData);
    return { ok: true, value: (result as { data: unknown })["data"] };
  } catch (err) {
    logError(err, { action: "givebutter/createDiscountCode", extra: { orgId, campaignId } });
    return { ok: false, code: "internal", error: "Failed to create discount code" };
  }
}
```

**Step 4: Run → verify PASS**

**Step 5: Commit**

```bash
git add packages/portal-data/src/givebutter
git commit -m "feat(givebutter): portal-data campaign list + discount code create helpers"
```

---

## Task 5: Full verification

**Files:** none

- [ ] **Step 1: Run affected suites**
```bash
npx vitest run packages/portal-infra/src/integrations packages/portal-infra/src/webhooks services/api/src/api/webhooks packages/portal-data/src/givebutter
```
Expected: all PASS.

- [ ] **Step 2: Build services/api**
```bash
pnpm --filter @playa-os/api run build
```
Expected: `Compiled successfully` + `Finished TypeScript`.

- [ ] **Step 3: Lint + biome**
```bash
npx biome check packages/portal-infra/src/integrations packages/portal-infra/src/webhooks services/api/src/api packages/portal-data/src/givebutter
```
Expected: clean.

---

## Post-implementation (Phase 2-3, out of scope)

- Admin UI for Givebutter connection (Slice 3 PLA-657)
- Ticket create helpers
- Transaction reconciliation
- Contacts sync
- PlayaOS controllers that orchestrate campaign/ticket/discount lifecycle
