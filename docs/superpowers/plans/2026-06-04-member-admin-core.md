# Member Admin Core + Embed Routes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover the deleted member admin core into `@playa-os/portal-data` and re-home the admin member embed routes onto it, restoring `admin.members.create/update/deactivate` (PLA-702 sub-project 2).

**Architecture:** A `db`-injected, `Result`-returning member core in portal-data (recovered from git `70cff88d`, Supabase auth provisioning via `@playa-os/portal-infra/supabase/*`, analytics dropped). A Hono router in `services/api` (`POST /` create, `PATCH /:id` update-or-deactivate) authenticates the admin JWT and maps `MemberWriteResult` → HTTP. tRPC and apps/portal are NOT touched.

**Tech Stack:** TypeScript, Drizzle (`@playa-os/db`), Hono, Zod, Vitest, Supabase service client, `@playa-os/portal-data` contracts + plan-limits.

**Spec:** `docs/superpowers/specs/2026-06-04-member-admin-core-design.md` · **ADR:** 032 (pattern, already merged).

---

## File Structure

- **Create** `packages/portal-data/src/members/admin.ts` — recovered core (`createMemberForOrg`, `updateMemberForOrg`, `deactivateMemberForOrg` + inline helpers).
- **Create** `packages/portal-data/src/members/admin.test.ts` — core unit tests.
- **Create** `services/api/src/routes/embed/admin/members.ts` — Hono `embedAdminMembers` router.
- **Create** `services/api/src/routes/embed/admin/__tests__/members.test.ts` — route tests.
- **Modify** `services/api/src/index.ts` — import + mount the router.

`package.json` change required: add an explicit `./members/*` entry to portal-data's `exports` (mirroring `./applications/*`). The `./*/*` wildcard does NOT resolve under Turbopack in the `services/api` build — an explicit subpath export is needed.

### Reference facts (verified)

- Deleted core deps all resolve unchanged: `@playa-os/portal-data/contracts` (`assertValidProfileStatus`, `assertValidProfileTransition`, `ContractError`, `ProfileStatus`), `@playa-os/portal-data/gates/plan-limits` (`checkPlanLimit`, `PlanLimitError`, `statusCountsAgainstMemberCap`, `statusCountsAgainstAdminCap`), `@playa-os/portal-infra/supabase/admin` (`buildSupabaseUserMetadata`, `isDuplicateSupabaseUserError`), `@playa-os/portal-infra/supabase/server` (`createServiceClient`).
- `ASSIGNABLE_MEMBER_ROLES` + `AssignableRole` are defined **inline** in the deleted file — they recover with it.
- The only adaptations are: inject `db`, repoint `@/lib/drizzle`+root-schema → `@playa-os/db/schema`, and drop the `@/lib/analytics` (`track`/`EVENTS`) import + its 3 call sites.
- db type: `PostgresJsDatabase<DbSchema>` (`PostgresJsDatabase` from `drizzle-orm/postgres-js`, `DbSchema` from `@playa-os/db/client`).
- `authenticateEmbedAdminRequest(request: NextRequest)` (from `@playa-os/portal-infra/embed/auth`) returns `{ orgId, profileId, supabaseUserId, role, error: null }` or `{ ..., error, status: 401|403 }`; only reads headers → pass `c.req.raw as unknown as NextRequest`.
- api-client paths: `admin.members.create` = POST `/admin/members`; `update`/`deactivate` = PATCH `/admin/members/:id` (via `buildEmbedUrl` → `/api/embed/v1/...`).

---

## Task 1: Recover the member core into portal-data

**Files:**
- Create: `packages/portal-data/src/members/admin.ts`

- [ ] **Step 1: Recover the deleted file verbatim**

```bash
mkdir -p packages/portal-data/src/members
git show 70cff88d:src/lib/members/admin.ts > packages/portal-data/src/members/admin.ts
```
Read the whole file before editing.

- [ ] **Step 2: Replace the import block**

Replace everything from the first `import` line down to AND INCLUDING `import { profiles } from "@/lib/drizzle/schema/schema";` with exactly:

```ts
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import {
  assertValidProfileStatus,
  assertValidProfileTransition,
  ContractError,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import {
  checkPlanLimit,
  PlanLimitError,
  statusCountsAgainstAdminCap,
  statusCountsAgainstMemberCap,
} from "@playa-os/portal-data/gates/plan-limits";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { and, eq } from "drizzle-orm";
```

Note: `DbSchema` must be imported as a *type*. If `import { DbSchema }` causes a lint/TS "type-only import" warning, change it to `import type { DbSchema } from "@playa-os/db/client";`. Removed: `@/lib/analytics` (`EVENTS`, `track`), `@/lib/drizzle` (`db`), root schema.

- [ ] **Step 3: Inject `db` into all three exported functions**

The three exported functions (`createMemberForOrg`, `updateMemberForOrg`, `deactivateMemberForOrg`) use a module-level `db`. Add `db` to each input.

In `CreateMemberInput` and `UpdateMemberInput` add as the first field:
```ts
  db: PostgresJsDatabase<DbSchema>;
```
And in the inline-typed `deactivateMemberForOrg` input object add the same `db` field.

Destructure `db` in each function body (e.g. `const { db, orgId, actorProfileId } = input;`). The bodies already call `db.insert(...)`, `db.query.profiles.findFirst(...)`, `db.update(...)` — those now use the injected `db`.

- [ ] **Step 4: Drop the analytics calls**

Remove the three `track(...)` call sites (in `createMemberForOrg`, `updateMemberForOrg`, `deactivateMemberForOrg`). They reference the now-removed `track`/`EVENTS`. Delete just those lines — keep everything else (the `return { ok: true, ... }` that followed each stays).

- [ ] **Step 5: Verify it typechecks**

Run: `pnpm --filter @playa-os/portal-data exec tsc --noEmit -p tsconfig.json 2>&1 | head -40`
Expected: no errors referencing `members/admin.ts`. Fix any dangling references to removed imports.

- [ ] **Step 6: Commit**

```bash
git add packages/portal-data/src/members/admin.ts
git commit -m "feat(portal-data): recover member admin core (PLA-702)"
```

---

## Task 2: Core unit tests

**Files:**
- Create: `packages/portal-data/src/members/admin.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/portal-data/src/members/admin.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

const supa = vi.hoisted(() => ({ createUser: vi.fn(), deleteUser: vi.fn() }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({
  createServiceClient: () => ({ auth: { admin: { createUser: supa.createUser, deleteUser: supa.deleteUser } } }),
}));
vi.mock("@playa-os/portal-infra/supabase/admin", () => ({
  buildSupabaseUserMetadata: () => ({}),
  isDuplicateSupabaseUserError: (e: { message?: string } | null) => Boolean(e?.message?.includes("already")),
}));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return {
    checkPlanLimit: (...a: unknown[]) => planLimit.check(...a),
    PlanLimitError,
    statusCountsAgainstMemberCap: () => true,
    statusCountsAgainstAdminCap: () => true,
  };
});

import { PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";
import { createMemberForOrg, deactivateMemberForOrg, updateMemberForOrg } from "./admin";

function createDb(opts: { insertReturns?: Array<{ id: string }> }) {
  return {
    insert: () => ({
      values: () => ({ onConflictDoNothing: () => ({ returning: () => Promise.resolve(opts.insertReturns ?? [{ id: "p1" }]) }) }),
    }),
  } as never;
}
function rwDb(opts: { existing?: Record<string, unknown> }) {
  return {
    query: { profiles: { findFirst: () => Promise.resolve(opts.existing) } },
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
  } as never;
}

const actor = { orgId: "org-1", actorProfileId: "admin-1" } as const;

describe("createMemberForOrg", () => {
  it("creates a supabase user + profile and returns profileId", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: { user: { id: "su-1" } }, error: null });
    const res = await createMemberForOrg({
      db: createDb({ insertReturns: [{ id: "p1" }] }), ...actor,
      firstName: "A", lastName: "B", email: "a@e.com",
    });
    expect(res).toEqual({ ok: true, value: { profileId: "p1" } });
    expect(supa.createUser).toHaveBeenCalled();
  });

  it("returns plan_limit when the cap is hit (before any auth write)", async () => {
    planLimit.check.mockRejectedValue(new PlanLimitError("full"));
    const res = await createMemberForOrg({
      db: createDb({}), ...actor, firstName: "A", lastName: "B", email: "a@e.com",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("plan_limit");
    expect(supa.createUser).not.toHaveBeenCalled();
  });

  it("returns conflict and rolls back the supabase user when the profile insert conflicts", async () => {
    planLimit.check.mockResolvedValue(undefined);
    supa.createUser.mockResolvedValue({ data: { user: { id: "su-1" } }, error: null });
    supa.deleteUser.mockResolvedValue({ error: null });
    const res = await createMemberForOrg({
      db: createDb({ insertReturns: [] }), ...actor, firstName: "A", lastName: "B", email: "a@e.com",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
    expect(supa.deleteUser).toHaveBeenCalledWith("su-1");
  });

  it("returns validation for an invalid role", async () => {
    const res = await createMemberForOrg({
      db: createDb({}), ...actor, firstName: "A", lastName: "B", email: "a@e.com",
      role: "owner" as never,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("updateMemberForOrg", () => {
  it("returns not_found when the member is missing in the org", async () => {
    const res = await updateMemberForOrg({ db: rwDb({ existing: undefined }), ...actor, profileId: "p1", firstName: "X" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("updates and returns profileId", async () => {
    const res = await updateMemberForOrg({ db: rwDb({ existing: { id: "p1" } }), ...actor, profileId: "p1", firstName: "X" });
    expect(res).toEqual({ ok: true, value: { profileId: "p1" } });
  });
});

describe("deactivateMemberForOrg", () => {
  it("returns not_found when missing", async () => {
    const res = await deactivateMemberForOrg({ db: rwDb({ existing: undefined }), ...actor, profileId: "p1" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("soft-deactivates an active member", async () => {
    const res = await deactivateMemberForOrg({ db: rwDb({ existing: { status: "active" } }), ...actor, profileId: "p1" });
    expect(res).toEqual({ ok: true, value: { profileId: "p1", status: "inactive" } });
  });
});
```

- [ ] **Step 2: Run tests, verify behavior**

Run: `npx vitest run packages/portal-data/src/members/admin.test.ts`
Expected: PASS. If a mock shape mismatches (e.g. the core awaits `db.insert().values().onConflictDoNothing().returning()` in a different chain order, or `assertValidProfileStatus` rejects the default `"active"` status), read `admin.ts` and adjust ONLY the test mocks to match — do NOT change the core. The default `status` is `"active"`; ensure the contracts mock is NOT stubbed (use the real `assertValidProfileStatus`, which accepts `"active"`).

- [ ] **Step 3: Commit**

```bash
git add packages/portal-data/src/members/admin.test.ts
git commit -m "test(portal-data): member admin core unit tests (PLA-702)"
```

---

## Task 3: Embed member routes

**Files:**
- Create: `services/api/src/routes/embed/admin/members.ts`
- Create: `services/api/src/routes/embed/admin/__tests__/members.test.ts`
- Modify: `services/api/src/index.ts`

- [ ] **Step 1: Write the failing route tests**

Create `services/api/src/routes/embed/admin/__tests__/members.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), deactivate: vi.fn() }));
vi.mock("@playa-os/portal-data/members/admin", () => ({
  createMemberForOrg: (...a: unknown[]) => core.create(...a),
  updateMemberForOrg: (...a: unknown[]) => core.update(...a),
  deactivateMemberForOrg: (...a: unknown[]) => core.deactivate(...a),
}));

vi.mock("@playa-os/db/client", () => ({ db: {} }));

import { embedAdminMembers } from "../members";

function post(body: unknown) {
  return embedAdminMembers.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}
function patch(id: string, body: unknown) {
  return embedAdminMembers.request(`/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

const validCreate = { firstName: "A", lastName: "B", email: "a@e.com" };

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", supabaseUserId: "s-1", role: "admin", error: null });
});

describe("POST / (create member)", () => {
  it("201 with profileId", async () => {
    core.create.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    const res = await post(validCreate);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ profileId: "p1" });
  });
  it("400 on invalid body", async () => {
    const res = await post({ firstName: "A" });
    expect(res.status).toBe(400);
    expect(core.create).not.toHaveBeenCalled();
  });
  it("409 on conflict", async () => {
    core.create.mockResolvedValue({ ok: false, code: "conflict", error: "dup" });
    expect((await post(validCreate)).status).toBe(409);
  });
  it("402 on plan_limit", async () => {
    core.create.mockResolvedValue({ ok: false, code: "plan_limit", error: "full" });
    expect((await post(validCreate)).status).toBe(402);
  });
  it("403 on admin auth failure", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, supabaseUserId: null, role: null, error: "Admin access required", status: 403 });
    expect((await post(validCreate)).status).toBe(403);
  });
});

describe("PATCH /:id", () => {
  it("200 update returns profileId", async () => {
    core.update.mockResolvedValue({ ok: true, value: { profileId: "p1" } });
    const res = await patch("p1", { firstName: "X" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: "p1" });
    expect(core.deactivate).not.toHaveBeenCalled();
  });
  it("200 deactivate when status=inactive (routes to deactivate)", async () => {
    core.deactivate.mockResolvedValue({ ok: true, value: { profileId: "p1", status: "inactive" } });
    const res = await patch("p1", { status: "inactive" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ profileId: "p1", status: "inactive" });
    expect(core.update).not.toHaveBeenCalled();
  });
  it("404 when core returns not_found", async () => {
    core.update.mockResolvedValue({ ok: false, code: "not_found", error: "missing" });
    expect((await patch("p1", { firstName: "X" })).status).toBe(404);
  });
  it("400 on invalid body (bad status literal)", async () => {
    const res = await patch("p1", { status: "active" });
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run test, verify it FAILS** (cannot resolve `../members`).

Run: `npx vitest run services/api/src/routes/embed/admin/__tests__/members.test.ts`

- [ ] **Step 3: Create the route**

Create `services/api/src/routes/embed/admin/members.ts`:

```ts
import type { NextRequest } from "next/server";

import { db } from "@playa-os/db/client";
import { createMemberForOrg, deactivateMemberForOrg, updateMemberForOrg } from "@playa-os/portal-data/members/admin";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for members (PLA-702, re-homed from the deleted root routes
 * src/app/api/embed/v1/admin/members/* — PLA-489). Mounted at /api/embed/v1/admin/
 * members. Bearer-only admin JWT (org + role from verified claims). CORS via the
 * global middleware in index.ts.
 */
const embedAdminMembers = new Hono();

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().nullable().optional(),
  role: z.enum(["member", "admin", "super_admin"]).optional(),
  status: z.string().optional(),
});

const patchSchema = z.object({
  firstName: z.string().min(1).optional(),
  lastName: z.string().min(1).optional(),
  phone: z.string().nullable().optional(),
  status: z.literal("inactive").optional(),
});

embedAdminMembers.post("/", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await createMemberForOrg({
    db,
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    email: parsed.data.email,
    phone: parsed.data.phone ?? null,
    role: parsed.data.role,
    status: parsed.data.status,
  });

  if (!result.ok) {
    const status =
      result.code === "validation" ? 400 : result.code === "conflict" ? 409 : result.code === "plan_limit" ? 402 : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json({ profileId: result.value.profileId }, 201);
});

embedAdminMembers.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = patchSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const id = c.req.param("id");

  if (parsed.data.status === "inactive") {
    const result = await deactivateMemberForOrg({ db, orgId: auth.orgId, actorProfileId: auth.profileId, profileId: id });
    if (!result.ok) {
      const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
      return c.json({ error: result.error, code: result.code }, status);
    }
    return c.json({ profileId: result.value.profileId, status: result.value.status }, 200);
  }

  const result = await updateMemberForOrg({
    db,
    orgId: auth.orgId,
    actorProfileId: auth.profileId,
    profileId: id,
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    phone: parsed.data.phone,
  });
  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "validation" ? 400 : 500;
    return c.json({ error: result.error, code: result.code }, status);
  }
  return c.json({ profileId: result.value.profileId }, 200);
});

export { embedAdminMembers };
```

- [ ] **Step 4: Run the route test, verify PASS (9).**

- [ ] **Step 5: Mount in index.ts**

In `services/api/src/index.ts`, add next to the other embed admin import/mount (`embedAdminApplications`):
```ts
import { embedAdminMembers } from "./routes/embed/admin/members";
```
```ts
app.route("/api/embed/v1/admin/members", embedAdminMembers);
```

- [ ] **Step 6: Commit**

```bash
git add services/api/src/routes/embed/admin/members.ts services/api/src/routes/embed/admin/__tests__/members.test.ts services/api/src/index.ts
git commit -m "feat(api): admin embed member routes — create/update/deactivate (PLA-702)"
```

---

## Task 4: Full verification

**Files:** none (verification only)

- [ ] **Step 1: Run the affected suites**

Run: `npx vitest run packages/portal-data/src/members services/api/src/routes/embed/admin`
Expected: all PASS (member core + both admin route suites: applications from sub-project 1 + members).

- [ ] **Step 2: Build services/api (the type gate)**

Run: `pnpm --filter @playa-os/api run build`
Expected: `Compiled successfully` + `Finished TypeScript`, no errors. Confirms the `@playa-os/portal-data/members/admin` import resolves, the route typechecks, and the mount compiles.

- [ ] **Step 3: Lint changed files**

Run:
```bash
npx biome check packages/portal-data/src/members/admin.ts packages/portal-data/src/members/admin.test.ts services/api/src/routes/embed/admin/members.ts services/api/src/routes/embed/admin/__tests__/members.test.ts services/api/src/index.ts
```
Expected: no errors (`--write` then re-run tests if it reports fixable formatting).

- [ ] **Step 4: Confirm wiring + api-client contract**

Run:
```bash
grep -n "embed/v1/admin/members" services/api/src/index.ts
grep -n "admin/members" packages/api-client/src/client.ts
```
Expected: route mounted at `/api/embed/v1/admin/members`; api-client `admin.members.create` (POST `/admin/members`) + `update`/`deactivate` (PATCH `/admin/members/:id`) match.

- [ ] **Step 5: Commit any lint fixups**

```bash
git add -A
git commit -m "chore: lint fixups for admin member routes (PLA-702)" || echo "nothing to commit"
```

---

## Post-implementation (out of scope, tracked under PLA-702)

- Converge tRPC `profiles` + `apps/portal` `createMemberForOrg` onto this shared core.
- Then PLA-698 (admin annotations API) on the `embed/admin` foundation.
