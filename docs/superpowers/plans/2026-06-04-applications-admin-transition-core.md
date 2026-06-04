# Applications Admin Transition Core + Embed Route — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Recover the deleted unified application-transition core into `@playa-os/portal-data` and expose it via a re-homed admin embed route, restoring `admin.applications.transition` (PLA-702 sub-project 1).

**Architecture:** A framework-agnostic, `db`-injected, `Result`-returning core in portal-data (recovered from git `70cff88d`, DB-only side-effects). A Hono `PATCH /api/embed/v1/admin/applications/:id` route in `services/api` authenticates the admin JWT and maps the core's `Result` to HTTP. The tRPC routers are NOT touched.

**Tech Stack:** TypeScript, Drizzle (`@playa-os/db`), Hono, Zod, Vitest, `@playa-os/portal-data` contracts + plan-limits.

**Spec:** `docs/superpowers/specs/2026-06-04-applications-admin-transition-core-design.md`

---

## File Structure

- **Create** `packages/portal-data/src/applications/transition.ts` — recovered core `transitionApplicationForOrg` + `auditActionForTransition` helper.
- **Create** `packages/portal-data/src/applications/transition.test.ts` — core unit tests.
- **Modify** `packages/portal-data/package.json` — add `./applications/*` to the `exports` map.
- **Create** `services/api/src/routes/embed/admin/applications.ts` — Hono `embedAdminApplications` router.
- **Create** `services/api/src/routes/embed/admin/__tests__/applications.test.ts` — route integration tests.
- **Modify** `services/api/src/index.ts` — import + mount the router.
- **Create** `docs/decisions/032-embed-admin-shared-core.md` — ADR.

### Reference facts (verified)

- Recovered core deps all exist: `@playa-os/portal-data/contracts` (`assertValidTransition`, `canApprove`, `canSendInterviewInvite`, `canMarkInterviewComplete`, `assertValidProfileTransition`, `assertApplicationProfileSync`, `ContractError`, `ApplicationStatus`, `ProfileStatus`, `APPLICATION_STATUSES`), `@playa-os/portal-data/gates/plan-limits` (`checkPlanLimit`, `PlanLimitError`, `Tx`), `@playa-os/portal-infra/errors/logger` (`logError`), and schema tables `applications`, `profiles`, `memberCampYears`, `organizations`, `applicationAuditLogs` from `@playa-os/db/schema`.
- All columns the core writes exist on the current schema: `decisionMadeByUserId`, `interviewedAt`, `decisionMadeAt`, `assignedInterviewerId`, `reviewedAt`.
- `authenticateEmbedAdminRequest(request: NextRequest)` (from `@playa-os/portal-infra/embed/auth`) returns `{ orgId, profileId, supabaseUserId, role, error: null }` on success or `{ ..., error: string, status: 401|403 }`. It only reads `request.headers`; in Hono pass `c.req.raw as unknown as NextRequest`.
- Next ADR number is `032` (031 is the highest existing).

---

## Task 1: Recover the transition core into portal-data

**Files:**
- Create: `packages/portal-data/src/applications/transition.ts`
- Modify: `packages/portal-data/package.json`

- [ ] **Step 1: Recover the deleted file verbatim**

Run:
```bash
mkdir -p packages/portal-data/src/applications
git show 70cff88d:src/lib/applications/transition.ts > packages/portal-data/src/applications/transition.ts
```

- [ ] **Step 2: Replace the import block**

The recovered file's top imports reference deleted root modules. Replace everything from the first `import` line down to (and including) the line `import { sendApplicantStatusEmail } from "./notifications";` with exactly:

```ts
import {
  type ApplicationStatus,
  assertApplicationProfileSync,
  assertValidProfileTransition,
  assertValidTransition,
  ContractError,
  canApprove,
  canMarkInterviewComplete,
  canSendInterviewInvite,
  type ProfileStatus,
} from "@playa-os/portal-data/contracts";
import { checkPlanLimit, PlanLimitError, type Tx } from "@playa-os/portal-data/gates/plan-limits";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, sql } from "drizzle-orm";

import {
  applicationAuditLogs,
  applications,
  memberCampYears,
  organizations,
  profiles,
} from "@playa-os/db/schema";
```

(Removed: `getCampBranding`, `pushNoop`/`sendPush`, root `@/lib/analytics`, `@/lib/analytics/destinations/brevo`, `@/lib/app-url`, root `@/lib/drizzle`, root schema import, and `./notifications`.)

- [ ] **Step 3: Inject `db` as a parameter and drop the module-level `db`**

The recovered core uses a module-level `db` (from the deleted import) inside `db.transaction(...)`. Change the function signature input to add `db` and use it. Find the input type and the `db.transaction` call.

Change the input interface to:
```ts
export async function transitionApplicationForOrg(input: {
  db: Tx | { transaction: Tx["transaction"] };
  orgId: string;
  applicationId: string;
  to: ApplicationStatus;
  actorProfileId: string;
  rejectionReason?: string;
}): Promise<TransitionApplicationResult> {
  const { db, orgId, applicationId, to, actorProfileId } = input;
```
(Add `db` to both the type and the destructure; keep the rest of the body unchanged. The body already calls `db.transaction(async (tx) => {...})`, which now resolves to the injected `db`.)

- [ ] **Step 4: Drop the deleted side-effect dispatch**

Near the end of the function, after the `try/catch` that produces `notify`, the recovered code calls `await dispatchTransitionSideEffects({ orgId, applicationId, notify });` and may reference a trailing comment about cache invalidation. Replace that call (and any now-dangling reference to `dispatchTransitionSideEffects` / the `notify` post-tx usage) with:

```ts
  // TODO(PLA-702): dispatch applicant status email + push via SES/workers when wired.
  // Parity note: the current tRPC per-action procedures also skip these (TODOs),
  // so DB-only effects keep embed + portal behavior aligned.
  void notify;

  return { ok: true, value: { applicationId, status: to } };
```

Then delete the `dispatchTransitionSideEffects` function definition and the `PostTxNotify`-only helpers IF they are now unused. Keep `auditActionForTransition` (still used inside the transaction). Keep the `notify` variable assignment inside the `try` (the transaction returns it) — `void notify;` consumes it to avoid an unused-var lint error. If the recovered function already returns the success Result inside the try, adapt so there is exactly one success return after the transaction; the function must return `{ ok: true, value: { applicationId, status: to } }` on success.

- [ ] **Step 5: Verify the file typechecks in isolation**

Run: `pnpm --filter @playa-os/portal-data exec tsc --noEmit -p tsconfig.json 2>&1 | head -30`
Expected: no errors referencing `transition.ts`. (If `dispatchTransitionSideEffects` or removed imports are still referenced, fix per Steps 2/4.)

- [ ] **Step 6: Add the portal-data export entry**

In `packages/portal-data/package.json`, the `exports` map has `./contracts`, `./gates`, `./config/*`, etc. Add an `./applications/*` entry mirroring the shape of the existing `./gates/*` (or `./config/*`) entry so `@playa-os/portal-data/applications/transition` resolves. Match the existing entries' `types`/`import`/`default` keys exactly (copy the `./config/*` block and rename `config` → `applications`).

- [ ] **Step 7: Commit**

```bash
git add packages/portal-data/src/applications/transition.ts packages/portal-data/package.json
git commit -m "feat(portal-data): recover transitionApplicationForOrg core (PLA-702)"
```

---

## Task 2: Core unit tests

**Files:**
- Create: `packages/portal-data/src/applications/transition.test.ts`

- [ ] **Step 1: Write the failing tests**

The core runs everything inside `db.transaction(cb)`. The mock invokes the callback with a `tx` whose methods are chainable/awaitable. Create the test:

```ts
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const planLimit = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock("@playa-os/portal-data/gates/plan-limits", () => {
  class PlanLimitError extends Error {}
  return { checkPlanLimit: (...a: unknown[]) => planLimit.check(...a), PlanLimitError };
});

import { PlanLimitError } from "@playa-os/portal-data/gates/plan-limits";
import { transitionApplicationForOrg } from "./transition";

// Build a tx whose select() resolves to queued rows and whose write ops resolve.
function makeTx(opts: {
  application?: Record<string, unknown> | undefined;
  profileStatus?: string | null;
  profileNameEmail?: { name: string | null; email: string } | null;
}) {
  let selectCall = 0;
  const tx: Record<string, unknown> = {
    select: () => ({
      from: () => ({
        where: () => {
          selectCall += 1;
          // 1st select = application; 2nd = current profile status; 3rd = profile name/email
          if (selectCall === 1) return Promise.resolve(opts.application ? [opts.application] : []);
          if (selectCall === 2) return Promise.resolve([{ status: opts.profileStatus ?? null }]);
          return Promise.resolve([opts.profileNameEmail ?? { name: "X", email: "x@e.com" }]);
        },
      }),
    }),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    insert: () => ({
      values: () => ({ onConflictDoNothing: () => Promise.resolve(), then: (r: (v: unknown) => unknown) => r(undefined) }),
    }),
    execute: () => Promise.resolve([{ interviewer_id: "int-1" }]),
  };
  return tx;
}

function makeDb(tx: unknown) {
  return { transaction: async (cb: (tx: unknown) => unknown) => cb(tx) };
}

const base = {
  orgId: "org-1",
  applicationId: "app-1",
  actorProfileId: "admin-1",
} as const;

describe("transitionApplicationForOrg", () => {
  it("returns ok for a valid transition (interviewed → approved)", async () => {
    planLimit.check.mockResolvedValue(undefined);
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: "int-1" },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res).toEqual({ ok: true, value: { applicationId: "app-1", status: "approved" } });
  });

  it("returns not_found when the application is missing in the org", async () => {
    const tx = makeTx({ application: undefined });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("returns invalid_transition for an illegal state change", async () => {
    const tx = makeTx({
      application: { userId: "u1", status: "approved", agreesToPrinciples: true, assignedInterviewerId: null },
      profileStatus: "approved",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "invite_sent" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_transition");
  });

  it("returns invalid_transition when approving without agreesToPrinciples", async () => {
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: false, assignedInterviewerId: null },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("invalid_transition");
  });

  it("returns capacity when the members plan limit is hit on approve", async () => {
    planLimit.check.mockRejectedValue(new PlanLimitError("Camp is full"));
    const tx = makeTx({
      application: { userId: "u1", status: "interviewed", agreesToPrinciples: true, assignedInterviewerId: null },
      profileStatus: "interviewed",
    });
    const res = await transitionApplicationForOrg({ db: makeDb(tx) as never, ...base, to: "approved" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("capacity");
  });
});
```

- [ ] **Step 2: Run tests, verify behavior**

Run: `npx vitest run packages/portal-data/src/applications/transition.test.ts`
Expected: PASS. If a select-call-ordering assumption is wrong (the core may issue the profile-status select before/after differently), adjust `makeTx`'s `selectCall` branches to match the actual query order in `transition.ts` — read the core to confirm the order, then align the mock. Do NOT change the core to fit the test.

- [ ] **Step 3: Commit**

```bash
git add packages/portal-data/src/applications/transition.test.ts
git commit -m "test(portal-data): transition core unit tests (PLA-702)"
```

---

## Task 3: Embed admin transition route

**Files:**
- Create: `services/api/src/routes/embed/admin/applications.ts`
- Create: `services/api/src/routes/embed/admin/__tests__/applications.test.ts`
- Modify: `services/api/src/index.ts`

- [ ] **Step 1: Write the failing route test**

Create `services/api/src/routes/embed/admin/__tests__/applications.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedAdminRequest: (...a: unknown[]) => auth.fn(...a),
}));

const core = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: (...a: unknown[]) => core.fn(...a),
}));

vi.mock("@playa-os/db/client", () => ({ db: {} }));

import { embedAdminApplications } from "../applications";

function patch(id: string, body: unknown) {
  return embedAdminApplications.request(`/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", supabaseUserId: "s-1", role: "admin", error: null });
});

describe("PATCH /:id (admin transition)", () => {
  it("200 on successful transition", async () => {
    core.fn.mockResolvedValue({ ok: true, value: { applicationId: "app-1", status: "approved" } });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ applicationId: "app-1", status: "approved" });
  });

  it("404 when core returns not_found", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "not_found", error: "Application not found" });
    const res = await patch("missing", { to: "approved" });
    expect(res.status).toBe(404);
  });

  it("400 when core returns invalid_transition", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "invalid_transition", error: "bad" });
    const res = await patch("app-1", { to: "invite_sent" });
    expect(res.status).toBe(400);
  });

  it("409 when core returns capacity", async () => {
    core.fn.mockResolvedValue({ ok: false, code: "capacity", error: "full" });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(409);
  });

  it("400 on invalid body (bad status enum)", async () => {
    const res = await patch("app-1", { to: "not_a_status" });
    expect(res.status).toBe(400);
    expect(core.fn).not.toHaveBeenCalled();
  });

  it("403 when the admin auth fails", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, supabaseUserId: null, role: null, error: "Admin access required", status: 403 });
    const res = await patch("app-1", { to: "approved" });
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run test, verify it FAILS** (cannot resolve `../applications`).

Run: `npx vitest run services/api/src/routes/embed/admin/__tests__/applications.test.ts`

- [ ] **Step 3: Create the route**

Create `services/api/src/routes/embed/admin/applications.ts`:

```ts
import type { NextRequest } from "next/server";

import { db } from "@playa-os/db/client";
import { APPLICATION_STATUSES } from "@playa-os/portal-data/contracts";
import { transitionApplicationForOrg } from "@playa-os/portal-data/applications/transition";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for applications (PLA-702, re-homed from the deleted root
 * route src/app/api/embed/v1/admin/applications/[id]/route.ts — PLA-489). Mounted
 * at /api/embed/v1/admin/applications. Bearer-only admin JWT (no X-Camp-Key — org
 * + role come from the verified claims). CORS via the global middleware in index.ts.
 */
const embedAdminApplications = new Hono();

const transitionSchema = z.object({
  to: z.enum(APPLICATION_STATUSES),
  rejectionReason: z.string().optional(),
});

embedAdminApplications.patch("/:id", async (c) => {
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

  const parsed = transitionSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await transitionApplicationForOrg({
    db,
    orgId: auth.orgId,
    applicationId: c.req.param("id"),
    to: parsed.data.to,
    actorProfileId: auth.profileId,
    rejectionReason: parsed.data.rejectionReason,
  });

  if (!result.ok) {
    const status = result.code === "not_found" ? 404 : result.code === "capacity" ? 409 : result.code === "internal" ? 500 : 400;
    return c.json({ error: result.error, code: result.code }, status);
  }

  return c.json({ applicationId: result.value.applicationId, status: result.value.status }, 200);
});

export { embedAdminApplications };
```

- [ ] **Step 4: Run the route test, verify PASS.**

Run: `npx vitest run services/api/src/routes/embed/admin/__tests__/applications.test.ts`

- [ ] **Step 5: Mount in index.ts**

In `services/api/src/index.ts`, add the import next to the other embed imports (`embedApplications`, `embedWaivers`):
```ts
import { embedAdminApplications } from "./routes/embed/admin/applications";
```
And add the mount next to the other embed `app.route(...)` lines:
```ts
app.route("/api/embed/v1/admin/applications", embedAdminApplications);
```

- [ ] **Step 6: Commit**

```bash
git add services/api/src/routes/embed/admin/applications.ts services/api/src/routes/embed/admin/__tests__/applications.test.ts services/api/src/index.ts
git commit -m "feat(api): admin embed applications transition route (PLA-702)"
```

---

## Task 4: ADR

**Files:**
- Create: `docs/decisions/032-embed-admin-shared-core.md`

- [ ] **Step 1: Read an existing ADR for the format**

Run: `sed -n '1,40p' docs/decisions/031-root-marketing-only-separation.md`

- [ ] **Step 2: Write the ADR**

Create `docs/decisions/032-embed-admin-shared-core.md`, matching the format of the existing ADRs (title, Status, Context, Decision, Consequences). Content to capture:
- **Context:** #574 made root marketing-only and deleted the admin embed REST routes + their domain core (`transitionApplicationForOrg`); only the tRPC routers retained a parallel per-action implementation. `@playaos/api-client` `admin.*` methods 404. PLA-698 needs an `embed/admin` foundation.
- **Decision:** Re-home deleted embed surfaces by recovering their domain core into `@playa-os/portal-data` as framework-agnostic, `db`-injected, `Result`-returning functions; build Hono embed routes in `services/api/src/routes/embed/admin/*` on that core; authenticate with `authenticateEmbedAdminRequest`; rely on the global CORS middleware. The tRPC routers keep their existing implementation for now — converging them onto the shared core is deferred to avoid risk to production behavior. DB-only side-effects (email/push deferred to workers) to match current behavior.
- **Consequences:** Restores the admin embed API; establishes the foundation for PLA-698; introduces temporary duplication between the shared core and the tRPC per-action procedures (tracked under PLA-702); no schema change.

- [ ] **Step 3: Commit**

```bash
git add docs/decisions/032-embed-admin-shared-core.md
git commit -m "docs(adr): 032 embed admin shared core (PLA-702)"
```

---

## Task 5: Full verification

**Files:** none (verification only)

- [ ] **Step 1: Run the affected test suites**

Run: `npx vitest run packages/portal-data/src/applications services/api/src/routes/embed/admin`
Expected: all PASS (core + route).

- [ ] **Step 2: Build portal-data (consumers need its dist types)**

Run: `pnpm --filter @playa-os/portal-data build`
Expected: success. Confirms the new file + export entry compile and emit.

- [ ] **Step 3: Build services/api (the real type gate)**

Run: `pnpm --filter @playa-os/api run build`
Expected: `Compiled successfully` + `Finished TypeScript` with no errors. This confirms the route, the `@playa-os/portal-data/applications/transition` import resolution, and the mount all typecheck under Turbopack.

- [ ] **Step 4: Lint changed files**

Run:
```bash
npx biome check packages/portal-data/src/applications/transition.ts packages/portal-data/src/applications/transition.test.ts services/api/src/routes/embed/admin/applications.ts services/api/src/routes/embed/admin/__tests__/applications.test.ts services/api/src/index.ts
```
Expected: no errors (run with `--write` then re-run tests if it reports fixable formatting).

- [ ] **Step 5: Confirm wiring + api-client contract**

Run:
```bash
grep -n "embed/v1/admin/applications" services/api/src/index.ts
grep -n "admin/applications/\${encodeURIComponent" packages/api-client/src/client.ts
```
Expected: the route is mounted at `/api/embed/v1/admin/applications`, and the api-client's `admin.applications.transition` builds the matching `/admin/applications/:id` path (so the published method now resolves to a live endpoint).

- [ ] **Step 6: Commit any lint fixups**

```bash
git add -A
git commit -m "chore: lint fixups for admin transition route (PLA-702)" || echo "nothing to commit"
```

---

## Post-implementation (out of scope, tracked under PLA-702)

- Sub-project 2: member admin core (create/update/deactivate) + embed routes.
- Converge tRPC per-action procedures onto the shared core (remove duplication).
- Wire applicant status email + push via the workers service.
- Then PLA-698 (admin annotations API) on the `embed/admin` foundation.
