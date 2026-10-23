# WAFW-373 Admin server actions authentication — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure every privileged admin server action that uses `createServiceClient()` verifies a real Supabase session and an admin-level profile (`admin` / `super_admin`) before mutating data, so unauthenticated callers cannot invoke those actions directly.

**Architecture:** Follow the proven trio used in [`src/app/(portal)/admin/members/import-actions.ts`](../../../src/app/(portal)/admin/members/import-actions.ts): `await requireAuth()` (cookie/session user via [`createClient()`](../../../src/lib/supabase/server.ts)), then `createServiceClient()` for RLS bypass, then `await requireAdminProfile(supabase, user.id)` from [`@/lib/queries/profiles`](../../../src/lib/queries/profiles.ts). Optionally mirror [`src/app/(portal)/admin/documents/actions.ts`](../../../src/app/(portal)/admin/documents/actions.ts) `requireAdminContext()` as a tiny private helper **inside each new `actions.ts` module only** — do **not** add a repo-wide abstraction unless a second refactor pass is explicitly approved (YAGNI). Move inline `"use server"` blocks out of overloaded `page.tsx` files into colocated `actions.ts` modules (same pattern as `bikes/actions.ts`, `dues/actions.ts`) so Vitest can import and exercise them without loading full pages.

**Tech Stack:** Next.js App Router, React Server Actions, Supabase SSR + service role clients, Vitest (`vi.mock` for `@/lib/errors/helpers` + `@/lib/queries/profiles`), Biome for lint/format.

**Linear:** [WAFW-373](https://linear.app/feelingmindful/issue/WAFW-373)

---

## Domain context (zero assumed)

- **`requireAuth()`** — [`src/lib/errors/helpers.ts`](../../../src/lib/errors/helpers.ts): loads user from cookie-backed `createClient()`; throws **`AuthError`** if not signed in.
- **`requireAdminProfile(supabase, user.id)`** — [`src/lib/queries/profiles.ts`](../../../src/lib/queries/profiles.ts): reads `profiles` via service client; throws **`ForbiddenError`** if role is not `admin` / `super_admin`.
- **`createServiceClient()`** — synchronous; bypasses RLS. Must never run writable queries before auth + admin checks.
- **`documents/[id]/page.tsx` inline wrappers** delegate to [`documents/actions.ts`](../../../src/app/(portal)/admin/documents/actions.ts), which already uses private `requireAdminContext()` (auth + `requireAdminProfile`). **No code change needed there** aside from verifying in Task 4.

---

## Target file map

| Responsibility | Files |
|----------------|-------|
| SAP mutations (currently 8 actions in page) | **Create** `src/app/(portal)/admin/sap/actions.ts` — **Modify** `src/app/(portal)/admin/sap/page.tsx` (import actions only) |
| SAP action tests | **Create** `src/app/(portal)/admin/sap/actions.test.ts` |
| Member-tags mutations | **Create** `src/app/(portal)/admin/member-tags/actions.ts` — **Modify** `src/app/(portal)/admin/member-tags/page.tsx` |
| Member-tags tests | **Create** `src/app/(portal)/admin/member-tags/actions.test.ts` |
| Tickets mutations | **Create** `src/app/(portal)/admin/tickets/actions.ts` — **Modify** `src/app/(portal)/admin/tickets/page.tsx` |
| Tickets tests | **Create** `src/app/(portal)/admin/tickets/actions.test.ts` |
| Verification-only | Read [`src/app/(portal)/admin/documents/actions.ts`](../../../src/app/(portal)/admin/documents/actions.ts) `requireAdminContext` usages |

---

### Task 1: SAP admin actions module + guards

**Files:**

- Create: `src/app/(portal)/admin/sap/actions.ts`
- Modify: `src/app/(portal)/admin/sap/page.tsx` (remove embedded server functions; wire imports)
- Test: `src/app/(portal)/admin/sap/actions.test.ts`

- [ ] **Step 1: Create `actions.ts` with shared guard and moved handlers**

Top of **`src/app/(portal)/admin/sap/actions.ts`**:

```ts
"use server";

import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { requireAuth } from "@/lib/errors/helpers";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

async function requireAdminMutation() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);
  return supabase;
}
```

Then move **verbatim** these function bodies from `page.tsx`: `addDayAllocation`, `updateDayAllocation`, `deleteDayAllocation`, `updateAllocation`, `createAssignment`, `updateAssignment`, `deleteAssignment` — but replace **first line inside each** `const supabase = await createServiceClient();` with `const supabase = await requireAdminMutation();`.

Export each moved function (`export async function addDayAllocation` …).

Call `invalidate.adminSap()` **only after a successful write** (skip when the Supabase result has `error`). Keep mutation queries, `(supabase as any)` casts, and `logError` calls aligned with existing behavior aside from exiting before invalidation when `error` is set.

- [ ] **Step 2: Slim `sap/page.tsx`**

Remove all `async function ...() { "use server"; ... }` blocks. Add imports:

```ts
import {
  addDayAllocation,
  createAssignment,
  deleteAssignment,
  deleteDayAllocation,
  updateAllocation,
  updateAssignment,
  updateDayAllocation,
} from "./actions";
```

Pass the same identifiers into child components as today.

- [ ] **Step 3: Failing auth test skeleton**

Create `src/app/(portal)/admin/sap/actions.test.ts`:

```ts
import { AuthError } from "@/lib/errors/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminSap: vi.fn() } }));

const mockRequireAdminProfile = vi.fn();
vi.mock("@/lib/queries/profiles", () => ({
  requireAdminProfile: (...args: unknown[]) => mockRequireAdminProfile(...args),
}));

describe("SAP admin actions", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("does not mutate when requireAuth throws before service work", async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    vi.mocked(requireAuth).mockRejectedValue(new AuthError());

    const { addDayAllocation } = await import("./actions");
    const fd = new FormData();
    fd.set("year", "2026");
    fd.set("accessDate", "2026-08-01");
    fd.set("slotsAvailable", "10");
    fd.set("notes", "");

    await expect(addDayAllocation(fd)).rejects.toBeInstanceOf(AuthError);
    expect(mockRequireAdminProfile).not.toHaveBeenCalled();
  });
});
```

Run: `pnpm test -- "src/app/(portal)/admin/sap/actions.test.ts"`

Expected: **PASS** (after Step 3 code exists); if FAIL, adjust import path/mock hoisting until green.

- [ ] **Step 4: Lint / typecheck touched files**

Run: `npx biome check "src/app/(portal)/admin/sap/actions.ts" "src/app/(portal)/admin/sap/page.tsx" "src/app/(portal)/admin/sap/actions.test.ts"`

Run: `pnpm compile`

- [ ] **Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/sap/actions.ts src/app/\(portal\)/admin/sap/page.tsx src/app/\(portal\)/admin/sap/actions.test.ts
git commit -m "Require admin auth for SAP server actions before service-role writes"
```

---

### Task 2: Member-tags admin actions module + guards

**Files:**

- Create: `src/app/(portal)/admin/member-tags/actions.ts`
- Modify: `src/app/(portal)/admin/member-tags/page.tsx`
- Test: `src/app/(portal)/admin/member-tags/actions.test.ts`

- [ ] **Step 1: Create `member-tags/actions.ts`**

Same **`requireAdminMutation()`** pattern as Task 1 (copy the private helper into this file; keep local to avoid cross-module churn).

Move `createTag`, `updateTag`, `deleteTag`, `assignTag`, `removeTag` from `page.tsx`. Replace opening `createServiceClient()` with `await requireAdminMutation()` in **each**.

**Replace** `assignTag` internals that call `supabase.auth.getUser()` for `assigned_by` with the authenticated admin id:

After `await requireAdminMutation()`, you have `user` only if helper returns `{ supabase, userId }`. Adjust `requireAdminMutation` to:

```ts
async function requireAdminMutation() {
  const user = await requireAuth();
  const supabase = createServiceClient();
  await requireAdminProfile(supabase, user.id);
  return { supabase, adminUserId: user.id };
}
```

Then:

```ts
const { supabase, adminUserId } = await requireAdminMutation();
// ...
assigned_by: adminUserId,
```

- [ ] **Step 2: Update `member-tags/page.tsx`**

Strip server functions; import exported actions.

- [ ] **Step 3: Test — auth rejection**

`src/app/(portal)/admin/member-tags/actions.test.ts` — duplicate mock strategy from Task 1; target `createTag` with minimal `FormData` (`name`, `description`, `color`). Assert **`requireAdminProfile`** not called when `requireAuth` throws.

Run: `pnpm test -- "src/app/(portal)/admin/member-tags/actions.test.ts"`

- [ ] **Step 4: Biome + compile**

- [ ] **Step 5: Commit**

```bash
git commit -m "Require admin auth for member-tags mutations and fix assigned_by to use verified session"
```

---

### Task 3: Tickets admin actions + guards

**Files:**

- Create: `src/app/(portal)/admin/tickets/actions.ts`
- Modify: `src/app/(portal)/admin/tickets/page.tsx`
- Test: `src/app/(portal)/admin/tickets/actions.test.ts`

- [ ] **Step 1: Extract `updateTicketStatus` and `updateVehiclePassStatus`** to `actions.ts` using the same **`requireAdminMutation()`** returning `{ supabase }` only (vehicle pass unchanged).

Imports needed: `invalidate`, `logError`, `upsertCampYear`, `requireAuth`, `requireAdminProfile`, `createServiceClient`.

- [ ] **Step 2: `page.tsx` imports both from `./actions`.**

- [ ] **Step 3: Test** — mock `upsertCampYear` (`vi.mock("@/lib/queries/camp-years", ...)`) plus auth mocks; verify when `requireAuth` throws, **`upsertCampYear` never called**:

```ts
vi.mock("@/lib/queries/camp-years", () => ({ upsertCampYear: vi.fn() }));
```

Sample assertion after rejected auth:

```ts
const { upsertCampYear } = await import("@/lib/queries/camp-years");
expect(vi.mocked(upsertCampYear)).not.toHaveBeenCalled();
```

- [ ] **Step 4: Biome + compile + commit**

```bash
git commit -m "Require admin auth before tickets camp-year updates"
```

---

### Task 4: Documents pipeline verification (no code unless gap found)

**Files:**

- Read-only: [`src/app/(portal)/admin/documents/actions.ts`](../../../src/app/(portal)/admin/documents/actions.ts) (~662–671)

- [ ] **Step 1:** Confirm **`updateDocumentMetadata`**, **`saveDocumentSections`**, **`deleteDocument`**, **`getRenderedContract`**, **`getSignatureDownloadUrl`** paths all funnel through **`requireAdminContext()` / `requireAdminSupabase()`** before service writes.

- [ ] **Step 2:** If any exported mutation skips the helper (grep for `createServiceClient()` inside `documents/actions.ts` not preceded by guard in same function), patch that function only and add a focused test entry in **`documents/actions.test.ts`** — otherwise **no commit**.

---

## Self-review

### 1. Spec coverage (WAFW-373 acceptance)

| Requirement | Task |
|-------------|------|
| SAP page server actions guarded | Task 1 |
| Member-tags create/update/delete/assign guarded | Task 2 |
| Other admin inline actions (tickets) | Task 3 |
| Documents delegated from `[id]/page.tsx` | Task 4 verify |
| Pattern aligned with `requireAuth` + admin profile | Tasks 1–3 |

### 2. Placeholder scan

No TBD/FIXME; commands and code blocks are concrete.

### 3. Type consistency

- `requireAdminMutation` returns **`supabase`** only in SAP/tickets vs **`{ supabase, adminUserId }`** in member-tags — **intentionally** adjust only where `assigned_by` needs the authenticated id.

---

## Execution handoff

**Plan saved to [`docs/superpowers/plans/2026-05-11-wafw-373-admin-server-actions-auth.md`](./2026-05-11-wafw-373-admin-server-actions-auth.md). Two execution options:**

**1. Subagent-driven (recommended)** — Dispatch a fresh subagent per task; review between tasks for fast iteration. Use the Superpowers workflow **superpowers:subagent-driven-development**.

**2. Inline execution** — Run tasks in order in one session with checkpoints. Use the Superpowers workflow **superpowers:executing-plans**.


**Which approach do you want?**
