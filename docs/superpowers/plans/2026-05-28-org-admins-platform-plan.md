# Org Admins Management at the Platform Level (Slice 1) — Implementation Plan

For agentic workers: REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Execute each task in order; each task's checkbox steps are atomic (write failing test → run-it-fails → implement → run-it-passes → commit). Do not skip the "run-it-fails" step. Use the checkbox syntax (`- [ ]`) and check items off as you complete them.

## Goal

Move org-level admin/account management out of the camp portal and into the platform console (`app.playaos.app`). Ship the **foundational slice**: the shared `requireOrgAccess(orgId, userId)` authz helper in `apps/platform/src/lib/platform-auth.ts` (referenced by every later org-migration slice), the full admin lifecycle implemented as **platform server actions** that query `db` from `@playa-os/db` directly (invite that provisions a Supabase account, change role, demote, remove, last-super_admin guard), a new token-guarded apps/auth user-invite endpoint, and the platform `/orgs/[orgId]/admins` page wired with the component-action prop pattern.

## Architecture

This slice follows the **canonical platform pattern** (confirmed against `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts` + `apps/platform/src/lib/platform-auth.ts`): **no tRPC, no REST api-client, no `appRouter` import**. Platform mutations are `"use server"` server actions in `apps/platform/src/app/orgs/[orgId]/admins/actions.ts` that query `db` from `@playa-os/db` directly and reuse `@playa-os/db` / `@playa-os/portal-data` helpers. (Existing `services/api` tRPC procedures stay as-is for the portal/MCP runtime; the platform slice does NOT depend on them.)

- **Shared authz helper (foundation — defined here):** `requireOrgAccess(orgId, userId)` lives in `apps/platform/src/lib/platform-auth.ts`. It returns the org row if the user is the org **owner** (`organizations.ownerSupabaseUserId === userId`) **OR** has a `profiles` row in that org with `role = "super_admin"`; otherwise it returns `null`. Server actions that get `null` return a `{ success: false, error: "not_authorized" }` Result. This helper is the one every later org-migration slice imports/reuses.
- **Platform server actions:** server actions under `apps/platform/src/app/orgs/[orgId]/admins/actions.ts` take the **route `orgId`**, resolve the caller via `requirePlatformUser()` (Supabase `getUser`), authorize via `requireOrgAccess(orgId, user.id)`, and perform the mutation directly against `db`. Mirrors `integrations/actions.ts`.
- **Last-super_admin guard:** lives in the platform data lib (`apps/platform/src/app/orgs/[orgId]/admins/data.ts`) as `assertNotLastSuperAdmin(orgId, targetProfileId)` — counts active super_admins in the org excluding the target and throws when removing/demoting would leave zero. No tRPC, no `services/api`.
- **apps/auth invite endpoint (unchanged):** `POST /api/admin/users/invite` (Bearer `AUTH_ADMIN_API_TOKEN`, mirrors `oauth/clients/route.ts`) → wrapper `apps/auth/src/lib/supabase/user-admin.ts` calls `supabase.auth.admin.inviteUserByEmail(email, { redirectTo })` with `SUPABASE_SECRET_KEY` server-side; returns `{ userId }` or a clear error. The platform invite action calls this over HTTP via `apps/platform/src/lib/auth-app-client.ts`.
- **No schema change.** Reuse `profiles.role` (member|admin|super_admin), `profiles.status` (existing `invite_sent`), and `profiles.supabaseUserId`.

## Tech Stack

- Auth app: `@playa-os/auth-app` (Next 16 route handlers, `@supabase/supabase-js`).
- Platform: `@playa-os/platform` (Next 16 App Router, `@playaos/ui-kit`, `requirePlatformUser()`, `db` from `@playa-os/db`, Drizzle ORM).
- Tests: Vitest (root config `vitest.config.ts`, jsdom default; apps/auth route tests use `// @vitest-environment node`). Platform action/data tests mock `@playa-os/db` and `@/lib/platform-auth` and assert against the Drizzle query chain.
- Verify (run from repo root after each task): `npx biome check`; `vitest run <file>`; `pnpm --filter @playa-os/platform run build`.

---

## Task 1 — Shared `requireOrgAccess` authz helper (foundation — defined here)

**Files:**
- Modify: `apps/platform/src/lib/platform-auth.ts`
- Test: `apps/platform/src/lib/platform-auth.test.ts`

This is the canonical authz helper every org-migration slice reuses. `requireOrgAccess(orgId, userId)` returns the org row when the user is the org **owner** (`organizations.ownerSupabaseUserId === userId`) OR has a `profiles` row in that org with `role = "super_admin"`; otherwise returns `null`. It queries `db` from `@playa-os/db` directly. No tRPC, no `services/api`. Server actions translate a `null` return into `{ success: false, error: "not_authorized" }`.

Steps:

- [ ] Write the failing test `apps/platform/src/lib/platform-auth.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const orgFindFirst = vi.fn();
const profileFindFirst = vi.fn();

vi.mock("@playa-os/db", () => ({
  db: { query: { organizations: { findFirst: orgFindFirst }, profiles: { findFirst: profileFindFirst } } },
  organizations: {},
  profiles: {},
}));

vi.mock("drizzle-orm", () => ({ and: vi.fn(), eq: vi.fn() }));

import { requireOrgAccess } from "./platform-auth";

const ORG_ID = "00000000-0000-4000-8000-000000000001";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ROW = { id: ORG_ID, name: "Camp Foo", slug: "camp-foo" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("requireOrgAccess", () => {
  it("returns the org when the user is the org owner", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: USER_ID });
    profileFindFirst.mockResolvedValue(undefined);
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toMatchObject({ id: ORG_ID });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("returns the org when the user has a super_admin profile in the org", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: "someone-else" });
    profileFindFirst.mockResolvedValue({ id: "profile-1", role: "super_admin" });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toMatchObject({ id: ORG_ID });
  });

  it("returns null when the user is neither owner nor super_admin of the org", async () => {
    orgFindFirst.mockResolvedValue({ ...ORG_ROW, ownerSupabaseUserId: "someone-else" });
    profileFindFirst.mockResolvedValue({ id: "profile-1", role: "admin" });
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
  });

  it("returns null when the org does not exist", async () => {
    orgFindFirst.mockResolvedValue(undefined);
    await expect(requireOrgAccess(ORG_ID, USER_ID)).resolves.toBeNull();
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/platform/src/lib/platform-auth.test.ts` — expected: `requireOrgAccess is not a function`.

- [ ] Implement by appending `requireOrgAccess` to `apps/platform/src/lib/platform-auth.ts` (adds the `@playa-os/db` + `drizzle-orm` imports at the top of the file):

```ts
import { db, organizations, profiles } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

export interface OrgAccess {
  id: string;
  name: string;
  slug: string;
}

/**
 * Canonical platform org-authz helper (org-migration foundation). Returns the
 * org row when `userId` is the org **owner** (organizations.ownerSupabaseUserId)
 * OR has a `profiles` row in that org with role === "super_admin"; otherwise
 * returns null. Every platform org-migration server action gates on this:
 *
 *   const user = await requirePlatformUser();
 *   const org = await requireOrgAccess(orgId, user.id);
 *   if (!org) return { success: false, error: "not_authorized" };
 *
 * Queries `db` from @playa-os/db directly — no tRPC, no services/api dependency.
 */
export async function requireOrgAccess(orgId: string, userId: string): Promise<OrgAccess | null> {
  const org = await db.query.organizations.findFirst({
    columns: { id: true, name: true, slug: true, ownerSupabaseUserId: true },
    where: eq(organizations.id, orgId),
  });
  if (!org) return null;

  const orgAccess: OrgAccess = { id: org.id, name: org.name, slug: org.slug };
  if (org.ownerSupabaseUserId === userId) return orgAccess;

  const profile = await db.query.profiles.findFirst({
    columns: { role: true },
    where: and(eq(profiles.orgId, orgId), eq(profiles.supabaseUserId, userId)),
  });
  return profile?.role === "super_admin" ? orgAccess : null;
}
```

- [ ] Run it, expect pass: `vitest run apps/platform/src/lib/platform-auth.test.ts` — expected: 4 passing.
- [ ] Lint: `npx biome check apps/platform/src/lib/platform-auth.ts apps/platform/src/lib/platform-auth.test.ts`.
- [ ] Commit: `git add apps/platform/src/lib/platform-auth.ts apps/platform/src/lib/platform-auth.test.ts && git commit -m "feat(platform): requireOrgAccess authz helper (org-migration foundation)"`.

---

## Task 2 — apps/auth Supabase user-invite wrapper

**Files:**
- Create: `apps/auth/src/lib/supabase/user-admin.ts`
- Test: `apps/auth/src/lib/supabase/user-admin.test.ts`

Wrapper around `supabase.auth.admin.inviteUserByEmail`, server-only, using `SUPABASE_SECRET_KEY` (fallback `SUPABASE_SERVICE_ROLE_KEY`) and `getSupabaseUrl()`. Returns `{ userId }`.

Steps:

- [ ] Write the failing test `apps/auth/src/lib/supabase/user-admin.test.ts`:

```ts
// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const inviteUserByEmail = vi.fn();

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({ auth: { admin: { inviteUserByEmail } } })),
}));

const { inviteSupabaseUser } = await import("./user-admin");

describe("inviteSupabaseUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret-key");
  });

  it("calls inviteUserByEmail with the email and redirectTo and returns the created userId", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-1" } }, error: null });
    const result = await inviteSupabaseUser({ email: "new@example.com", redirectTo: "https://camp.playaos.app/welcome" });
    expect(inviteUserByEmail).toHaveBeenCalledWith("new@example.com", {
      redirectTo: "https://camp.playaos.app/welcome",
    });
    expect(result).toEqual({ userId: "supa-user-1" });
  });

  it("omits redirectTo when not provided", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-2" } }, error: null });
    await inviteSupabaseUser({ email: "x@example.com" });
    expect(inviteUserByEmail).toHaveBeenCalledWith("x@example.com", { redirectTo: undefined });
  });

  it("throws when Supabase returns an error", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "already registered" } });
    await expect(inviteSupabaseUser({ email: "dup@example.com" })).rejects.toThrow(/already registered/);
  });

  it("throws when no user is returned", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: null });
    await expect(inviteSupabaseUser({ email: "weird@example.com" })).rejects.toThrow(/did not return a user/);
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/auth/src/lib/supabase/user-admin.test.ts` — expected: `Cannot find module './user-admin'`.

- [ ] Implement `apps/auth/src/lib/supabase/user-admin.ts`:

```ts
import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getSupabaseUrl } from "./env";

export interface InviteSupabaseUserInput {
  email: string;
  redirectTo?: string;
}

export interface InvitedSupabaseUser {
  userId: string;
}

function getSupabaseSecretKey(): string {
  const value = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");
  return value;
}

/**
 * Server-to-server: invite a net-new account by email via Supabase Auth admin.
 * Returns the created Supabase user id so the API can link profiles.supabase_user_id
 * immediately. If the email already has a Supabase user, Supabase surfaces an
 * error which we propagate; the API rolls back its just-created profile.
 */
export async function inviteSupabaseUser(input: InviteSupabaseUserInput): Promise<InvitedSupabaseUser> {
  const supabase = createClient(getSupabaseUrl(), getSupabaseSecretKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase.auth.admin.inviteUserByEmail(input.email, {
    redirectTo: input.redirectTo,
  });

  if (error) {
    throw new Error(`Supabase invite failed: ${error.message}`);
  }
  if (!data.user?.id) {
    throw new Error("Supabase invite did not return a user");
  }

  return { userId: data.user.id };
}
```

- [ ] Run it, expect pass: `vitest run apps/auth/src/lib/supabase/user-admin.test.ts` — expected: 4 passing.
- [ ] Lint: `npx biome check apps/auth/src/lib/supabase/user-admin.ts apps/auth/src/lib/supabase/user-admin.test.ts`.
- [ ] Commit: `git add apps/auth/src/lib/supabase/user-admin.ts apps/auth/src/lib/supabase/user-admin.test.ts && git commit -m "feat(auth): inviteSupabaseUser admin wrapper (org-admins slice 1)"`.

---

## Task 3 — apps/auth `POST /api/admin/users/invite` endpoint

**Files:**
- Create: `apps/auth/src/app/api/admin/users/invite/route.ts`
- Test: `apps/auth/src/app/api/admin/users/invite/route.test.ts`

Token-guarded route mirroring `apps/auth/src/app/api/admin/oauth/clients/route.ts` (Bearer `AUTH_ADMIN_API_TOKEN`, `timingSafeEqual`, `no-store` headers, Zod body, nodejs runtime). Body `{ email, redirectTo? }`. On success returns `{ userId }` (status 201).

Steps:

- [ ] Write the failing test `apps/auth/src/app/api/admin/users/invite/route.test.ts`:

```ts
// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../../lib/supabase/user-admin", () => ({
  inviteSupabaseUser: vi.fn(),
}));

const { inviteSupabaseUser } = await import("../../../../../lib/supabase/user-admin");
const { POST } = await import("./route");

function makeRequest(body: unknown, token = "admin-token") {
  return new Request("https://auth.playaos.app/api/admin/users/invite", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/users/invite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "admin-token");
    vi.mocked(inviteSupabaseUser).mockResolvedValue({ userId: "supa-user-1" });
  });

  it("rejects a missing/invalid bearer token with 401", async () => {
    const res = await POST(makeRequest({ email: "a@b.com" }, "wrong-token") as never);
    expect(res.status).toBe(401);
    expect(inviteSupabaseUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid body (missing email) with 400", async () => {
    const res = await POST(makeRequest({ redirectTo: "https://x.com" }) as never);
    expect(res.status).toBe(400);
    expect(inviteSupabaseUser).not.toHaveBeenCalled();
  });

  it("invites the user and returns 201 with userId for an authorized caller", async () => {
    const res = await POST(makeRequest({ email: "new@example.com", redirectTo: "https://camp.playaos.app/welcome" }) as never);
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ userId: "supa-user-1" });
    expect(inviteSupabaseUser).toHaveBeenCalledWith({
      email: "new@example.com",
      redirectTo: "https://camp.playaos.app/welcome",
    });
  });

  it("returns 502 when the invite wrapper throws", async () => {
    vi.mocked(inviteSupabaseUser).mockRejectedValue(new Error("already registered"));
    const res = await POST(makeRequest({ email: "dup@example.com" }) as never);
    expect(res.status).toBe(502);
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/auth/src/app/api/admin/users/invite/route.test.ts` — expected: `Cannot find module './route'`.

- [ ] Implement `apps/auth/src/app/api/admin/users/invite/route.ts`:

```ts
import { NextResponse } from "next/server";

import { z } from "zod";

import { timingSafeEqual } from "node:crypto";

import { inviteSupabaseUser } from "../../../../../lib/supabase/user-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const inviteUserSchema = z.object({
  email: z.string().email(),
  redirectTo: z.string().url().optional(),
});

function hasValidAdminToken(request: Request): boolean {
  const expected = process.env.AUTH_ADMIN_API_TOKEN;
  if (!expected) return false;
  const actual = request.headers.get("authorization");
  const expectedHeader = `Bearer ${expected}`;
  if (!actual || actual.length !== expectedHeader.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expectedHeader));
}

function json(data: unknown, init: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { ...noStoreHeaders, ...init.headers } });
}

export async function POST(request: Request) {
  if (!hasValidAdminToken(request)) {
    return json({ error: "unauthorized" }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = inviteUserSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  try {
    const result = await inviteSupabaseUser(parsed.data);
    return json(result, { status: 201 });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: server-side admin route observability
    console.error("[auth-app]", "user invite failed", err);
    return json({ error: "invite_failed" }, { status: 502 });
  }
}
```

- [ ] Run it, expect pass: `vitest run apps/auth/src/app/api/admin/users/invite/route.test.ts` — expected: 4 passing.
- [ ] Lint: `npx biome check apps/auth/src/app/api/admin/users/invite/`.
- [ ] Commit: `git add apps/auth/src/app/api/admin/users/invite/ && git commit -m "feat(auth): POST /api/admin/users/invite endpoint (org-admins slice 1)"`.

---

## Task 4 — Platform org-admins data-access lib (`requireOrgAccess`-gated reads + mutations)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/admins/data.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/admins/data.test.ts`

`data.ts` holds the platform-side reads/mutations the page wires into the UI. All mutations take the route `orgId` + the caller's Supabase user id, authorize via **`requireOrgAccess(orgId, callerUserId)`** (reuse the helper from `@/lib/platform-auth` defined in Task 1 — owner OR super_admin profile), and query `db` from `@playa-os/db` directly. A `null` from `requireOrgAccess` is a `NotAuthorizedError` so the action layer can map it to `{ success: false, error: "not_authorized" }`. This mirrors the canonical `integrations/actions.ts` precedent.

Functions:
- `listOrgAdmins(orgId)` → admins (role ∈ {admin, super_admin}) ordered by createdAt desc.
- `listPendingInvites(orgId)` → profiles with `status="invite_sent"`.
- `changeAdminRole(orgId, callerUserId, profileId, role)` → `requireOrgAccess` then last-super_admin count check then update.
- `removeAdmin(orgId, callerUserId, profileId)` → `requireOrgAccess` then last-super_admin count check then delete.

Steps:

- [ ] Write the failing test `apps/platform/src/app/orgs/[orgId]/admins/data.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

const requireOrgAccess = vi.fn();
const adminsRows = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requireOrgAccess }));

vi.mock("@playa-os/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn(() => ({ orderBy: vi.fn(() => adminsRows()) })) })),
    })),
  },
  profiles: {},
}));

vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  eq: vi.fn(),
  ne: vi.fn(),
  inArray: vi.fn(),
  desc: vi.fn(),
}));

import { NotAuthorizedError, changeAdminRole, listOrgAdmins } from "./data";

const ORG = "00000000-0000-4000-8000-000000000001";
const CALLER = "11111111-1111-4111-8111-111111111111";

describe("listOrgAdmins", () => {
  it("returns admin + super_admin rows", async () => {
    adminsRows.mockResolvedValue([{ id: "p1", role: "super_admin" }]);
    const rows = await listOrgAdmins(ORG);
    expect(rows).toEqual([{ id: "p1", role: "super_admin" }]);
  });
});

describe("changeAdminRole authz", () => {
  it("throws NotAuthorizedError when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    await expect(changeAdminRole(ORG, CALLER, "p2", "admin")).rejects.toBeInstanceOf(NotAuthorizedError);
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/data.test.ts` — expected: `Cannot find module './data'`.

- [ ] Implement `apps/platform/src/app/orgs/[orgId]/admins/data.ts`. Mutations reuse `requireOrgAccess` from `@/lib/platform-auth` (Task 1) and query `db` directly — no tRPC, no `dbAdmin`, no inline authz copy:

```ts
import "server-only";

import { db, profiles } from "@playa-os/db";
import { and, desc, eq, inArray, ne } from "drizzle-orm";

import { requireOrgAccess } from "@/lib/platform-auth";

export interface OrgAdminRow {
  id: string;
  name: string | null;
  email: string;
  role: string | null;
  status: string | null;
}

const ACTIVE_ADMIN_STATUSES = ["active", "approved", "invite_sent"];

/** Caller is not owner/super_admin of the target org. Action layer maps to { error: "not_authorized" }. */
export class NotAuthorizedError extends Error {
  readonly code = "not_authorized" as const;
  constructor() {
    super("not_authorized");
    this.name = "NotAuthorizedError";
  }
}

/** Business-rule violation (e.g. last super admin). */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export async function listOrgAdmins(orgId: string): Promise<OrgAdminRow[]> {
  return db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), inArray(profiles.role, ["admin", "super_admin"])))
    .orderBy(desc(profiles.createdAt));
}

export async function listPendingInvites(orgId: string): Promise<OrgAdminRow[]> {
  return db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
    })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "invite_sent")))
    .orderBy(desc(profiles.createdAt));
}

async function assertNotLastSuperAdmin(orgId: string, targetProfileId: string): Promise<void> {
  const others = await db
    .select({ status: profiles.status })
    .from(profiles)
    .where(and(eq(profiles.orgId, orgId), eq(profiles.role, "super_admin"), ne(profiles.id, targetProfileId)));
  const remaining = others.filter((row) => ACTIVE_ADMIN_STATUSES.includes(row.status ?? "")).length;
  if (remaining === 0) {
    throw new ValidationError("Cannot remove or demote the last super admin of this organization");
  }
}

export async function changeAdminRole(
  orgId: string,
  callerUserId: string,
  profileId: string,
  role: "admin" | "super_admin" | "member",
): Promise<void> {
  const org = await requireOrgAccess(orgId, callerUserId);
  if (!org) throw new NotAuthorizedError();
  const [current] = await db
    .select({ role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  if (!current) throw new ValidationError("Profile not found in this organization");
  if (current.role === "super_admin" && role !== "super_admin") {
    await assertNotLastSuperAdmin(orgId, profileId);
  }
  await db
    .update(profiles)
    .set({ role })
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}

export async function removeAdmin(orgId: string, callerUserId: string, profileId: string): Promise<void> {
  const org = await requireOrgAccess(orgId, callerUserId);
  if (!org) throw new NotAuthorizedError();
  const [current] = await db
    .select({ role: profiles.role })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
    .limit(1);
  if (!current) throw new ValidationError("Profile not found in this organization");
  if (current.role === "super_admin") {
    await assertNotLastSuperAdmin(orgId, profileId);
  }
  await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
}
```

- [ ] Run it, expect pass: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/data.test.ts` — expected: 2 passing. (`changeAdminRole`'s post-authz select chain is not exercised in the not_authorized test because `requireOrgAccess` returns null first.)
- [ ] Lint: `npx biome check apps/platform/src/app/orgs/`.
- [ ] Commit: `git add apps/platform/src/app/orgs/\[orgId\]/admins/data.ts apps/platform/src/app/orgs/\[orgId\]/admins/data.test.ts && git commit -m "feat(platform): org-admins data lib gated by requireOrgAccess (org-admins slice 1)"`.

---

## Task 5 — Platform org-admins server actions (invite + role + remove)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/admins/actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/admins/actions.test.ts`

`"use server"` actions wiring `requirePlatformUser()` (caller Supabase id) + route `orgId` into the data lib + the invite flow. Authorize every action via `requireOrgAccess(orgId, user.id)` (Task 1) and return `{ success: false, error: "not_authorized" }` on `null`. The invite action inserts the `invite_sent` profile under the cap gate (querying `db` from `@playa-os/db` directly), then calls the platform auth-app client (`@/lib/auth-app-client`, mirrors the existing `auth-admin-client.ts`) to POST the Supabase invite over HTTP to the apps/auth endpoint (Task 3), rolling back the just-created profile on failure. Each action returns a `Result`-shaped object `{ success: true } | { success: false; error: string }` so the client component can show inline errors.

Actions:
- `inviteAdminAction(orgId, input)` — input `{ email, firstName, lastName, role }`.
- `changeAdminRoleAction(orgId, profileId, role)`.
- `removeAdminAction(orgId, profileId)`.

Steps:

- [ ] Write the failing test `apps/platform/src/app/orgs/[orgId]/admins/actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
const changeAdminRole = vi.fn();
const removeAdmin = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("@/lib/auth-app-client", () => ({ inviteAuthAppUser: vi.fn() }));
vi.mock("./data", () => ({ changeAdminRole, removeAdmin }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { changeAdminRoleAction, removeAdminAction } from "./actions";

const ORG = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
});

describe("changeAdminRoleAction", () => {
  it("passes orgId + caller id to the data lib and returns success", async () => {
    changeAdminRole.mockResolvedValue(undefined);
    const result = await changeAdminRoleAction(ORG, "p2", "admin");
    expect(changeAdminRole).toHaveBeenCalledWith(ORG, "caller-supa", "p2", "admin");
    expect(result).toEqual({ success: true });
  });

  it("returns the error message when the data lib throws (e.g. last super admin)", async () => {
    changeAdminRole.mockRejectedValue(new Error("Cannot remove or demote the last super admin of this organization"));
    const result = await changeAdminRoleAction(ORG, "p2", "member");
    expect(result).toEqual({
      success: false,
      error: "Cannot remove or demote the last super admin of this organization",
    });
  });
});

describe("removeAdminAction", () => {
  it("delegates to removeAdmin with orgId + caller id", async () => {
    removeAdmin.mockResolvedValue(undefined);
    const result = await removeAdminAction(ORG, "p3");
    expect(removeAdmin).toHaveBeenCalledWith(ORG, "caller-supa", "p3");
    expect(result).toEqual({ success: true });
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/actions.test.ts` — expected: `Cannot find module './actions'`.

- [ ] Implement `apps/platform/src/app/orgs/[orgId]/admins/actions.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";

import { db, profiles, runWithCapGate, statusCountsAgainstAdminCap, statusCountsAgainstMemberCap } from "@playa-os/db";
import type { LimitName } from "@playa-os/db";
import { and, eq } from "drizzle-orm";

import { inviteAuthAppUser } from "@/lib/auth-app-client";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { changeAdminRole, removeAdmin } from "./data";

export type ActionResult = { success: true } | { success: false; error: string };

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

interface InviteAdminInput {
  email: string;
  firstName: string;
  lastName: string;
  role: "admin" | "super_admin";
}

function toError(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

export async function inviteAdminAction(orgId: string, input: InviteAdminInput): Promise<ActionResult> {
  try {
    const user = await requirePlatformUser();
    const org = await requireOrgAccess(orgId, user.id);
    if (!org) return { success: false, error: "not_authorized" };

    // invite_sent profiles do NOT consume the member/admin cap by design:
    // MEMBER_CAP_STATUSES / ADMIN_CAP_STATUSES are ["approved","active"] only, so a
    // pending invite holds no slot until activation. Both predicates are therefore
    // false for "invite_sent" and limitNames is empty; runWithCapGate is still used
    // for its per-org lock (serialises the email dup-check below). The admin cap is
    // enforced when the invite is ACTIVATED (invite_sent → active/approved) — see the
    // activation guard requirement below. The predicate calls are kept verbatim so the
    // accounting stays in lockstep with @playa-os/db if a counted status is ever used.
    const limitNames: LimitName[] = [];
    if (statusCountsAgainstMemberCap("invite_sent")) limitNames.push("members");
    if (statusCountsAgainstAdminCap("invite_sent")) limitNames.push("admins");

    const profileId = crypto.randomUUID();
    await runWithCapGate(orgId, limitNames, async (tx) => {
      const [existing] = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.email, input.email), eq(profiles.orgId, orgId)))
        .limit(1);
      if (existing) throw new Error("A user with this email already exists in this organization");
      await tx
        .insert(profiles)
        .values({
          id: profileId,
          email: input.email,
          firstName: input.firstName,
          lastName: input.lastName,
          role: input.role,
          status: "invite_sent",
          orgId,
          referralCode: crypto.randomUUID().slice(0, 8),
        })
        .onConflictDoNothing();
    });

    // Provision the Supabase account via the apps/auth invite endpoint (HTTP).
    // On failure, roll back the just-created profile (the profiles_status_check
    // constraint forbids an "invite_failed" status, so deletion is the recovery).
    try {
      const invited = await inviteAuthAppUser({ email: input.email, redirectTo: `https://${BASE_DOMAIN}` });
      if (invited.userId) {
        await db
          .update(profiles)
          .set({ supabaseUserId: invited.userId })
          .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      }
    } catch (err) {
      await db.delete(profiles).where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)));
      throw err;
    }

    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    return { success: false, error: toError(err) };
  }
}

// ---------------------------------------------------------------------------
// ⚠️ REQUIRED: activation cap guard
// Because invite_sent does not consume the admin cap (above), the ACTIVATION
// path — invite_sent → active/approved, which fires on the invitee's first
// sign-in via the existing portal/login flow — MUST enforce the admin cap
// before activating an admin-role profile. Otherwise inviting many pending
// admins and letting them activate bypasses the plan's admin limit (the PR #158
// member-cap-bypass class). When implementing this slice: locate the
// status-transition/activation code that flips a profile to active/approved and
// wrap the admin/super_admin case in the existing assertPlanLimit("admins") /
// runWithCapGate(orgId, ["admins"], …) guard — block + surface a clear error if
// it would exceed. Regression test: on a plan whose admin cap is N, invite N+1
// admins, activate them, and assert the (N+1)th activation is rejected.
// ---------------------------------------------------------------------------

export async function changeAdminRoleAction(
  orgId: string,
  profileId: string,
  role: "admin" | "super_admin" | "member",
): Promise<ActionResult> {
  try {
    const user = await requirePlatformUser();
    await changeAdminRole(orgId, user.id, profileId, role);
    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    return { success: false, error: toError(err) };
  }
}

export async function removeAdminAction(orgId: string, profileId: string): Promise<ActionResult> {
  try {
    const user = await requirePlatformUser();
    await removeAdmin(orgId, user.id, profileId);
    revalidatePath(`/orgs/${orgId}/admins`);
    return { success: true };
  } catch (err) {
    return { success: false, error: toError(err) };
  }
}
```

  Also create the platform-side auth-app invite client `apps/platform/src/lib/auth-app-client.ts` (mirrors `auth-admin-client.ts`):

```ts
import { AUTH_APP_URL } from "./auth-app-url";

export interface InviteAuthAppUserInput {
  email: string;
  redirectTo?: string;
}

export async function inviteAuthAppUser(input: InviteAuthAppUserInput): Promise<{ userId: string }> {
  const token = process.env.AUTH_ADMIN_API_TOKEN;
  if (!token) {
    throw new Error("AUTH_ADMIN_API_TOKEN is required to invite users");
  }
  const baseUrl = (process.env.AUTH_APP_INTERNAL_URL || AUTH_APP_URL).replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/api/admin/users/invite`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Auth app user invite failed (${response.status}): ${detail}`);
  }
  return (await response.json()) as { userId: string };
}
```

- [ ] Run it, expect pass: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/actions.test.ts` — expected: 3 passing.
- [ ] Lint: `npx biome check apps/platform/src/app/orgs/ apps/platform/src/lib/auth-app-client.ts`.
- [ ] Commit: `git add apps/platform/src/app/orgs/\[orgId\]/admins/actions.ts apps/platform/src/app/orgs/\[orgId\]/admins/actions.test.ts apps/platform/src/lib/auth-app-client.ts && git commit -m "feat(platform): org-admins server actions (org-admins slice 1)"`.

---

## Task 6 — Platform `<OrgAdminsManager>` client component (actions-as-props)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/admins/org-admins-manager.tsx`
- Test: `apps/platform/src/app/orgs/[orgId]/admins/org-admins-manager.test.tsx`

`"use client"` component receiving `admins`, `pendingInvites`, and an `actions` prop (`OrgAdminsActions` interface: `invite`, `changeRole`, `remove` — each `(...) => Promise<ActionResult>`). Renders the Admins table (name, email, role select, status badge, Demote, Remove), Pending invites list, and the Invite form. The sole super_admin row's Demote/Remove are **disabled** (computed: exactly one admin with `role === "super_admin"` ⇒ that row is the last super_admin). Uses `@playaos/ui-kit` (`Button`, `Card`, `Field`, `Input`, `Select`, `Badge`, `PageHeader`).

Steps:

- [ ] Write the failing test `apps/platform/src/app/orgs/[orgId]/admins/org-admins-manager.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { OrgAdminsManager } from "./org-admins-manager";

const ORG = "org-1";

function setup(overrides?: { admins?: Array<Record<string, unknown>> }) {
  const actions = {
    invite: vi.fn().mockResolvedValue({ success: true }),
    changeRole: vi.fn().mockResolvedValue({ success: true }),
    remove: vi.fn().mockResolvedValue({ success: true }),
  };
  const admins = overrides?.admins ?? [
    { id: "sa", name: "Sole Super", email: "sa@test.com", role: "super_admin", status: "active" },
    { id: "a1", name: "Reg Admin", email: "a1@test.com", role: "admin", status: "active" },
  ];
  render(
    <OrgAdminsManager
      orgId={ORG}
      admins={admins as never}
      pendingInvites={[]}
      actions={actions}
    />,
  );
  return { actions };
}

describe("OrgAdminsManager", () => {
  it("disables Demote and Remove on the sole super_admin row", () => {
    setup({
      admins: [{ id: "sa", name: "Sole Super", email: "sa@test.com", role: "super_admin", status: "active" }],
    });
    const demote = screen.getByRole("button", { name: /demote/i });
    const remove = screen.getByRole("button", { name: /remove/i });
    expect(demote).toBeDisabled();
    expect(remove).toBeDisabled();
  });

  it("enables Remove on a regular admin row and calls the remove action", async () => {
    const { actions } = setup();
    const removeButtons = screen.getAllByRole("button", { name: /remove/i });
    // second admin row (a1) is the regular admin; its Remove is enabled
    const enabled = removeButtons.find((b) => !(b as HTMLButtonElement).disabled);
    expect(enabled).toBeDefined();
    fireEvent.click(enabled as HTMLElement);
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith(ORG, "a1"));
  });

  it("submits the invite form with email/first/last/role", async () => {
    const { actions } = setup();
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "new@test.com" } });
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "New" } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "Admin" } });
    fireEvent.click(screen.getByRole("button", { name: /send invite/i }));
    await waitFor(() =>
      expect(actions.invite).toHaveBeenCalledWith(ORG, {
        email: "new@test.com",
        firstName: "New",
        lastName: "Admin",
        role: "admin",
      }),
    );
  });

  it("shows an inline error when an action returns success:false", async () => {
    const actions = {
      invite: vi.fn().mockResolvedValue({ success: false, error: "A user with this email already exists in this organization" }),
      changeRole: vi.fn(),
      remove: vi.fn(),
    };
    render(<OrgAdminsManager orgId={ORG} admins={[]} pendingInvites={[]} actions={actions} />);
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: "dup@test.com" } });
    fireEvent.change(screen.getByLabelText(/first name/i), { target: { value: "Dup" } });
    fireEvent.change(screen.getByLabelText(/last name/i), { target: { value: "User" } });
    fireEvent.click(screen.getByRole("button", { name: /send invite/i }));
    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
  });
});
```

- [ ] Run it, expect failure: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/org-admins-manager.test.tsx` — expected: `Cannot find module './org-admins-manager'`.

- [ ] Implement `apps/platform/src/app/orgs/[orgId]/admins/org-admins-manager.tsx`:

```tsx
"use client";

import { useState } from "react";

import { Badge, Button, Card, Field, Input, PageHeader, Select } from "@playaos/ui-kit";

import type { ActionResult } from "./actions";
import type { OrgAdminRow } from "./data";

export interface OrgAdminsActions {
  invite: (
    orgId: string,
    input: { email: string; firstName: string; lastName: string; role: "admin" | "super_admin" },
  ) => Promise<ActionResult>;
  changeRole: (orgId: string, profileId: string, role: "admin" | "super_admin" | "member") => Promise<ActionResult>;
  remove: (orgId: string, profileId: string) => Promise<ActionResult>;
}

interface OrgAdminsManagerProps {
  orgId: string;
  admins: OrgAdminRow[];
  pendingInvites: OrgAdminRow[];
  actions: OrgAdminsActions;
}

export function OrgAdminsManager({ orgId, admins, pendingInvites, actions }: OrgAdminsManagerProps) {
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [role, setRole] = useState<"admin" | "super_admin">("admin");
  const [busy, setBusy] = useState(false);

  // The org's sole active super_admin cannot be demoted or removed.
  const activeSuperAdmins = admins.filter((a) => a.role === "super_admin");
  const isLastSuperAdmin = (a: OrgAdminRow) => a.role === "super_admin" && activeSuperAdmins.length <= 1;

  async function run(fn: () => Promise<ActionResult>) {
    setError(null);
    setBusy(true);
    const result = await fn();
    setBusy(false);
    if (!result.success) setError(result.error);
    return result;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Admins" subtitle="Manage who can administer this organization." className="mb-2" />

      {error ? (
        <div className="alert alert-error text-sm" role="alert">
          {error}
        </div>
      ) : null}

      <Card title="Admins" className="shadow-sm">
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {admins.map((admin) => (
                <tr key={admin.id}>
                  <td>{admin.name ?? "—"}</td>
                  <td className="font-mono text-xs">{admin.email}</td>
                  <td>
                    <Select
                      aria-label={`Role for ${admin.email}`}
                      value={admin.role ?? "admin"}
                      disabled={busy}
                      onChange={(e) =>
                        run(() => actions.changeRole(orgId, admin.id, e.target.value as "admin" | "super_admin"))
                      }
                    >
                      <option value="admin">Admin</option>
                      <option value="super_admin">Super admin</option>
                    </Select>
                  </td>
                  <td>
                    <Badge tone={admin.status === "active" ? "success" : "ghost"} size="sm">
                      {admin.status ?? "—"}
                    </Badge>
                  </td>
                  <td className="flex gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || isLastSuperAdmin(admin)}
                      onClick={() => run(() => actions.changeRole(orgId, admin.id, "member"))}
                    >
                      Demote
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy || isLastSuperAdmin(admin)}
                      onClick={() => run(() => actions.remove(orgId, admin.id))}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {pendingInvites.length > 0 ? (
        <Card title="Pending invites" className="shadow-sm">
          <ul className="space-y-1 text-sm">
            {pendingInvites.map((invite) => (
              <li key={invite.id} className="font-mono text-xs">
                {invite.email}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title="Invite admin" className="shadow-sm">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const result = await run(() => actions.invite(orgId, { email, firstName, lastName, role }));
            if (result.success) {
              setEmail("");
              setFirstName("");
              setLastName("");
              setRole("admin");
            }
          }}
        >
          <Field htmlFor="invite-email" label="Email">
            <Input
              id="invite-email"
              type="email"
              value={email}
              required
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field htmlFor="invite-first" label="First name">
            <Input id="invite-first" value={firstName} required onChange={(e) => setFirstName(e.target.value)} />
          </Field>
          <Field htmlFor="invite-last" label="Last name">
            <Input id="invite-last" value={lastName} required onChange={(e) => setLastName(e.target.value)} />
          </Field>
          <Field htmlFor="invite-role" label="Role">
            <Select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as "admin" | "super_admin")}
            >
              <option value="admin">Admin</option>
              <option value="super_admin">Super admin</option>
            </Select>
          </Field>
          <Button type="submit" size="sm" disabled={busy}>
            Send invite
          </Button>
        </form>
      </Card>
    </div>
  );
}
```

- [ ] Run it, expect pass: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/org-admins-manager.test.tsx` — expected: 4 passing. If `Field`'s label is rendered via a different prop/structure causing `getByLabelText` to miss, confirm the `@playaos/ui-kit` `Field`/`Input` contract (`htmlFor` required, label associated) and align the `id`/`htmlFor`/`label` wiring; do not change the test's intent.
- [ ] Lint: `npx biome check apps/platform/src/app/orgs/`.
- [ ] Commit: `git add apps/platform/src/app/orgs/\[orgId\]/admins/org-admins-manager.tsx apps/platform/src/app/orgs/\[orgId\]/admins/org-admins-manager.test.tsx && git commit -m "feat(platform): OrgAdminsManager client component (org-admins slice 1)"`.

---

## Task 7 — Platform `/orgs/[orgId]/admins` page + Admins link on the org detail page

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/admins/page.tsx`
- Modify: `apps/platform/src/app/orgs/[orgId]/page.tsx`

The page is a server component: `requirePlatformUser()`, verify the caller owns/super_admins the org (load org by `(id, ownerSupabaseUserId)` for the not-found guard, consistent with `integrations/page.tsx`), load `listOrgAdmins` + `listPendingInvites`, and render `<OrgAdminsManager>` wiring the server actions as the `actions` prop. Add an "Admins" link to the org detail `PageHeader` actions.

Steps:

- [ ] Implement `apps/platform/src/app/orgs/[orgId]/admins/page.tsx`:

```tsx
import { PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { changeAdminRoleAction, inviteAdminAction, removeAdminAction } from "./actions";
import { listOrgAdmins, listPendingInvites } from "./data";
import { OrgAdminsManager } from "./org-admins-manager";

export const dynamic = "force-dynamic";

interface OrgAdminsPageProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgAdminsPage({ params }: OrgAdminsPageProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);

  if (!org) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Admins" className="mb-4" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const [admins, pendingInvites] = await Promise.all([listOrgAdmins(orgId), listPendingInvites(orgId)]);

  return (
    <OrgAdminsManager
      orgId={orgId}
      admins={admins}
      pendingInvites={pendingInvites}
      actions={{
        invite: inviteAdminAction,
        changeRole: changeAdminRoleAction,
        remove: removeAdminAction,
      }}
    />
  );
}
```

- [ ] Add the Admins link to the org detail page. In `apps/platform/src/app/orgs/[orgId]/page.tsx`, inside the `PageHeader` `actions` fragment, add before the Settings link:

```tsx
            <Button asChild variant="ghost" size="sm">
              <Link href={`/orgs/${orgId}/admins`}>Admins</Link>
            </Button>
```

- [ ] Verify the build (catches RSC boundary issues, server-action-as-prop wiring): `pnpm --filter @playa-os/platform run build` — expected: build succeeds.
- [ ] Re-run the platform tests: `vitest run apps/platform/src/app/orgs/\[orgId\]/admins/` — expected: all passing.
- [ ] Lint: `npx biome check apps/platform/src/app/orgs/`.
- [ ] Commit: `git add apps/platform/src/app/orgs/\[orgId\]/admins/page.tsx apps/platform/src/app/orgs/\[orgId\]/page.tsx && git commit -m "feat(platform): /orgs/[orgId]/admins page + detail-page Admins link (org-admins slice 1)"`.

---

## Final verification (run from repo root)

- [ ] `npx biome check` — 0 errors.
- [ ] `vitest run apps/platform/src/lib/platform-auth.test.ts apps/auth/src/lib/supabase/user-admin.test.ts apps/auth/src/app/api/admin/users/invite/route.test.ts apps/platform/src/app/orgs/` — all passing.
- [ ] `pnpm --filter @playa-os/platform run build` — succeeds.
