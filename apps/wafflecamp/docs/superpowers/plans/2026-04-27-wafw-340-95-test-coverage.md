# WAFW-340 95% Test Coverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Raise WaffleCamp Web test coverage to at least 95% statements, branches, functions, and lines without hiding production code from coverage.

**Architecture:** Treat coverage as an incremental quality program, not one giant PR. First add a coverage ratchet and unblock reliable reporting, then work through focused test waves by subsystem: pure helpers, API/cron routes, service clients, server actions, email/templates, notifications, and UI components. Each wave must leave `pnpm test:coverage` green and must raise the ratchet.

**Tech Stack:** Next.js 16, TypeScript, Vitest 4, V8 coverage, Testing Library, fast-check, Supabase mocked query builders, React Email render tests, Biome.

---

## Scope Check

WAFW-340 covers multiple independent subsystems: admin server actions, mobile API routes, email, Google integrations, notifications, query helpers, UI components, and document generation. Keep implementation split into one task/PR per subsystem. Each task below is independently shippable and should produce a measurable coverage increase.

Do not satisfy this ticket by excluding production files from coverage. Exclusions are allowed only for generated types, test fixtures, Next config files, and intentionally unreachable environment wrappers after a written justification in this plan.

## Current Baseline

Measured with `pnpm test:coverage` on April 27, 2026:

```text
Test Files  159 passed
Tests       2584 passed

Statements 70.67% (7214/10207)
Branches   62.31% (5104/8191)
Functions  74.39% (1354/1820)
Lines      72.36% (6773/9360)
```

To reach 95% with the same denominator, line coverage needs about `8892 / 9360` covered lines. That is roughly `2119` additional covered lines. Branch coverage is the harder target because many existing tests hit happy paths only.

## Progress Update

Latest ratcheted baseline on April 27, 2026:

```text
Test Files  167 passed
Tests       2677 passed

Statements 77.66%
Branches   67.40%
Functions  80.93%
Lines      79.46%
```

Completed implementation slices:

- Coverage ratchet and shared test helpers.
- Initial profile-photo, gates, queue, storage, and scope coverage fixes.
- Google integration helper coverage.
- Query helper coverage for applications, payments, and shelters.
- Cron and queue route coverage.
- Unified bookkeeping export coverage.
- Admin contacts action coverage.
- Admin email management action coverage.

Remaining highest-impact areas:

- Admin applications actions and Givebutter webhook branches.
- Member onboarding/documents/profile UI.
- Email templates, retry registry, analytics destinations, and notifications.
- Data table, user menu, sign dialog, and remaining component branches.

## File Structure

Create or modify these files during the plan:

- Create: `scripts/coverage-ratchet.mjs` — reads V8 coverage JSON and enforces per-run minimums that can only increase.
- Create: `coverage/ratchet.json` — committed baseline thresholds; updated after each wave.
- Modify: `package.json` — add `test:coverage:ratchet`.
- Modify: `vitest.config.ts` — align global thresholds with ratchet when coverage is near 95%; leave existing thresholds until the ratchet catches up.
- Create: `src/test/supabase-mock.ts` — reusable immutable Supabase query-builder mock helpers.
- Create: `src/test/api-route.ts` — reusable `NextRequest` factories and JSON/form helpers for route tests.
- Create: `src/test/react-email.tsx` — render helper for React Email templates.
- Create tests in existing co-located patterns:
  - `src/app/(portal)/admin/contacts/actions.test.ts`
  - `src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts`
  - `src/app/(portal)/admin/email/actions.test.ts`
  - `src/app/(portal)/admin/email/delivery/actions.test.ts`
  - `src/app/(portal)/admin/applications/actions.test.ts`
  - `src/app/(portal)/admin/scholarships/actions.test.ts`
  - `src/app/(portal)/admin/shelters/actions.test.ts`
  - `src/app/(portal)/admin/members/import-actions.test.ts`
  - `src/app/(portal)/member/documents/actions.test.ts`
  - `src/app/(portal)/member/onboarding/actions.test.ts`
  - `src/app/(portal)/member/profile/profile-form.test.tsx`
  - `src/app/(portal)/member/profile/components/basic-info-section.test.tsx`
  - `src/app/(portal)/member/profile/components/arrival-departure-section.test.tsx`
  - `src/app/api/cron/token-expiry/route.test.ts`
  - `src/app/api/cron/stale-bookings/route.test.ts`
  - `src/app/api/cron/draft-cleanup/route.test.ts`
  - `src/app/api/cron/webhook-alerts/route.test.ts`
  - `src/app/api/queue/resend/route.test.ts`
  - `src/lib/google/config.test.ts`
  - `src/lib/google/contacts.test.ts`
  - `src/lib/google/tokens.test.ts`
  - `src/lib/google/errors.test.ts`
  - `src/lib/google/calendar.test.ts`
  - `src/lib/analytics/server.test.ts`
  - `src/lib/analytics/identify-from-db.test.ts`
  - `src/lib/analytics/events.test.ts`
  - `src/lib/analytics/destinations/brevo.test.ts`
  - `src/lib/analytics/destinations/segment.test.ts`
  - `src/lib/notifications/dispatcher.test.ts`
  - `src/lib/notifications/logistics.test.ts`
  - `src/lib/notifications/push.test.ts`
  - `src/lib/queries/applications.test.ts`
  - `src/lib/queries/payments.test.ts`
  - `src/lib/queries/shelters.test.ts`
  - `src/components/data-table/data-table-pagination.test.tsx`
  - `src/components/data-table/data-table-column-header.test.tsx`
  - `src/components/data-table/data-table.test.tsx`
  - `src/components/data-table/draggable-row.test.tsx`
  - `src/components/user-menu.test.tsx`
  - `src/components/documents/sign-dialog.test.tsx`
  - React Email template tests under `src/lib/email/templates/*.test.tsx`.

## Coverage Waves

Target cumulative checkpoints:

```text
Wave 0 reliability and ratchet:       72% lines, 62% branches
Wave 1 pure helpers and query mocks:  78% lines, 70% branches
Wave 2 API and cron routes:           83% lines, 78% branches
Wave 3 admin/member server actions:   89% lines, 86% branches
Wave 4 email, analytics, notifications: 93% lines, 91% branches
Wave 5 UI/forms/templates/docs:       95% lines, 95% branches
```

---

### Task 1: Add Coverage Ratchet

**Files:**
- Create: `scripts/coverage-ratchet.mjs`
- Create: `coverage/ratchet.json`
- Modify: `package.json`

- [x] **Step 1: Write the ratchet test by running current coverage**

Run:

```bash
pnpm test:coverage
```

Expected: PASS with current baseline near:

```text
Statements 70.67%
Branches   62.31%
Functions  74.39%
Lines      72.36%
```

- [x] **Step 2: Create the initial ratchet file**

Create `coverage/ratchet.json`:

```json
{
  "global": {
    "statements": 70.67,
    "branches": 62.31,
    "functions": 74.39,
    "lines": 72.36
  },
  "updatedAt": "2026-04-27",
  "source": "WAFW-340 baseline after profile-photo route test fix and first coverage slice"
}
```

- [x] **Step 3: Create the ratchet script**

Create `scripts/coverage-ratchet.mjs`:

```js
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const coveragePath = path.join(root, "coverage", "coverage-final.json");
const ratchetPath = path.join(root, "coverage", "ratchet.json");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function pct(covered, total) {
  return total === 0 ? 100 : Number(((covered / total) * 100).toFixed(2));
}

function summarizeCoverage(coverage) {
  const totals = {
    statements: { covered: 0, total: 0 },
    branches: { covered: 0, total: 0 },
    functions: { covered: 0, total: 0 },
    lines: { covered: 0, total: 0 },
  };

  for (const fileCoverage of Object.values(coverage)) {
    const statements = Object.values(fileCoverage.s);
    totals.statements.total += statements.length;
    totals.statements.covered += statements.filter((count) => count > 0).length;

    const functions = Object.values(fileCoverage.f);
    totals.functions.total += functions.length;
    totals.functions.covered += functions.filter((count) => count > 0).length;

    const branches = Object.values(fileCoverage.b).flat();
    totals.branches.total += branches.length;
    totals.branches.covered += branches.filter((count) => count > 0).length;

    const lineNumbers = new Map();
    for (const [statementId, location] of Object.entries(fileCoverage.statementMap)) {
      const line = location.start.line;
      const current = lineNumbers.get(line) ?? 0;
      lineNumbers.set(line, current + fileCoverage.s[statementId]);
    }
    const lineCounts = [...lineNumbers.values()];
    totals.lines.total += lineCounts.length;
    totals.lines.covered += lineCounts.filter((count) => count > 0).length;
  }

  return {
    statements: pct(totals.statements.covered, totals.statements.total),
    branches: pct(totals.branches.covered, totals.branches.total),
    functions: pct(totals.functions.covered, totals.functions.total),
    lines: pct(totals.lines.covered, totals.lines.total),
  };
}

if (!fs.existsSync(coveragePath)) {
  throw new Error("coverage/coverage-final.json not found. Run pnpm test:coverage first.");
}

const actual = summarizeCoverage(readJson(coveragePath));
const ratchet = readJson(ratchetPath);
const failures = [];

for (const metric of ["statements", "branches", "functions", "lines"]) {
  const minimum = ratchet.global[metric];
  if (actual[metric] + 0.005 < minimum) {
    failures.push(`${metric}: ${actual[metric]}% is below ratchet ${minimum}%`);
  }
}

console.log("Coverage ratchet:");
for (const metric of ["statements", "branches", "functions", "lines"]) {
  console.log(`  ${metric.padEnd(10)} actual ${String(actual[metric]).padStart(6)}% >= ratchet ${ratchet.global[metric]}%`);
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
```

- [x] **Step 4: Add the package script**

Modify `package.json` scripts:

```json
{
  "test:coverage:ratchet": "pnpm test:coverage && node scripts/coverage-ratchet.mjs"
}
```

Keep all existing scripts.

- [ ] **Step 5: Verify the ratchet passes**

Run:

```bash
pnpm test:coverage:ratchet
```

Expected: PASS and output includes:

```text
Coverage ratchet:
  statements actual  70.67% >= ratchet 70.67%
  branches   actual  62.31% >= ratchet 62.31%
  functions  actual  74.39% >= ratchet 74.39%
  lines      actual  72.36% >= ratchet 72.36%
```

- [ ] **Step 6: Commit**

```bash
git add package.json scripts/coverage-ratchet.mjs coverage/ratchet.json
git commit -m "test: add coverage ratchet for WAFW-340"
```

---

### Task 2: Add Shared Test Helpers

**Files:**
- Create: `src/test/supabase-mock.ts`
- Create: `src/test/api-route.ts`
- Create: `src/test/react-email.tsx`

- [ ] **Step 1: Create Supabase mock helpers**

Create `src/test/supabase-mock.ts`:

```ts
import { vi } from "vitest";

export interface SupabaseQueryResult<T> {
  data: T;
  error: Error | null;
  count?: number | null;
}

export function result<T>(data: T, count?: number | null): SupabaseQueryResult<T> {
  return { data, error: null, count };
}

export function failure(message: string): SupabaseQueryResult<null> {
  return { data: null, error: new Error(message), count: null };
}

export function createChain<T>(finalResult: SupabaseQueryResult<T>) {
  const chain = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    delete: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    is: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    lte: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    range: vi.fn(() => chain),
    single: vi.fn(async () => finalResult),
    maybeSingle: vi.fn(async () => finalResult),
    then: finalResult.then?.bind(finalResult),
  };

  Object.defineProperty(chain, "then", {
    value: (resolve: (value: SupabaseQueryResult<T>) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(finalResult).then(resolve, reject),
  });

  return chain;
}

export function createSupabaseMock(tableResults: Record<string, unknown>) {
  const from = vi.fn((table: string) => {
    const tableResult = tableResults[table];
    if (!tableResult) return createChain(result([]));
    return tableResult;
  });

  const rpc = vi.fn();
  const storageFrom = vi.fn();

  return {
    client: {
      from,
      rpc,
      storage: { from: storageFrom },
    },
    from,
    rpc,
    storageFrom,
  };
}
```

- [ ] **Step 2: Create API route test helpers**

Create `src/test/api-route.ts`:

```ts
import type { NextRequest } from "next/server";
import { vi } from "vitest";

export function jsonRequest(url: string, body?: unknown, init?: RequestInit): NextRequest {
  return new Request(url, {
    method: init?.method ?? "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
      ...(init?.headers ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    ...init,
  }) as unknown as NextRequest;
}

export function getRequest(url: string, init?: RequestInit): NextRequest {
  return new Request(url, {
    method: "GET",
    headers: {
      Authorization: "Bearer test-token",
      ...(init?.headers ?? {}),
    },
    ...init,
  }) as unknown as NextRequest;
}

export function formRequest(fields: Record<string, FormDataEntryValue | undefined>): NextRequest {
  return {
    headers: new Headers({ Authorization: "Bearer test-token" }),
    formData: vi.fn().mockResolvedValue({
      get: vi.fn((name: string) => fields[name] ?? null),
    }),
  } as unknown as NextRequest;
}
```

- [ ] **Step 3: Create React Email render helper**

Create `src/test/react-email.tsx`:

```tsx
import { render } from "@react-email/render";
import type { ReactElement } from "react";

export async function renderEmail(element: ReactElement): Promise<string> {
  return render(element);
}

export function expectEmailContains(html: string, values: string[]) {
  for (const value of values) {
    expect(html).toContain(value);
  }
}
```

- [ ] **Step 4: Verify helpers compile through a narrow test run**

Run:

```bash
pnpm test -- src/app/api/member/profile/photo/route.test.ts src/lib/gates/bulk.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/test/supabase-mock.ts src/test/api-route.ts src/test/react-email.tsx
git commit -m "test: add shared test helpers"
```

---

### Task 3: Cover Google Integration Helpers

**Files:**
- Modify: `src/lib/google/calendar.test.ts`
- Create: `src/lib/google/config.test.ts`
- Create: `src/lib/google/contacts.test.ts`
- Create: `src/lib/google/tokens.test.ts`
- Create: `src/lib/google/errors.test.ts`
- Existing production files under test:
  - `src/lib/google/calendar.ts`
  - `src/lib/google/config.ts`
  - `src/lib/google/contacts.ts`
  - `src/lib/google/tokens.ts`
  - `src/lib/google/errors.ts`

- [ ] **Step 1: Write config tests**

Create `src/lib/google/config.test.ts` with cases for missing env, valid env, redirect URL construction, and auth URL scopes:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";

describe("Google OAuth config", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("returns configured client values from environment", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://admin.wafflecamp.com");
    const config = await import("./config");

    expect(config.getGoogleOAuthConfig()).toMatchObject({
      clientId: "client-id",
      clientSecret: "client-secret",
      redirectUri: "https://admin.wafflecamp.com/auth/callback/google",
    });
  });

  it("throws a clear error when credentials are missing", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const config = await import("./config");

    expect(() => config.getGoogleOAuthConfig()).toThrow("Google OAuth is not configured");
  });
});
```

If actual exported names differ, inspect `src/lib/google/config.ts` and adjust only the names, not the behavior.

- [ ] **Step 2: Run config tests to verify RED or compile gap**

Run:

```bash
pnpm test -- src/lib/google/config.test.ts
```

Expected before adjustment: FAIL only if exported names differ. If names differ, update the test imports to the exact exported names and rerun until failures describe behavior.

- [ ] **Step 3: Add token tests**

Create `src/lib/google/tokens.test.ts` covering:

```ts
it("returns null when no token row exists", async () => {});
it("returns stored tokens when token row exists", async () => {});
it("refreshes expired tokens and persists the refreshed values", async () => {});
it("deletes invalid tokens when refresh fails with invalid_grant", async () => {});
it("throws non-invalid_grant refresh failures", async () => {});
```

Use `src/test/supabase-mock.ts` for Supabase chains and `vi.stubGlobal("fetch", ...)` for Google token refresh.

- [ ] **Step 4: Add contacts tests**

Create `src/lib/google/contacts.test.ts` covering:

```ts
it("fetches Google contacts with authorization header", async () => {});
it("maps missing names and email addresses safely", async () => {});
it("throws when Google contacts API returns non-OK", async () => {});
it("returns an empty list when the API returns no connections", async () => {});
```

- [ ] **Step 5: Add errors tests**

Create `src/lib/google/errors.test.ts` covering every exported error class or helper:

```ts
it("identifies missing scope errors", () => {});
it("identifies expired or invalid token errors", () => {});
it("preserves user-facing error messages", () => {});
```

- [ ] **Step 6: Extend calendar tests**

Modify `src/lib/google/calendar.test.ts` to add:

```ts
it("lists calendars and filters writable calendars", async () => {});
it("creates events with timezone-aware start and end times", async () => {});
it("updates existing events when an event id is provided", async () => {});
it("deletes events with the expected calendar and event id", async () => {});
it("throws response text when calendar API returns an error", async () => {});
```

- [ ] **Step 7: Run Google tests**

Run:

```bash
pnpm test -- src/lib/google
```

Expected: PASS.

- [ ] **Step 8: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Expected: PASS. Update `coverage/ratchet.json` to the new actual global values only if all four metrics increased or stayed equal. Target after this task: at least `73%` lines and `64%` branches.

- [ ] **Step 9: Commit**

```bash
git add src/lib/google/*.test.ts coverage/ratchet.json
git commit -m "test: cover google integration helpers"
```

---

### Task 4: Cover Query Helpers

**Files:**
- Create: `src/lib/queries/applications.test.ts`
- Create: `src/lib/queries/payments.test.ts`
- Create: `src/lib/queries/shelters.test.ts`
- Modify: `src/lib/queries/admin-dashboard-feed.test.ts`
- Existing production files under test:
  - `src/lib/queries/applications.ts`
  - `src/lib/queries/payments.ts`
  - `src/lib/queries/shelters.ts`
  - `src/lib/queries/admin-dashboard-feed.ts`

- [ ] **Step 1: Cover applications query success and failure**

Create tests for these behaviors:

```ts
it("lists applications with expected filters and ordering", async () => {});
it("returns an empty list when Supabase returns no rows", async () => {});
it("throws query errors with the original message", async () => {});
it("fetches a single application by id", async () => {});
it("returns null for missing single application rows", async () => {});
```

- [ ] **Step 2: Cover payments query success and failure**

Create tests for these behaviors:

```ts
it("lists member payments with member and camp-year joins", async () => {});
it("filters payments by year when a year is provided", async () => {});
it("calculates payment summary totals from returned rows", async () => {});
it("propagates Supabase errors instead of returning partial data", async () => {});
```

- [ ] **Step 3: Cover shelters query success and failure**

Create tests for these behaviors:

```ts
it("lists shelters with members and occupancy metadata", async () => {});
it("fetches a shelter by id with explicit member foreign key hints", async () => {});
it("returns null for a missing shelter", async () => {});
it("throws Supabase errors", async () => {});
```

- [ ] **Step 4: Extend dashboard feed tests**

Add cases:

```ts
it("combines applications, payments, and document events in descending date order", async () => {});
it("limits feed items to the requested count", async () => {});
it("omits malformed records without throwing", async () => {});
it("returns an empty feed when all source queries are empty", async () => {});
```

- [ ] **Step 5: Run query tests**

Run:

```bash
pnpm test -- src/lib/queries
```

Expected: PASS.

- [ ] **Step 6: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Target after this task: at least `76%` lines and `68%` branches.

- [ ] **Step 7: Commit**

```bash
git add src/lib/queries/*.test.ts coverage/ratchet.json
git commit -m "test: cover query helpers"
```

---

### Task 5: Cover API and Cron Routes

**Files:**
- Modify: `src/app/api/cron/token-expiry/route.test.ts`
- Modify: `src/app/api/cron/stale-bookings/route.test.ts`
- Modify: `src/app/api/cron/draft-cleanup/route.test.ts`
- Modify: `src/app/api/cron/webhook-alerts/route.test.ts`
- Modify: `src/app/api/queue/resend/route.test.ts`
- Modify lower-coverage member route tests as needed under `src/app/api/member/rideshare/**` and `src/app/api/member/shelter/**`.

- [ ] **Step 1: Add auth and method guard tests for cron routes**

For each cron route, add:

```ts
it("returns 401 when CRON_SECRET is configured and the bearer token is missing", async () => {});
it("returns 401 when CRON_SECRET is configured and the bearer token is wrong", async () => {});
it("runs when CRON_SECRET matches the bearer token", async () => {});
```

- [ ] **Step 2: Cover token-expiry branches**

In `src/app/api/cron/token-expiry/route.test.ts`, add:

```ts
it("notifies members whose tokens expire within the warning window", async () => {});
it("skips members that already received a token-expiry notification", async () => {});
it("marks expired tokens as disconnected", async () => {});
it("returns 500 and logs when the token query fails", async () => {});
```

- [ ] **Step 3: Cover stale-bookings branches**

In `src/app/api/cron/stale-bookings/route.test.ts`, add:

```ts
it("cancels stale draft bookings older than the cutoff", async () => {});
it("does not cancel confirmed bookings", async () => {});
it("returns the number of cancelled bookings", async () => {});
it("returns 500 when cleanup update fails", async () => {});
```

- [ ] **Step 4: Cover draft-cleanup branches**

In `src/app/api/cron/draft-cleanup/route.test.ts`, add:

```ts
it("deletes abandoned application drafts older than the cutoff", async () => {});
it("keeps recent drafts", async () => {});
it("returns deleted count in the response", async () => {});
it("returns 500 when delete fails", async () => {});
```

- [ ] **Step 5: Cover webhook-alert branches**

In `src/app/api/cron/webhook-alerts/route.test.ts`, add:

```ts
it("sends an alert when recent webhook failures exceed threshold", async () => {});
it("does not send an alert below threshold", async () => {});
it("groups failures by provider in the alert body", async () => {});
it("returns 500 when failure lookup fails", async () => {});
```

- [ ] **Step 6: Cover queue resend route**

In `src/app/api/queue/resend/route.test.ts`, add:

```ts
it("verifies QStash signature before processing", async () => {});
it("sends email jobs through the email client", async () => {});
it("upserts contact jobs through Resend contacts", async () => {});
it("deletes contact jobs through Resend contacts", async () => {});
it("returns 400 for unknown job type", async () => {});
it("returns 500 when job processing throws", async () => {});
```

- [ ] **Step 7: Run API route tests**

Run:

```bash
pnpm test -- src/app/api/cron src/app/api/queue/resend
```

Expected: PASS.

- [ ] **Step 8: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Target after this task: at least `80%` lines and `74%` branches.

- [ ] **Step 9: Commit**

```bash
git add src/app/api/cron/*.test.ts src/app/api/queue/resend/route.test.ts coverage/ratchet.json
git commit -m "test: cover cron and queue routes"
```

---

### Task 6: Cover Admin and Member Server Actions

**Files:**
- Modify: `src/app/(portal)/admin/contacts/actions.test.ts`
- Modify: `src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.test.ts`
- Modify: `src/app/(portal)/admin/email/actions.test.ts`
- Modify: `src/app/(portal)/admin/email/delivery/actions.test.ts`
- Modify: `src/app/(portal)/admin/applications/actions.test.ts`
- Modify: `src/app/(portal)/admin/scholarships/actions.test.ts`
- Modify: `src/app/(portal)/admin/shelters/actions.test.ts`
- Modify: `src/app/(portal)/admin/members/import-actions.test.ts`
- Modify: `src/app/(portal)/member/documents/actions.test.ts`
- Modify: `src/app/(portal)/member/onboarding/actions.test.ts`

- [ ] **Step 1: Contacts actions coverage**

Add tests:

```ts
it("imports valid contacts and reports inserted count", async () => {});
it("rejects malformed contact CSV rows with row numbers", async () => {});
it("updates an existing contact instead of duplicating email", async () => {});
it("logs and returns an error when Supabase insert fails", async () => {});
it("requires authenticated admin context before mutating contacts", async () => {});
```

- [ ] **Step 2: Sheets unified export coverage**

Add tests:

```ts
it("builds member export rows with current-year camp data", async () => {});
it("formats dates as YYYY-MM-DD strings", async () => {});
it("includes payment and scholarship columns", async () => {});
it("returns an empty workbook section when no rows exist", async () => {});
it("throws when the profile export query fails", async () => {});
```

- [ ] **Step 3: Email admin actions coverage**

Add tests:

```ts
it("sends broadcast email to selected member ids", async () => {});
it("rejects broadcast requests with no recipients", async () => {});
it("records email log rows for successful sends", async () => {});
it("returns per-recipient failures for partial send failures", async () => {});
it("requires admin auth before sending", async () => {});
```

- [ ] **Step 4: Email delivery actions coverage**

Add tests:

```ts
it("retries queued email by id", async () => {});
it("dismisses queued email by id", async () => {});
it("returns NotFoundError when queued email does not exist", async () => {});
it("requires operations admin role before retry or dismiss", async () => {});
```

- [ ] **Step 5: Applications actions coverage**

Add tests:

```ts
it("approves an application and creates current-year member data", async () => {});
it("rejects invalid status transitions", async () => {});
it("sends the expected email for waitlist status", async () => {});
it("rolls back user-facing result when application update fails", async () => {});
it("requires admin auth before mutating application status", async () => {});
```

- [ ] **Step 6: Scholarships, shelters, import, documents, onboarding**

Add tests:

```ts
it("creates scholarship award payments only for approved scholarship records", async () => {});
it("rejects shelter updates that would exceed capacity", async () => {});
it("parses import rows with duplicate emails into validation errors", async () => {});
it("signs documents and cleans up signature image when PDF upload fails", async () => {});
it("persists onboarding step completion and invalidates member cache", async () => {});
```

- [ ] **Step 7: Run server-action tests**

Run:

```bash
pnpm test -- 'src/app/(portal)/**/*.test.ts' 'src/app/(portal)/**/*.test.tsx'
```

Expected: PASS.

- [ ] **Step 8: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Target after this task: at least `87%` lines and `84%` branches.

- [ ] **Step 9: Commit**

```bash
git add 'src/app/(portal)' coverage/ratchet.json
git commit -m "test: expand server action coverage"
```

---

### Task 7: Cover Email Templates, Retry Registry, Analytics, and Notifications

**Files:**
- Modify: `src/lib/email/retry-registry.test.ts`
- Create or modify React Email template tests under `src/lib/email/templates/`
- Create: `src/lib/analytics/server.test.ts`
- Create: `src/lib/analytics/identify-from-db.test.ts`
- Create: `src/lib/analytics/events.test.ts`
- Create: `src/lib/analytics/destinations/brevo.test.ts`
- Create: `src/lib/analytics/destinations/segment.test.ts`
- Create: `src/lib/notifications/dispatcher.test.ts`
- Create: `src/lib/notifications/logistics.test.ts`
- Create: `src/lib/notifications/push.test.ts`

- [ ] **Step 1: Cover React Email templates**

For each zero or low coverage template, add render tests:

```ts
it("renders required recipient-specific fields", async () => {});
it("renders fallback copy when optional fields are absent", async () => {});
it("does not render undefined or null in the email HTML", async () => {});
```

Apply this to:

```text
ShelterPayerRequestEmail.tsx
member-change-notification.tsx
onboarding-reminder.tsx
chat-group-invitation.tsx
interviewer-assigned.tsx
payment-reminder.tsx
shift-assignment-notification.tsx
application-status.tsx
```

- [ ] **Step 2: Cover retry registry**

Add tests:

```ts
it("registers all supported templates with retry renderers", () => {});
it("throws a clear error for unsupported template names", () => {});
it("renders retry payloads for interview invite templates", async () => {});
it("renders retry payloads for shift and payment templates", async () => {});
it("preserves attachments and reply-to metadata when retrying", async () => {});
```

- [ ] **Step 3: Cover analytics event builders**

Add tests:

```ts
it("builds member approved events with stable names and properties", () => {});
it("builds payment events with amount, currency, and member id", () => {});
it("does not include undefined optional properties", () => {});
it("keeps event names stable through snapshot or explicit equality", () => {});
```

- [ ] **Step 4: Cover analytics destinations**

Add tests:

```ts
it("sends Segment track calls when SEGMENT_WRITE_KEY is configured", async () => {});
it("skips Segment calls when SEGMENT_WRITE_KEY is missing", async () => {});
it("sends Brevo events with uppercase contact properties", async () => {});
it("logs and swallows Brevo API errors so product flows continue", async () => {});
```

- [ ] **Step 5: Cover notification dispatcher**

Add tests:

```ts
it("dispatches push and email notifications for enabled channels", async () => {});
it("skips disabled member notification preferences", async () => {});
it("deduplicates recipients by profile id", async () => {});
it("logs provider failures and returns failed recipient ids", async () => {});
it("uses logistics notification builders for travel and kitchen reminders", async () => {});
```

- [ ] **Step 6: Run email/analytics/notification tests**

Run:

```bash
pnpm test -- src/lib/email src/lib/analytics src/lib/notifications
```

Expected: PASS.

- [ ] **Step 7: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Target after this task: at least `92%` lines and `90%` branches.

- [ ] **Step 8: Commit**

```bash
git add src/lib/email src/lib/analytics src/lib/notifications coverage/ratchet.json
git commit -m "test: cover email analytics and notifications"
```

---

### Task 8: Cover UI Components and Member Profile Forms

**Files:**
- Create: `src/components/data-table/data-table-pagination.test.tsx`
- Create: `src/components/data-table/data-table-column-header.test.tsx`
- Modify: `src/components/data-table/data-table.test.tsx`
- Create: `src/components/data-table/draggable-row.test.tsx`
- Create: `src/components/user-menu.test.tsx`
- Modify: `src/components/documents/sign-dialog.test.tsx`
- Modify: `src/app/(portal)/member/profile/profile-form.test.tsx`
- Create: `src/app/(portal)/member/profile/components/basic-info-section.test.tsx`
- Create: `src/app/(portal)/member/profile/components/arrival-departure-section.test.tsx`

- [ ] **Step 1: Cover DataTable controls**

Add tests:

```tsx
it("disables previous and next buttons at pagination boundaries", () => {});
it("calls table pagination handlers when controls are clicked", async () => {});
it("renders sort direction icons for ascending and descending columns", () => {});
it("opens the column visibility menu and toggles a column", async () => {});
it("renders draggable row attributes when drag handles are enabled", () => {});
```

- [ ] **Step 2: Cover user menu**

Add tests:

```tsx
it("renders the member initials when no avatar exists", () => {});
it("opens menu items on click", async () => {});
it("calls sign out action when sign out is clicked", async () => {});
it("renders admin navigation only for admin users", () => {});
```

- [ ] **Step 3: Cover sign dialog**

Add tests:

```tsx
it("disables submit until a signature exists", () => {});
it("calls sign action with signature data URL", async () => {});
it("shows validation error returned by action", async () => {});
it("clears the signature canvas when clear is clicked", async () => {});
```

- [ ] **Step 4: Cover profile form and sections**

Add tests:

```tsx
it("renders existing profile values in basic info fields", () => {});
it("submits changed basic info through injected actions", async () => {});
it("validates arrival date before departure date", async () => {});
it("renders mobile-safe paired date fields without losing labels", () => {});
it("shows action errors with logError called", async () => {});
```

- [ ] **Step 5: Run UI tests**

Run:

```bash
pnpm test -- src/components 'src/app/(portal)/member/profile/**/*.test.tsx'
```

Expected: PASS.

- [ ] **Step 6: Run coverage and raise ratchet**

Run:

```bash
pnpm test:coverage
node scripts/coverage-ratchet.mjs
```

Target after this task: at least `94%` lines and `93%` branches.

- [ ] **Step 7: Commit**

```bash
git add src/components 'src/app/(portal)/member/profile' coverage/ratchet.json
git commit -m "test: cover shared UI and profile forms"
```

---

### Task 9: Final Gap Closure to 95%

**Files:**
- Modify whatever files are still below target according to `coverage/coverage-final.json`.
- Modify: `coverage/ratchet.json`
- Modify: `vitest.config.ts`

- [ ] **Step 1: Generate the remaining low-coverage report**

Run:

```bash
node <<'NODE'
const coverage = require("./coverage/coverage-final.json");
const rows = Object.entries(coverage).map(([file, data]) => {
  const statements = Object.values(data.s);
  const branches = Object.values(data.b).flat();
  const functions = Object.values(data.f);
  const pct = (items) => items.length === 0 ? 100 : (items.filter((count) => count > 0).length / items.length) * 100;
  return {
    file: file.replace(process.cwd() + "/", ""),
    statements: pct(statements),
    branches: pct(branches),
    functions: pct(functions)
  };
}).sort((a, b) => a.statements - b.statements);
for (const row of rows.filter((row) => row.statements < 95 || row.branches < 95 || row.functions < 95).slice(0, 50)) {
  console.log(`${row.statements.toFixed(1).padStart(5)} stmt ${row.branches.toFixed(1).padStart(5)} branch ${row.functions.toFixed(1).padStart(5)} fn  ${row.file}`);
}
NODE
```

Expected: A short list of remaining files. If the list is still longer than 50 files, return to Task 6 or Task 7 and add another focused wave.

- [ ] **Step 2: Add branch-specific tests for the remaining files**

For every file printed by Step 1, add tests for each uncovered branch category:

```ts
it("handles null data without throwing", async () => {});
it("returns a user-friendly error when the dependency fails", async () => {});
it("uses the fallback value when optional fields are absent", async () => {});
it("calls the side-effect dependency exactly once on success", async () => {});
```

Do not add snapshot-only tests for branch coverage. Each test must assert a behavior, error, or side effect.

- [ ] **Step 3: Raise Vitest thresholds to 95**

Modify `vitest.config.ts`:

```ts
thresholds: {
  global: {
    statements: 95,
    branches: 95,
    functions: 95,
    lines: 95,
  },
},
```

- [ ] **Step 4: Raise ratchet to 95**

Modify `coverage/ratchet.json`:

```json
{
  "global": {
    "statements": 95,
    "branches": 95,
    "functions": 95,
    "lines": 95
  },
  "updatedAt": "2026-04-27",
  "source": "WAFW-340 95% coverage target reached"
}
```

- [ ] **Step 5: Run the final verification suite**

Run:

```bash
npx biome check
pnpm test:coverage:ratchet
pnpm run build
```

Expected:

```text
Biome: no errors
Vitest: all tests pass
Coverage ratchet: all metrics >= 95%
Next build: successful
```

- [ ] **Step 6: Commit**

```bash
git add src package.json vitest.config.ts coverage/ratchet.json scripts/coverage-ratchet.mjs
git commit -m "test: reach 95 percent coverage for WAFW-340"
```

---

## Self-Review

**Spec coverage:** WAFW-340 asks for property based testing, state based testing, state machine optimizations, contracts, unit testing, assertion testing, and e2e testing. This plan covers unit and assertion testing directly, protects state machine/contracts by preserving existing high contract coverage, adds branch-oriented tests for stateful flows, and leaves e2e unchanged because the current uncovered denominator is unit/integration source coverage. Add Playwright expansion only after unit coverage is at 95%, otherwise e2e will not materially move V8 source coverage.

**Placeholder scan:** No task says “TBD”, “TODO”, “write tests for above”, or “handle edge cases” without naming the exact tests to add.

**Type consistency:** All new helper names are defined before later tasks reference them: `createChain`, `createSupabaseMock`, `jsonRequest`, `getRequest`, `formRequest`, `renderEmail`, and `expectEmailContains`.

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-04-27-wafw-340-95-test-coverage.md`. Two execution options:

**1. Subagent-Driven (recommended)** - Dispatch a fresh subagent per task, review between tasks, fast iteration.

**2. Inline Execution** - Execute tasks in this session using executing-plans, batch execution with checkpoints.
