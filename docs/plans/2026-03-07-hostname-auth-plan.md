# Hostname-Based Portal Auth — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Decouple portal authentication from Clerk org membership so camp members consume the 10,000 MAU pool instead of the 5-slot org limit.

**Architecture:** Replace `requireOrgContext()` internals to resolve org from hostname (via `x-org-host` header) instead of Clerk `orgId` session claim. Profile lookup changes from `clerkOrgId → org → profile` to `hostname → org + clerkUserId → profile`. All 295 call sites keep working because the return shape is unchanged.

**Tech Stack:** Next.js App Router, Clerk, Drizzle ORM, Neon Postgres, CASL

**Design doc:** `docs/plans/2026-03-07-hostname-auth-design.md`

---

## Context for Implementer

### Key Files
- `proxy.ts` — Clerk middleware. Sets `x-org-host` header for portal subdomains. Uses `auth.protect()` for non-public routes.
- `src/lib/auth/clerk.ts` — `requireClerkAuth()` (gets Clerk IDs), `requireOrgContext()` (maps to DB org+profile+ability)
- `src/lib/org-context.server.ts` — `getRequestOrg()` / `requireRequestOrg()` — resolves org from `x-org-host` header (already exists)
- `src/lib/org-context.ts` — `extractSubdomain()`, `resolveOrgFromHost()` (already exists)
- `src/app/(portal)/layout.tsx` — Portal layout, currently calls BOTH `requireRequestOrg()` and `requireOrgContext()` in parallel
- `src/app/(portal)/admin/layout.tsx` — Admin layout, uses `requireClerkAuth()` → `clerkOrgId` → org lookup

### Current Auth Flow (Portal)
1. `proxy.ts` sets `x-org-host` header and calls `auth.protect()`
2. `requireClerkAuth()` calls Clerk `auth()` → requires both `userId` AND `orgId`
3. `requireOrgContext()` maps `clerkOrgId` → `organizations` table → profile → ability

### New Auth Flow (Portal)
1. `proxy.ts` unchanged — still sets `x-org-host`, still calls `auth.protect()`
2. `requireClerkAuth()` only requires `userId` (no `orgId` needed)
3. `requireOrgContext()` resolves org from `x-org-host` header, finds profile by `clerkUserId + orgId`
4. Email matching fallback for invite path (profile has email but null `clerkUserId`)

### What Does NOT Change
- `proxy.ts` — no changes needed
- Schema — no new columns needed (`profiles.clerkUserId` is already nullable, `profiles.email` exists)
- CASL abilities — same shape, same queries
- All 295 call sites of `requireOrgContext()` — return shape is identical
- `requireConsoleAuth()` in `src/lib/auth/console.ts` — platform auth unchanged
- `resolveOrgFromHost()` — already exists and works

### Return Shape (unchanged)
```ts
{
  orgId: string;        // org.id from DB
  profileId: string;    // profile.id
  userId: string;       // same as profileId
  clerkUserId: string;  // Clerk user ID
  clerkOrgId: string;   // Clerk org ID (will become optional/empty)
  role: string | null;  // profile.role
  email: string;        // profile.email
  ability: AppAbility;  // CASL ability
}
```

---

## Task 1: Create `requirePortalAuth()`

**Files:**
- Create: `src/lib/auth/portal.ts`
- Create: `src/lib/auth/portal.test.ts`

### Step 1: Write the failing test

```ts
// src/lib/auth/portal.test.ts
import { describe, expect, it, vi } from "vitest";

// Mock dependencies
const mockAuth = vi.fn();
const mockHeaders = vi.fn();
const mockResolveOrgFromHost = vi.fn();
const mockDbQuery = {
  profiles: { findFirst: vi.fn() },
  orgAbilities: { findMany: vi.fn() },
};
const mockBuildOrgAbility = vi.fn();

vi.mock("@clerk/nextjs/server", () => ({ auth: () => mockAuth() }));
vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));
vi.mock("@/lib/org-context", () => ({ resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args) }));
vi.mock("@/lib/drizzle", () => ({ db: { query: mockDbQuery } }));
vi.mock("@/lib/casl/build-ability", () => ({ buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args) }));

import { requirePortalAuth } from "./portal";

describe("requirePortalAuth", () => {
  const fakeAbility = { rules: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    mockBuildOrgAbility.mockReturnValue(fakeAbility);
  });

  it("resolves org from hostname and finds profile by clerkUserId", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    mockDbQuery.profiles.findFirst.mockResolvedValue({
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      clerkUserId: "clerk-user-1",
    });
    mockDbQuery.orgAbilities.findMany.mockResolvedValue([]);

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.clerkUserId).toBe("clerk-user-1");
    expect(result.role).toBe("member");
  });

  it("throws AuthError when no userId from Clerk", async () => {
    mockAuth.mockResolvedValue({ userId: null });
    await expect(requirePortalAuth()).rejects.toThrow("Unauthorized");
  });

  it("throws AuthError when no x-org-host header", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toThrow();
  });

  it("throws AuthError when org not found for hostname", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toThrow();
  });

  it("matches profile by email when clerkUserId not found (invite path)", async () => {
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "waffles.playaos.app" }));
    mockResolveOrgFromHost.mockResolvedValue({ id: "org-1", slug: "waffles", name: "Waffles" });
    // First call: no profile by clerkUserId
    // Second call (by email): found
    mockDbQuery.profiles.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "profile-2",
        email: "invited@example.com",
        role: "member",
        clerkUserId: null,
      });
    mockDbQuery.orgAbilities.findMany.mockResolvedValue([]);

    // Mock Clerk user email lookup — we'll use a simpler approach
    // The function should get the user's email from Clerk session
    mockAuth.mockResolvedValue({ userId: "clerk-user-1" });

    const result = await requirePortalAuth();
    expect(result.profileId).toBe("profile-2");
  });
});
```

### Step 2: Run test to verify it fails

Run: `pnpm test -- src/lib/auth/portal.test.ts`
Expected: FAIL — module `./portal` not found

### Step 3: Write the implementation

```ts
// src/lib/auth/portal.ts
import { auth, currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";

import { buildOrgAbility } from "@/lib/casl/build-ability";
import { db } from "@/lib/drizzle";
import { orgAbilities, profiles } from "@/lib/drizzle/schema/schema";
import { AuthError } from "@/lib/errors/errors";
import { resolveOrgFromHost } from "@/lib/org-context";

/**
 * Portal auth: resolves org from hostname, finds profile by clerkUserId + orgId.
 * Does NOT require Clerk org membership — only requires a Clerk user session.
 * Falls back to email matching for the invite path (profile with null clerkUserId).
 */
export async function requirePortalAuth() {
  const { userId } = await auth();
  if (!userId) throw new AuthError();

  // Resolve org from hostname
  const headersList = await headers();
  const host = headersList.get("x-org-host");
  if (!host) throw new AuthError("No organization context");

  const org = await resolveOrgFromHost(host);
  if (!org) throw new AuthError("Organization not found");

  // Try to find profile by clerkUserId + orgId
  let profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.clerkUserId, userId), eq(profiles.orgId, org.id)),
  });

  // Invite path: no profile by clerkUserId, try email match
  if (!profile) {
    const clerkUser = await currentUser();
    const email = clerkUser?.emailAddresses?.[0]?.emailAddress;

    if (email) {
      profile = await db.query.profiles.findFirst({
        where: and(eq(profiles.email, email), eq(profiles.orgId, org.id)),
      });

      // Backfill clerkUserId on the matched profile
      if (profile && !profile.clerkUserId) {
        await db
          .update(profiles)
          .set({ clerkUserId: userId })
          .where(eq(profiles.id, profile.id));
        profile = { ...profile, clerkUserId: userId };
      }
    }
  }

  if (!profile) throw new AuthError("Profile not found");

  // Load CASL abilities
  const rules = await db.query.orgAbilities.findMany({
    where: and(eq(orgAbilities.orgId, org.id), eq(orgAbilities.role, profile.role ?? "member")),
  });

  const ability = buildOrgAbility(
    profile.role ?? "member",
    rules.map((r) => ({
      action: r.action,
      subject: r.subject,
      conditions: r.conditions as Record<string, unknown> | null | undefined,
      inverted: r.inverted ?? undefined,
    })),
  );

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id,
    clerkUserId: userId,
    clerkOrgId: "", // No longer needed for portal auth
    role: profile.role,
    email: profile.email,
    ability,
  };
}
```

### Step 4: Run test to verify it passes

Run: `pnpm test -- src/lib/auth/portal.test.ts`
Expected: All tests PASS

### Step 5: Commit

```bash
git add src/lib/auth/portal.ts src/lib/auth/portal.test.ts
git commit -m "feat(auth): add requirePortalAuth() — hostname-based portal auth"
```

---

## Task 2: Rewire `requireOrgContext()` to Use `requirePortalAuth()`

**Files:**
- Modify: `src/lib/auth/clerk.ts`

### Step 1: Modify `requireClerkAuth()` to not require orgId

Change `requireClerkAuth()` to only require `userId`. The `orgId` from Clerk is still read but becomes optional.

```ts
// In src/lib/auth/clerk.ts

export async function requireClerkAuth() {
  const { userId, orgId } = await auth();
  if (!userId) throw new AuthError();
  // orgId is no longer required — portal uses hostname resolution
  return { clerkUserId: userId, clerkOrgId: orgId ?? "" };
}
```

### Step 2: Delegate `requireOrgContext()` to `requirePortalAuth()`

Replace the body of `requireOrgContext()` to delegate to `requirePortalAuth()`:

```ts
import { requirePortalAuth } from "./portal";

export async function requireOrgContext() {
  return requirePortalAuth();
}
```

### Step 3: Run existing tests

Run: `pnpm test`
Expected: All existing tests should still pass (return shape is identical)

### Step 4: Run build

Run: `pnpm run build`
Expected: Build succeeds

### Step 5: Commit

```bash
git add src/lib/auth/clerk.ts
git commit -m "feat(auth): rewire requireOrgContext() to use hostname-based auth"
```

---

## Task 3: Update Admin Layout to Use Hostname Auth

**Files:**
- Modify: `src/app/(portal)/admin/layout.tsx`

### Step 1: Replace `clerkOrgId` lookup with hostname resolution

The admin layout currently:
1. Calls `requireClerkAuth()` → gets `clerkOrgId`
2. Looks up org by `clerkOrgId`
3. Looks up profile by `clerkUserId + orgId`

Change to:
1. Call `requirePortalAuth()` → gets `orgId`, `profileId`, `clerkUserId`
2. Look up profile by `profileId + orgId` (for admin-specific fields)

```ts
// Replace the auth block (lines 27-53) with:
import { requirePortalAuth } from "@/lib/auth/portal";

// In the function body:
let authContext;
try {
  authContext = await requirePortalAuth();
} catch {
  redirect("/login");
}

const { orgId, profileId, clerkUserId } = authContext;

const profileData = await db.query.profiles.findFirst({
  where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
  columns: {
    name: true,
    email: true,
    role: true,
    adminRoles: true,
    isDeveloper: true,
  },
});
```

### Step 2: Remove `clerkOrgId` usage

Remove the `organizations` import and the `clerkOrgId`-based org lookup (lines 37-43).

### Step 3: Run build

Run: `pnpm run build`
Expected: Build succeeds

### Step 4: Commit

```bash
git add src/app/(portal)/admin/layout.tsx
git commit -m "feat(auth): update admin layout to use hostname-based auth"
```

---

## Task 4: Update Portal Layout

**Files:**
- Modify: `src/app/(portal)/layout.tsx`

### Step 1: Simplify portal layout auth

Currently calls both `requireRequestOrg()` and `requireOrgContext()` in parallel. Since `requireOrgContext()` now internally resolves from hostname, we only need one call:

```ts
import { requireOrgContext } from "@/lib/auth/clerk";

// Replace:
// const [_org, { profileId, orgId, ability }] = await Promise.all([requireRequestOrg(), requireOrgContext()]);
// With:
const { profileId, orgId, ability } = await requireOrgContext();
```

Remove the `requireRequestOrg` import since it's no longer needed here.

### Step 2: Run build

Run: `pnpm run build`
Expected: Build succeeds

### Step 3: Commit

```bash
git add src/app/(portal)/layout.tsx
git commit -m "refactor(auth): simplify portal layout to single auth call"
```

---

## Task 5: Update Test Mocks

**Files:**
- Modify: All test files that mock `requireOrgContext` (they return `clerkOrgId` in the mock)

### Step 1: Verify tests pass as-is

The test mocks already return `clerkOrgId: "clerk-org-1"`. Since `requireOrgContext()` still returns `clerkOrgId` (as empty string), the mocks should still work.

Run: `pnpm test`

If tests pass, no changes needed. The mocks override the entire function, so the internal implementation change doesn't affect them.

### Step 2: If any tests fail, update the mock pattern

If any test relies on `clerkOrgId` being truthy, update:
```ts
clerkOrgId: "clerk-org-1"  // Keep in mock for backward compat
```

This should remain as-is since server actions may reference `clerkOrgId` from the context.

### Step 3: Commit (if changes needed)

```bash
git add -A
git commit -m "test: update auth mocks for hostname-based portal auth"
```

---

## Task 6: Final Verification

### Step 1: Run full lint

Run: `npx biome check`
Expected: No errors

### Step 2: Run full test suite

Run: `pnpm test`
Expected: All tests pass

### Step 3: Run build

Run: `pnpm run build`
Expected: Build succeeds

### Step 4: Commit any fixes

```bash
git add -A
git commit -m "fix: address lint/build issues from hostname auth migration"
```

---

## Notes

### What's NOT in this plan (future work)
- **Camp switcher component** — query `profiles` for all orgs where `clerkUserId` matches, render dropdown with subdomain links. Separate feature.
- **`/apply` redirect** — when `requirePortalAuth()` finds no profile, could redirect to `/apply` instead of throwing. Requires route-level handling.
- **Removing `clerkOrgId` from return type** — would require updating 295 call sites. Not worth it now; the empty string is harmless.
- **Invite flow UI** — admin UI to invite members by email (creates profile with null `clerkUserId`). Already works conceptually via the email matching in `requirePortalAuth()`.
