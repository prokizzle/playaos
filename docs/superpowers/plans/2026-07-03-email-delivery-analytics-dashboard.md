# Email delivery-analytics dashboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `npx skills use Finesssee/linear-cli@subagent-driven-development` (recommended) or `npx skills use Finesssee/linear-cli@executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Every task must include Dependencies, Verification, Approval Gate, and Linear Sync instructions.

**Goal:** A read-only admin delivery-analytics dashboard that aggregates the `email_logs` delivery-status columns PLA-798 shipped into delivery/bounce/complaint rates.

**Architecture:** A pure `computeDeliveryStats(rows)` reducer + two org+date-scoped Drizzle queries (`getEmailDeliveryStats`, `getRecentSuppressions`) co-located under the new `admin/email/analytics/` route, consumed by an admin-only server-component page (KPI cards, bounce-rate warning, per-type table, recent-suppressions list). No migration, no new infra.

**Tech Stack:** Next.js App Router (server components), Drizzle ORM (`@playa-os/db`), `requireAdminContext` (`@playa-os/portal-auth`), Vitest, daisyUI/Tailwind.

**Spec:** `docs/superpowers/specs/2026-07-03-email-delivery-analytics-dashboard-design.md` · **Linear:** [PLA-799](https://linear.app/feelingmindful/issue/PLA-799)

---

## File structure

| File | Responsibility | Tested |
|---|---|---|
| `apps/portal/src/app/admin/email/analytics/delivery-stats.ts` | pure `computeDeliveryStats` + types + `getEmailDeliveryStats` / `getRecentSuppressions` queries | vitest |
| `apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts` | reducer rate math + query scoping | vitest |
| `apps/portal/src/app/admin/email/analytics/page.tsx` | admin server-component dashboard | — |
| `apps/portal/src/app/admin/email/analytics/page-auth.test.tsx` | admin gate | vitest |
| `apps/portal/src/app/admin/email/page.tsx` (modify) | add "Analytics" link | — |

**Placement note:** the query lives in the app (not `packages/portal-data`) so it can reuse `parseDateBoundaries` from `../delivery/delivery-filters-helpers` (portal-data cannot import from the app). This also matches the repo pattern (admin queries live in `apps/portal`).

---

### Task 1: Pure `computeDeliveryStats` reducer + types

**Files:**
- Create: `apps/portal/src/app/admin/email/analytics/delivery-stats.ts`
- Test: `apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`

**Dependencies:** None

**Verification:** `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-799 with the vitest pass output.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { computeDeliveryStats, type StatusCountRow } from "./delivery-stats";

describe("computeDeliveryStats", () => {
  const rows: StatusCountRow[] = [
    { emailType: "payment_confirmation", status: "delivered", count: 8 },
    { emailType: "payment_confirmation", status: "bounced", count: 2 },
    { emailType: "application_approved", status: "delivered", count: 4 },
    { emailType: "application_approved", status: "complained", count: 1 },
    { emailType: "application_approved", status: "deferred", count: 1 },
  ];

  it("totals + rates over all rows (bounce = permanent only, deferred excluded)", () => {
    const s = computeDeliveryStats(rows);
    expect(s.total).toBe(16);
    expect(s.delivered).toBe(12);
    expect(s.bounced).toBe(2);
    expect(s.complained).toBe(1);
    expect(s.deferred).toBe(1);
    expect(s.deliveryRate).toBeCloseTo(12 / 16);
    expect(s.bounceRate).toBeCloseTo(2 / 16);
    expect(s.complaintRate).toBeCloseTo(1 / 16);
  });

  it("groups per email_type with sent = total for that type", () => {
    const s = computeDeliveryStats(rows);
    const pay = s.byType.find((t) => t.emailType === "payment_confirmation");
    expect(pay).toEqual({ emailType: "payment_confirmation", sent: 10, delivered: 8, bounced: 2, complained: 0 });
  });

  it("returns zero rates when there are no rows", () => {
    const s = computeDeliveryStats([]);
    expect(s.total).toBe(0);
    expect(s.deliveryRate).toBe(0);
    expect(s.bounceRate).toBe(0);
    expect(s.complaintRate).toBe(0);
    expect(s.byType).toEqual([]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`
Expected: FAIL — cannot find module `./delivery-stats`.

- [ ] **Step 3: Write the reducer + types (queries added in Task 2 — leave the imports out for now)**

```ts
export interface StatusCountRow {
  emailType: string;
  status: string;
  count: number;
}

export interface DeliveryTypeRow {
  emailType: string;
  sent: number;
  delivered: number;
  bounced: number;
  complained: number;
}

export interface DeliveryStats {
  total: number;
  delivered: number;
  bounced: number;
  complained: number;
  deferred: number;
  deliveryRate: number;
  bounceRate: number;
  complaintRate: number;
  byType: DeliveryTypeRow[];
}

/** Pure reducer over GROUP BY (email_type, status) count rows.
 *  bounce = status "bounced" (permanent) only; "deferred" (transient) is not a hard bounce. */
export function computeDeliveryStats(rows: StatusCountRow[]): DeliveryStats {
  const totals = { total: 0, delivered: 0, bounced: 0, complained: 0, deferred: 0 };
  const byTypeMap = new Map<string, DeliveryTypeRow>();

  for (const r of rows) {
    totals.total += r.count;
    if (r.status === "delivered") totals.delivered += r.count;
    else if (r.status === "bounced") totals.bounced += r.count;
    else if (r.status === "complained") totals.complained += r.count;
    else if (r.status === "deferred") totals.deferred += r.count;

    const t = byTypeMap.get(r.emailType) ?? { emailType: r.emailType, sent: 0, delivered: 0, bounced: 0, complained: 0 };
    t.sent += r.count;
    if (r.status === "delivered") t.delivered += r.count;
    else if (r.status === "bounced") t.bounced += r.count;
    else if (r.status === "complained") t.complained += r.count;
    byTypeMap.set(r.emailType, t);
  }

  const rate = (n: number) => (totals.total > 0 ? n / totals.total : 0);
  return {
    ...totals,
    deliveryRate: rate(totals.delivered),
    bounceRate: rate(totals.bounced),
    complaintRate: rate(totals.complained),
    byType: [...byTypeMap.values()].sort((a, b) => b.sent - a.sent),
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/admin/email/analytics/delivery-stats.ts apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts
git commit -m "feat(PLA-799): pure computeDeliveryStats reducer + types"
```

---

### Task 2: `getEmailDeliveryStats` + `getRecentSuppressions` queries

**Files:**
- Modify: `apps/portal/src/app/admin/email/analytics/delivery-stats.ts`
- Modify (add tests): `apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`

**Dependencies:** Task 1

**Verification:** `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-799 with the vitest pass output.

- [ ] **Step 1: Write the failing tests (append to the test file)**

Add at the top of the test file (above the existing `describe`):

```ts
import { vi } from "vitest";

const groupBy = vi.fn();
const where = vi.fn(() => ({ groupBy }));
const from = vi.fn(() => ({ where }));
const select = vi.fn(() => ({ from }));
const suppWhere = vi.fn();
const suppOrderBy = vi.fn(() => ({ limit: vi.fn(() => suppWhere()) }));

vi.mock("@playa-os/db/client", () => ({
  db: {
    select: (...a: unknown[]) => select(...a),
  },
}));
```

Add this `describe` block:

```ts
import { getEmailDeliveryStats } from "./delivery-stats";

describe("getEmailDeliveryStats", () => {
  it("scopes to org + date range and reduces the grouped rows", async () => {
    groupBy.mockResolvedValueOnce([
      { emailType: "payment_confirmation", status: "delivered", count: 5 },
      { emailType: "payment_confirmation", status: "bounced", count: 1 },
    ]);
    const s = await getEmailDeliveryStats("org-1", { from: "2026-06-01", to: "2026-06-30" });
    expect(s.total).toBe(6);
    expect(s.delivered).toBe(5);
    expect(s.bounced).toBe(1);
    // org filter + both date bounds present → where() called with a composed condition
    expect(where).toHaveBeenCalled();
    expect(groupBy).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`
Expected: FAIL — `getEmailDeliveryStats` is not exported.

- [ ] **Step 3: Add the query functions to `delivery-stats.ts`**

Add imports at the top of `delivery-stats.ts`:

```ts
import { db } from "@playa-os/db/client";
import { emailLogs, suppressedAddresses } from "@playa-os/db/schema";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";

import { parseDateBoundaries } from "../delivery/delivery-filters-helpers";
```

Append below the reducer:

```ts
const DEFAULT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Aggregate email_logs delivery outcomes for an org over a date window (default last 30 days).
 *  Rows with a null sent_at are excluded by the range bound. */
export async function getEmailDeliveryStats(
  orgId: string,
  range: { from?: string; to?: string },
): Promise<DeliveryStats> {
  const { fromIso, toIso } = parseDateBoundaries(range.from, range.to);
  const from = fromIso ?? new Date(Date.now() - DEFAULT_WINDOW_MS).toISOString();

  const conditions = [eq(emailLogs.orgId, orgId), gte(emailLogs.sentAt, from)];
  if (toIso) conditions.push(lte(emailLogs.sentAt, toIso));

  const rows = await db
    .select({
      emailType: emailLogs.emailType,
      status: emailLogs.status,
      count: sql<number>`count(*)::int`,
    })
    .from(emailLogs)
    .where(and(...conditions))
    .groupBy(emailLogs.emailType, emailLogs.status);

  return computeDeliveryStats(rows as StatusCountRow[]);
}

export interface SuppressionRow {
  address: string;
  reason: string;
  suppressedAt: string | null;
}

/** Most-recently suppressed addresses for the org (the recipient address the email_logs
 *  aggregate lacks). */
export async function getRecentSuppressions(orgId: string, limit = 20): Promise<SuppressionRow[]> {
  return db
    .select({
      address: suppressedAddresses.address,
      reason: suppressedAddresses.reason,
      suppressedAt: suppressedAddresses.suppressedAt,
    })
    .from(suppressedAddresses)
    .where(eq(suppressedAddresses.orgId, orgId))
    .orderBy(desc(suppressedAddresses.suppressedAt))
    .limit(limit);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts`
Expected: PASS (4 tests). If the Drizzle-mock chain shape mismatches (e.g. `orderBy`/`limit`), adjust the mock to match the actual call chain — the source is authoritative.

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/admin/email/analytics/delivery-stats.ts apps/portal/src/app/admin/email/analytics/delivery-stats.test.ts
git commit -m "feat(PLA-799): org+date-scoped email_logs delivery-stats queries"
```

---

### Task 3: Admin analytics page + auth test

**Files:**
- Create: `apps/portal/src/app/admin/email/analytics/page.tsx`
- Test: `apps/portal/src/app/admin/email/analytics/page-auth.test.tsx`

**Dependencies:** Task 2

**Verification:** `pnpm vitest run apps/portal/src/app/admin/email/analytics/page-auth.test.tsx` **and** `pnpm --filter @playa-os/portal run build`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-799 with the auth-test + build result.

- [ ] **Step 1: Write the failing auth test**

```tsx
import { describe, expect, it, vi } from "vitest";

const requireAdminContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: () => requireAdminContext() }));
vi.mock("./delivery-stats", () => ({
  getEmailDeliveryStats: vi.fn().mockResolvedValue({
    total: 0, delivered: 0, bounced: 0, complained: 0, deferred: 0,
    deliveryRate: 0, bounceRate: 0, complaintRate: 0, byType: [],
  }),
  getRecentSuppressions: vi.fn().mockResolvedValue([]),
}));

import AnalyticsPage from "./page";

describe("admin/email/analytics page auth", () => {
  it("rejects non-admins (requireAdminContext throws)", async () => {
    requireAdminContext.mockRejectedValueOnce(new Error("Forbidden"));
    await expect(AnalyticsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("Forbidden");
  });

  it("renders for admins", async () => {
    requireAdminContext.mockResolvedValueOnce({ orgId: "org-1" });
    const el = await AnalyticsPage({ searchParams: Promise.resolve({}) });
    expect(el).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/page-auth.test.tsx`
Expected: FAIL — cannot find module `./page`.

- [ ] **Step 3: Write the page (server component)**

```tsx
import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { ArrowLeft } from "lucide-react";

import { DeliveryFilters } from "../delivery/delivery-filters";
import { getEmailDeliveryStats, getRecentSuppressions } from "./delivery-stats";

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const { orgId } = await requireAdminContext();
  const { from, to } = await searchParams;

  const [stats, suppressions] = await Promise.all([
    getEmailDeliveryStats(orgId, { from, to }),
    getRecentSuppressions(orgId, 20),
  ]);

  const bounceSeverity = stats.bounceRate > 0.05 ? "critical" : stats.bounceRate > 0.02 ? "warning" : "ok";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Link href="/admin/email" className="btn btn-ghost btn-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <h1 className="font-bold text-2xl">Email Delivery Analytics</h1>
      </div>

      <DeliveryFilters />

      {bounceSeverity !== "ok" && (
        <div className={`alert ${bounceSeverity === "critical" ? "alert-error" : "alert-warning"}`}>
          <span>
            Bounce rate is {pct(stats.bounceRate)} — {bounceSeverity === "critical" ? "above" : "approaching"} the AWS
            SES reputation limit ({bounceSeverity === "critical" ? "5%" : "2%"}). Review recent bounces below.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.total}</div>
            <div className="text-base-content/60 text-sm">Total Sent</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.deliveryRate)}</div>
            <div className="text-base-content/60 text-sm">Delivered</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.bounceRate)}</div>
            <div className="text-base-content/60 text-sm">Bounced</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{pct(stats.complaintRate)}</div>
            <div className="text-base-content/60 text-sm">Complaints</div>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Email type</th>
              <th className="text-right">Sent</th>
              <th className="text-right">Delivered</th>
              <th className="text-right">Bounced</th>
              <th className="text-right">Complaints</th>
            </tr>
          </thead>
          <tbody>
            {stats.byType.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-base-content/60">
                  No email activity in this window.
                </td>
              </tr>
            ) : (
              stats.byType.map((t) => (
                <tr key={t.emailType}>
                  <td>{t.emailType}</td>
                  <td className="text-right">{t.sent}</td>
                  <td className="text-right">{t.delivered}</td>
                  <td className="text-right">{t.bounced}</td>
                  <td className="text-right">{t.complained}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div>
        <h2 className="mb-2 font-semibold text-lg">Recent suppressions</h2>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Address</th>
                <th>Reason</th>
                <th>Suppressed</th>
              </tr>
            </thead>
            <tbody>
              {suppressions.length === 0 ? (
                <tr>
                  <td colSpan={3} className="text-base-content/60">
                    No suppressed addresses.
                  </td>
                </tr>
              ) : (
                suppressions.map((s) => (
                  <tr key={`${s.address}-${s.suppressedAt}`}>
                    <td>{s.address}</td>
                    <td>{s.reason}</td>
                    <td>{s.suppressedAt ? new Date(s.suppressedAt).toLocaleDateString() : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run test + build to verify**

Run: `pnpm vitest run apps/portal/src/app/admin/email/analytics/page-auth.test.tsx`
Expected: PASS (2 tests). If the sibling `admin/email/*/page-auth.test.tsx` mocks auth differently (e.g. asserts a `redirect`), mirror that sibling's exact shape instead.
Run: `pnpm --filter @playa-os/portal run build`
Expected: builds clean (no RSC/type errors).

- [ ] **Step 5: Commit**

```bash
git add apps/portal/src/app/admin/email/analytics/page.tsx apps/portal/src/app/admin/email/analytics/page-auth.test.tsx
git commit -m "feat(PLA-799): admin email delivery-analytics page + auth test"
```

---

### Task 4: Link from the email landing page

**Files:**
- Modify: `apps/portal/src/app/admin/email/page.tsx`

**Dependencies:** Task 3

**Verification:** `pnpm --filter @playa-os/portal run build`

**Approval Gate:** none

**Linear Sync:** Comment on PLA-799 confirming the link renders.

- [ ] **Step 1: Read the landing page + add an Analytics link**

Open `apps/portal/src/app/admin/email/page.tsx`. It renders a set of links (Settings / Templates / Delivery / View History). Add an "Analytics" link matching the existing link markup exactly. For example, if links use `<Link href="/admin/email/history" className="...">`, add alongside them:

```tsx
<Link href="/admin/email/analytics" className="<same classes as the sibling links>">
  Delivery Analytics
</Link>
```

Match the surrounding link component + classes verbatim (read the file first — do not invent classes).

- [ ] **Step 2: Verify**

Run: `pnpm --filter @playa-os/portal run build`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add apps/portal/src/app/admin/email/page.tsx
git commit -m "feat(PLA-799): link delivery analytics from the email landing"
```

---

### Task 5: Full verification + PR

**Files:** none (verification gate)

**Dependencies:** Tasks 1–4

**Verification:** all of:
- `npx biome check apps/portal/src/app/admin/email/analytics` (0 errors)
- `pnpm vitest run apps/portal/src/app/admin/email/analytics` (all pass)
- `pnpm --filter @playa-os/portal run build` (clean)

**Approval Gate:** PR creation — controller approves opening the PR + adding the `merge-queue` label.

**Linear Sync:** Comment on PLA-799 with the full verification output + PR URL; mark PLA-799 done only after CI is green and merged.

- [ ] **Step 1: Run the full verification suite** (commands above); fix any failure at root cause.
- [ ] **Step 2: Push + open PR**

```bash
git push -u origin feat/pla-799-email-delivery-analytics
gh pr create --title "feat(PLA-799): email delivery-analytics dashboard" \
  --body "Implements docs/superpowers/specs/2026-07-03-email-delivery-analytics-dashboard-design.md. Read-only dashboard over the email_logs status columns from PLA-798. Closes PLA-799."
gh pr edit <num> --add-label merge-queue
```

---

## Self-review

**Spec coverage:**
- `computeDeliveryStats` + `getEmailDeliveryStats` + `getRecentSuppressions` → Tasks 1, 2 ✓
- rate definitions (permanent-only bounce, transient excluded, total=0 guard) → Task 1 reducer + tests ✓
- admin-only page: KPI cards, bounce-rate warning (2%/5%), per-type table, recent suppressions, `?from=&to=` filter reuse → Task 3 ✓
- linked from landing → Task 4 ✓
- unit + page-auth tests + portal build → Tasks 1–3, 5 ✓

**Placeholder scan:** none — all code concrete. The two "match the sibling exactly" notes (page-auth mock shape in Task 3, link classes in Task 4) require reading one sibling file each; the surrounding code is authoritative there by design (don't invent).

**Type consistency:** `StatusCountRow` / `DeliveryStats` / `DeliveryTypeRow` / `SuppressionRow` defined in Task 1–2 and consumed by the page in Task 3 (`stats.byType`, `stats.deliveryRate`, `suppressions[].address/reason/suppressedAt`) match. `getEmailDeliveryStats(orgId, {from,to})` / `getRecentSuppressions(orgId, limit)` signatures identical across Task 2 (def) and Task 3 (call). `parseDateBoundaries(from,to) → {fromIso,toIso}` matches the real export.

**Deviation from spec (intentional):** the query module is in `apps/portal/.../analytics/delivery-stats.ts`, not `packages/portal-data`, so it can reuse the app's `parseDateBoundaries` (portal-data → app imports are not allowed) and matches the repo's admin-query placement. The pure reducer is still isolated + unit-tested.
