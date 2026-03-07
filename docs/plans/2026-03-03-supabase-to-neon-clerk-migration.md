# Supabase → Neon + Clerk Migration Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace Supabase (DB, Auth, Realtime, Storage) with Neon (DB), Clerk (Auth), polling (Realtime), and Cloudflare R2 (Storage). Add multi-tenancy via `org_id`.

**Architecture:** Neon Postgres with Drizzle ORM (already in use) becomes the sole data layer. Clerk handles authentication with Organizations for multi-tenancy. Application-level auth checks replace RLS. Supabase Realtime → polling via React Query `refetchInterval`. Supabase Storage → R2 with presigned URLs.

**Tech Stack:** Neon, Clerk (`@clerk/nextjs`), Drizzle ORM, Cloudflare R2 (`@aws-sdk/client-s3`), React Query polling.

---

## Phase 0: Database Foundation

### Task 0.1: Update Drizzle connection for Neon

**Files:**
- Modify: `src/lib/drizzle/index.ts`
- Modify: `drizzle.config.ts`

**Step 1: Install Neon serverless driver**

Run: `pnpm add @neondatabase/serverless`
Expected: Package added to package.json

**Step 2: Update Drizzle connection**

```typescript
// src/lib/drizzle/index.ts
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";

import * as schema from "./schema/schema";

let _db: NeonHttpDatabase<typeof schema> | undefined;

function createDb(): NeonHttpDatabase<typeof schema> {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL or POSTGRES_URL must be set");
  }

  const sql = neon(connectionString);
  return drizzle(sql, { schema });
}

/** Lazy-initialized Drizzle client. Defers connection until first use so tests that mock `db` don't need DATABASE_URL. */
export const db = new Proxy({} as NeonHttpDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    if (!_db) _db = createDb();
    return Reflect.get(_db, prop, receiver);
  },
});
```

> **Note:** Neon's HTTP driver (`neon-http`) is optimal for serverless — no persistent connections, no pool needed. `prepare: false` and `max: 1` are no longer relevant.

**Step 3: Update drizzle.config.ts**

No changes needed — `drizzle-kit` reads `DATABASE_URL` and uses `dialect: "postgresql"` which works with Neon.

**Step 4: Remove postgres.js dependency**

Run: `pnpm remove postgres`
Expected: Package removed

**Step 5: Verify connection**

Run: `npx drizzle-kit studio`
Expected: Drizzle Studio opens and shows tables from Neon

**Step 6: Commit**

```bash
git add src/lib/drizzle/index.ts package.json pnpm-lock.yaml
git commit -m "chore: switch Drizzle from postgres.js to Neon HTTP driver"
```

---

### Task 0.2: Create `organizations` table and add `org_id` to all tables

**Files:**
- Create: SQL migration file (run directly against Neon, not through Supabase migrations)
- Modify: `src/lib/drizzle/schema/schema.ts` (after db:pull)
- Modify: `src/lib/drizzle/schema/relations.ts` (after db:pull)

**Step 1: Write the migration SQL**

Create `migrations/001-add-organizations-and-org-id.sql`:

```sql
-- 1. Create organizations table
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_org_id text UNIQUE NOT NULL,
  name text NOT NULL,
  slug text UNIQUE NOT NULL,
  settings jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

-- 2. Insert seed org (use the actual Clerk org ID once created)
INSERT INTO organizations (id, clerk_org_id, name, slug)
VALUES ('00000000-0000-0000-0000-000000000001', 'org_PLACEHOLDER', 'Waffles Camp', 'waffles');

-- 3. Add org_id to all tenant-scoped tables
-- Pattern: ALTER TABLE <name> ADD COLUMN org_id uuid REFERENCES organizations(id);
-- Then: UPDATE <name> SET org_id = '00000000-0000-0000-0000-000000000001';
-- Then: ALTER TABLE <name> ALTER COLUMN org_id SET NOT NULL;
-- Then: CREATE INDEX idx_<name>_org ON <name>(org_id);
```

The full list of tables needing `org_id` (105 tables minus `organizations` itself, minus lookup tables if any):

**All pgTable definitions from schema.ts that are tenant-scoped:**
pushQueue, pushLogs, pushSettings, segmentTemplates, userProfiles, campaigns, campaignEmailLogs, feeTiers, pricingWindows, discountCodes, shelterAssignments, shelters, shiftTypes, shifts, payments, documents, shiftSignups, importantDates, emailBroadcasts, documentReminders, emailLogs, campHistory, membersBackup, documentSignatures, webhookLogs, applications, discountsApplied, feeAssignments, applicationAuditLogs, applicationMessages, sapAssignments, sapAllocations, bikeTypes, bikeRentals, vendorPayments, budgetItems, vendors, inventoryTransactions, inventoryItems, tasks, taskComments, emailBroadcastRecipients, emailFilterPresets, chatGroups, phoneVerifications, chatGroupAccessLogs, rideshareOffers, rideshareRequests, caravans, caravanVehicles, ridesharePassengers, summerCampTasks, summerCampTaskSignups, summerCampEvents, summerCampRsvps, menuIngredients, kitchenDailyNotes, menuItems, campGamesTeams, campGamesTeamMembers, campGamesEvents, campGamesMedals, campGamesRoles, bikeInventory, interviewerAvailability, availabilityOverrides, bookingLinks, deviceTokens, notificationLog, interviewBookings, interviewers, duesPayments, chatGroupInvitations, scholarships, profiles, packingListCategories, packingListItems, memberPackingItems, memberCustomPackingItems, memberTags, memberTagAssignments, givebutterWidgets, listingImages, listingReplies, listingFlags, listings, campSettings, campYears, vendorQuotes, checkinLog, adminTeams, adminTeamMembers, profileEditLogs, adminGoogleTokens, meetings, meetingDateOptions, meetingRsvps, sapDayAllocations, inventoryAuditLogs, checklistCategories, checklistItems, memberChecklistProgress, memberCustomChecklistItems, playaResources, memberCampYears

**Step 2: Generate the full migration SQL**

For each table above, generate:
```sql
ALTER TABLE <table_name> ADD COLUMN org_id uuid REFERENCES organizations(id);
UPDATE <table_name> SET org_id = '00000000-0000-0000-0000-000000000001';
ALTER TABLE <table_name> ALTER COLUMN org_id SET NOT NULL;
CREATE INDEX idx_<table_name>_org ON <table_name>(org_id);
```

**Step 3: Run migration against Neon**

Run: `psql $DATABASE_URL -f migrations/001-add-organizations-and-org-id.sql`
Expected: All tables updated with org_id column

**Step 4: Add `clerk_user_id` to profiles and decouple from auth.users**

```sql
-- Add clerk_user_id column
ALTER TABLE profiles ADD COLUMN clerk_user_id text UNIQUE;

-- Drop FK from profiles.id -> auth.users.id (if it exists in Neon)
-- Note: The auth schema won't exist in Neon, so these FKs were likely
-- already dropped during pg_dump/restore. Verify and drop if present.
```

**Step 5: Drop all RLS policies and auth functions**

```sql
-- Drop all RLS policies (Neon won't have auth.uid() etc.)
-- These are already non-functional in Neon since the auth schema doesn't exist.
-- But the pgPolicy definitions need to be removed from the Drizzle schema.

-- Drop Supabase-specific functions if they were imported:
DROP FUNCTION IF EXISTS auth.uid();
DROP FUNCTION IF EXISTS auth.role();
DROP FUNCTION IF EXISTS is_admin();
DROP FUNCTION IF EXISTS get_current_member_id();
```

**Step 6: Regenerate Drizzle schema**

Run: `pnpm db:pull`
Expected: schema.ts and relations.ts regenerated

**Step 7: Apply post-pull fixes**

Follow the db-regen skill:
1. Replace `unknown("search_vector")` with `tsvector("search_vector")` (add custom type back)
2. Remove `usersInAuth` stub and `authSchema` — no longer needed
3. Fix `.default(')` → `.default('')`
4. Remove all `pgPolicy()` calls from schema (they shouldn't be there for Neon)
5. Remove all `foreignKey` references to `usersInAuth.id`
6. Add `organizations` table to relations

**Step 8: Verify schema compiles**

Run: `pnpm run build`
Expected: TypeScript compilation succeeds (will have other errors from Supabase imports, that's expected)

**Step 9: Commit**

```bash
git add migrations/ src/lib/drizzle/schema/
git commit -m "feat: add organizations table and org_id to all tenant-scoped tables"
```

---

### Task 0.3: Recreate views with `org_id`

**Files:**
- SQL migration file
- `src/lib/drizzle/schema/schema.ts` (after db:pull)

All 39 views need `org_id` added to their definitions so consumers can filter by org. The views are database-level objects, so they need to be dropped and recreated.

**Step 1: Write view recreation SQL**

For each view, the pattern is:
```sql
DROP VIEW IF EXISTS <view_name>;
CREATE VIEW <view_name> AS
  -- original query with org_id added to SELECT and any JOINs
  SELECT ..., t.org_id
  FROM <base_table> t
  ...;
```

**Views to update (39 total):**
memberCurrentYear, shiftDetails, rvAmperageTotals, shelterTypeDistribution, budgetSummary, budgetTotals, tasksByPhase, tasksByTeam, inventoryByLocation, emailBroadcastStats, containerManifest, bikeFleetAvailability, userPaymentStatus, shelterOccupancy, sapSummary, overdueTasks, interviewerWorkload, mobRequiredTasks, willCallRides, memberStoredBikes, userPaymentBreakdown, vendorPaymentSummary, memberDuesStatus, duesSummary, buildWeekTasksByDay, taskTree, inventoryShoppingList, inventoryByCategory, ticketGaps, dailyHeadcount, kitchenIngredientNeeds, buildWeekHeadcount, strikeCrewHeadcount, tshirtSizeTotals, shiftEligibilityPool, liabilityAlerts, shiftGapMembers, kitchenAllergyAlerts, userShiftEligibility

**Step 2: Run migration**

Run: `psql $DATABASE_URL -f migrations/002-recreate-views-with-org-id.sql`

**Step 3: Regenerate Drizzle schema and apply fixes**

Run: `pnpm db:pull`
Apply post-pull fixes again.

**Step 4: Verify**

Run: `pnpm run build`

**Step 5: Commit**

```bash
git add migrations/ src/lib/drizzle/schema/
git commit -m "feat: recreate all views with org_id column"
```

---

## Phase 1: Auth — Clerk Integration

### Task 1.1: Install Clerk and add ClerkProvider

**Files:**
- Modify: `src/app/layout.tsx`
- Create: `src/lib/auth/clerk.ts` (shared auth helpers)

**Step 1: Install Clerk**

Run: `pnpm add @clerk/nextjs`

**Step 2: Set environment variables**

Add to `.env.local`:
```
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/login
NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL=/member/dashboard
```

**Step 3: Wrap root layout with ClerkProvider**

```typescript
// src/app/layout.tsx — add import and wrapper
import { ClerkProvider } from "@clerk/nextjs";

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // ... existing code ...
  return (
    <ClerkProvider>
      <html lang="en" data-theme="lemonade" /* ... existing attrs ... */>
        {/* ... existing content unchanged ... */}
      </html>
    </ClerkProvider>
  );
}
```

**Step 4: Create shared auth helpers**

```typescript
// src/lib/auth/clerk.ts
import { auth } from "@clerk/nextjs/server";
import { eq, and } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations, profiles } from "@/lib/drizzle/schema/schema";
import { AuthError } from "@/lib/errors/errors";

/**
 * Get authenticated user's Clerk IDs or throw.
 * Lightweight — no DB queries.
 */
export async function requireClerkAuth() {
  const { userId, orgId } = await auth();
  if (!userId) throw new AuthError();
  if (!orgId) throw new AuthError("No organization selected");
  return { clerkUserId: userId, clerkOrgId: orgId };
}

/**
 * Get authenticated user's internal DB IDs.
 * Maps Clerk IDs → org.id + profile.id.
 */
export async function requireOrgContext() {
  const { clerkUserId, clerkOrgId } = await requireClerkAuth();

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.clerkOrgId, clerkOrgId),
  });
  if (!org) throw new AuthError("Organization not found");

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
  });
  if (!profile) throw new AuthError("Profile not found");

  return {
    orgId: org.id,
    profileId: profile.id,
    userId: profile.id, // alias for backward compat
    clerkUserId,
    clerkOrgId,
    role: profile.role,
    email: profile.email,
  };
}
```

**Step 5: Commit**

```bash
git add src/app/layout.tsx src/lib/auth/clerk.ts package.json pnpm-lock.yaml .env.local
git commit -m "feat: install Clerk and add ClerkProvider + auth helpers"
```

---

### Task 1.2: Replace middleware

**Files:**
- Rewrite: `src/proxy.ts`
- Delete (later): `src/lib/supabase/middleware.ts`

**Step 1: Rewrite proxy.ts with Clerk middleware**

```typescript
// src/proxy.ts
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Role hierarchy levels (higher number = more permissions)
const ROLE_LEVELS: Record<string, number> = {
  applicant: 1,
  member: 2,
  admin: 3,
  super_admin: 4,
};

type UserRole = keyof typeof ROLE_LEVELS;

function hasRole(userRole: string | null, requiredRole: UserRole): boolean {
  const userLevel = ROLE_LEVELS[userRole ?? "applicant"] ?? 0;
  const requiredLevel = ROLE_LEVELS[requiredRole] ?? 0;
  return userLevel >= requiredLevel;
}

const isPublicRoute = createRouteMatcher([
  "/",
  "/login(.*)",
  "/apply(.*)",
  "/auth/(.*)",
  "/terms",
  "/privacy",
  "/unsubscribed",
  "/checkout(.*)",
  "/api/webhooks/(.*)",
  "/api/cron/(.*)",
  "/api/member/(.*)",
  "/api/admin/(.*)",
  "/studio(.*)",
  "/sentry-example-page",
]);

export const proxy = clerkMiddleware(async (auth, request) => {
  // Sanity draft preview support
  if (request.nextUrl.searchParams.has("_sanity_c")) {
    request.headers.set("x-sanity-preview", "1");
  }

  if (isPublicRoute(request)) return;

  const { userId, sessionClaims } = await auth.protect();
  const role = (sessionClaims?.publicMetadata as { role?: string })?.role ?? "applicant";

  const pathname = request.nextUrl.pathname;

  // Admin routes require admin or super_admin role
  if (pathname.startsWith("/admin") && !hasRole(role, "admin")) {
    return NextResponse.redirect(new URL("/member/dashboard", request.url));
  }

  // Member routes require member+ role
  if (pathname.startsWith("/member") && !hasRole(role, "member")) {
    return NextResponse.redirect(new URL("/apply", request.url));
  }
});

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$|monitoring).*)",
  ],
};
```

> **Note:** API routes (`/api/member`, `/api/admin`) remain in the public matcher because they handle their own auth via Bearer tokens. The Clerk middleware won't interfere.

**Step 2: Verify middleware works**

Run: `pnpm dev`
Expected: App starts, login page accessible, protected routes redirect

**Step 3: Commit**

```bash
git add src/proxy.ts
git commit -m "feat: replace Supabase middleware with Clerk clerkMiddleware"
```

---

### Task 1.3: Rewrite `requireAuth()`

**Files:**
- Modify: `src/lib/errors/helpers.ts`

**Step 1: Replace requireAuth implementation**

```typescript
// src/lib/errors/helpers.ts
import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

import { ActionError, AuthError, NotFoundError } from "./errors";

/**
 * Get authenticated user or throw AuthError.
 * Returns the profile from the database (backward compatible with existing callers
 * that reference user.id and user.email).
 */
export async function requireAuth() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) throw new AuthError();

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
  });
  if (!profile) throw new AuthError("Profile not found");

  // Return a shape compatible with existing callers that use user.id, user.email
  return {
    id: profile.id,
    email: profile.email,
    role: profile.role,
    clerkUserId,
  };
}

/**
 * Unwrap a query result that might be null.
 * For use with Drizzle queries that return T | undefined.
 */
export function unwrapQuery<T>(result: T | undefined, resourceName: string): T {
  if (result === undefined || result === null) {
    throw new NotFoundError(resourceName);
  }
  return result;
}

// Keep unwrap and unwrapMutation temporarily for gradual migration
// They handle the Supabase { data, error } pattern
export function unwrap<T>(result: { data: T | null; error: { message: string } | null }, resourceName: string): T {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
  if (result.data === null) {
    throw new NotFoundError(resourceName);
  }
  return result.data;
}

export function unwrapMutation(result: { error: { message: string } | null }): void {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
}
```

> **Note:** `requireAuth()` now returns `{ id, email, role, clerkUserId }` instead of a Supabase `User` object. Most callers use `user.id` and `user.email` which still work. Callers using other Supabase User fields will need updating.

**Step 2: Commit**

```bash
git add src/lib/errors/helpers.ts
git commit -m "feat: rewrite requireAuth() to use Clerk + Drizzle"
```

---

### Task 1.4: Replace login page with Clerk

**Files:**
- Rewrite: `src/app/(auth)/login/page.tsx`
- Delete: `src/app/(auth)/login/login-page-content.tsx`
- Delete: `src/app/(auth)/login/actions.ts`
- Delete: `src/app/(auth)/login/password-actions.ts`

**Step 1: Replace login page**

```typescript
// src/app/(auth)/login/page.tsx
import { SignIn } from "@clerk/nextjs";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <SignIn
        afterSignInUrl="/member/dashboard"
        appearance={{
          elements: {
            rootBox: "mx-auto",
            card: "shadow-lg",
          },
        }}
      />
    </div>
  );
}
```

**Step 2: Delete old login files**

Delete:
- `src/app/(auth)/login/login-page-content.tsx`
- `src/app/(auth)/login/actions.ts`
- `src/app/(auth)/login/password-actions.ts`

**Step 3: Commit**

```bash
git add src/app/\(auth\)/login/
git commit -m "feat: replace custom login page with Clerk SignIn component"
```

---

### Task 1.5: Delete auth callback/verify/reset routes

**Files:**
- Delete: `src/app/(auth)/auth/callback/route.ts`
- Delete: `src/app/(auth)/auth/callback/route.test.ts`
- Delete: `src/app/(auth)/auth/verify/` (entire directory)
- Delete: `src/app/(auth)/auth/reset-password/` (entire directory)
- Delete: `src/app/(auth)/auth/forgot-password/` (entire directory)
- Modify: `src/lib/auth/post-auth.ts` — simplify or delete

Clerk handles all of these flows internally. The `post-auth.ts` redirect logic can be moved to Clerk's `afterSignInUrl` or a webhook.

**Step 1: Delete auth routes**

Remove all directories listed above.

**Step 2: Simplify post-auth.ts**

The external redirect cookie logic may still be needed. Simplify to just handle that:

```typescript
// src/lib/auth/post-auth.ts
import { cookies } from "next/headers";

import {
  AUTH_REDIRECT_COOKIE_NAME,
  getRedirectPathForProfile,
  isAllowedExternalRedirectUrl,
} from "@/lib/contracts/login-redirect";
import { logInfo, logWarning } from "@/lib/errors/logger";

/**
 * Resolve post-auth redirect path.
 * Checks for external redirect cookie, falls back to role-based redirect.
 */
export async function resolvePostAuthRedirect(profile: { role: string | null; status: string | null }): Promise<string> {
  const cookieStore = await cookies();
  const redirectCookie = cookieStore.get(AUTH_REDIRECT_COOKIE_NAME)?.value;

  if (redirectCookie) {
    try {
      const url = decodeURIComponent(redirectCookie);
      if (isAllowedExternalRedirectUrl(url)) {
        cookieStore.delete(AUTH_REDIRECT_COOKIE_NAME);
        logInfo("External redirect resolved", { action: "postAuth", extra: { url } });
        return url;
      }
    } catch (err) {
      logWarning("Failed to resolve external redirect cookie", {
        action: "postAuth",
        extra: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  return getRedirectPathForProfile(profile);
}
```

**Step 3: Commit**

```bash
git add src/app/\(auth\)/auth/ src/lib/auth/post-auth.ts
git commit -m "feat: remove Supabase auth routes (Clerk handles these flows)"
```

---

### Task 1.6: Replace sign-out button

**Files:**
- Modify: `src/components/sign-out-button.tsx`

**Step 1: Rewrite with Clerk**

```typescript
// src/components/sign-out-button.tsx
"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOut } from "lucide-react";
import { useState } from "react";

interface SignOutButtonProps {
  redirectTo?: string;
  className?: string;
}

export function SignOutButton({ redirectTo = "/login", className }: SignOutButtonProps) {
  const { signOut } = useClerk();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      await signOut({ redirectUrl: redirectTo });
    } catch {
      window.location.href = redirectTo;
    }
  }

  return (
    <button
      type="button"
      className={className ?? "btn btn-ghost w-full justify-start"}
      onClick={handleSignOut}
      disabled={loading}
    >
      <LogOut className="mr-2 h-4 w-4" />
      {loading ? "Signing out..." : "Sign Out"}
    </button>
  );
}
```

**Step 2: Commit**

```bash
git add src/components/sign-out-button.tsx
git commit -m "feat: replace Supabase sign-out with Clerk signOut"
```

---

### Task 1.7: Rewrite API route auth

**Files:**
- Modify: `src/lib/api/auth.ts`

**Step 1: Replace with Clerk JWT verification**

```typescript
// src/lib/api/auth.ts
import { type NextRequest, NextResponse } from "next/server";

import { verifyToken } from "@clerk/backend";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

/**
 * Validates Clerk JWT from Authorization header and returns the authenticated profile.
 * Used by API routes that serve the mobile app.
 */
export async function getAuthenticatedUser(request: NextRequest) {
  const authHeader = request.headers.get("authorization");

  if (!authHeader?.startsWith("Bearer ")) {
    return { user: null, error: "Missing or invalid authorization header" };
  }

  const token = authHeader.substring(7);

  try {
    const payload = await verifyToken(token, {
      secretKey: process.env.CLERK_SECRET_KEY!,
    });

    const clerkUserId = payload.sub;
    if (!clerkUserId) {
      return { user: null, error: "Invalid token: no subject" };
    }

    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkUserId),
    });

    if (!profile) {
      return { user: null, error: "Profile not found" };
    }

    return { user: profile, error: null };
  } catch {
    return { user: null, error: "Invalid or expired token" };
  }
}

/**
 * Standard error response for API routes
 */
export function apiError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Standard success response for API routes
 */
export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}
```

**Step 2: Install Clerk backend**

Run: `pnpm add @clerk/backend`

**Step 3: Commit**

```bash
git add src/lib/api/auth.ts package.json pnpm-lock.yaml
git commit -m "feat: replace Supabase JWT validation with Clerk verifyToken"
```

---

### Task 1.8: Rewrite admin role checks

**Files:**
- Modify: `src/lib/auth/roles.ts`

**Step 1: Replace with Clerk + Drizzle**

```typescript
// src/lib/auth/roles.ts
import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

export type AdminRole = "finance" | "operations" | "membership" | "scholarship";

/**
 * Check if the current user has a specific admin role
 */
export async function hasAdminRole(role: AdminRole): Promise<boolean> {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return false;

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return false;

  // Super admins and developers have all roles
  if (profile.role === "super_admin" || profile.isDeveloper === true) return true;

  // Check specific role in admin_roles array
  if (!profile.adminRoles) {
    return profile.role === "admin" || profile.role === "super_admin";
  }

  return (profile.adminRoles as string[]).includes(role);
}

/**
 * Get all admin roles for the current user
 */
export async function getAdminRoles(): Promise<AdminRole[]> {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return [];

  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.clerkUserId, clerkUserId),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });

  if (!profile) return [];

  if (profile.role === "super_admin" || profile.isDeveloper === true) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  if (!profile.adminRoles && (profile.role === "admin" || profile.role === "super_admin")) {
    return ["finance", "operations", "membership", "scholarship"];
  }

  return (profile.adminRoles as AdminRole[]) ?? [];
}

/**
 * Require finance role or redirect
 */
export async function requireFinanceRole(): Promise<boolean> {
  return hasAdminRole("finance");
}
```

**Step 2: Commit**

```bash
git add src/lib/auth/roles.ts
git commit -m "feat: replace Supabase auth with Clerk in role checks"
```

---

### Task 1.9: Set up Clerk webhook for user sync

**Files:**
- Create: `src/app/api/webhooks/clerk/route.ts`

When a user signs up or their metadata changes in Clerk, we need to sync to the `profiles` table.

**Step 1: Create webhook route**

```typescript
// src/app/api/webhooks/clerk/route.ts
import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { Webhook } from "svix";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { logError, logInfo } from "@/lib/errors/logger";

export async function POST(request: Request) {
  const WEBHOOK_SECRET = process.env.CLERK_WEBHOOK_SECRET;
  if (!WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 });
  }

  const headerPayload = await headers();
  const svixId = headerPayload.get("svix-id");
  const svixTimestamp = headerPayload.get("svix-timestamp");
  const svixSignature = headerPayload.get("svix-signature");

  if (!svixId || !svixTimestamp || !svixSignature) {
    return NextResponse.json({ error: "Missing svix headers" }, { status: 400 });
  }

  const payload = await request.json();
  const body = JSON.stringify(payload);

  const wh = new Webhook(WEBHOOK_SECRET);
  let event: { type: string; data: Record<string, unknown> };

  try {
    event = wh.verify(body, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  switch (event.type) {
    case "user.created": {
      const { id, email_addresses, first_name, last_name } = event.data as {
        id: string;
        email_addresses: { email_address: string }[];
        first_name: string | null;
        last_name: string | null;
      };
      const email = email_addresses[0]?.email_address;

      // Check if profile exists with this email (pre-existing member)
      const existing = email
        ? await db.query.profiles.findFirst({ where: eq(profiles.email, email) })
        : null;

      if (existing) {
        // Link existing profile to Clerk user
        await db.update(profiles).set({ clerkUserId: id }).where(eq(profiles.id, existing.id));
        logInfo("Linked existing profile to Clerk user", { action: "clerk.webhook", extra: { profileId: existing.id } });
      }
      // New users get profiles created during application flow
      break;
    }

    case "user.deleted": {
      const { id } = event.data as { id: string };
      // Soft-delete or deactivate profile
      await db.update(profiles).set({ status: "deactivated" }).where(eq(profiles.clerkUserId, id));
      logInfo("Deactivated profile for deleted Clerk user", { action: "clerk.webhook" });
      break;
    }
  }

  return NextResponse.json({ received: true });
}
```

**Step 2: Install svix**

Run: `pnpm add svix`

**Step 3: Add env var**

Add `CLERK_WEBHOOK_SECRET=whsec_...` to `.env.local`

**Step 4: Commit**

```bash
git add src/app/api/webhooks/clerk/ package.json pnpm-lock.yaml
git commit -m "feat: add Clerk webhook for user sync to profiles table"
```

---

## Phase 2: Query Migration — `.from()` to Drizzle

### Task 2.1: Rewrite query helpers in `src/lib/queries/`

**Files:**
- Rewrite: `src/lib/queries/profiles.ts`
- Rewrite: `src/lib/queries/applications.ts`
- Rewrite: `src/lib/queries/payments.ts`
- Rewrite: `src/lib/queries/shelters.ts`
- Rewrite: `src/lib/queries/camp-years.ts`
- Modify: `src/lib/queries/index.ts`

These 5 files are the template for all other query migrations. They currently use Supabase PostgREST `.from()` calls. Rewrite them to use Drizzle with `org_id` filtering.

**Step 1: Rewrite profiles.ts**

```typescript
// src/lib/queries/profiles.ts
import { eq, and, type SQL } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";

/**
 * Get a profile by ID within an org.
 */
export async function getProfileById(id: string, orgId: string) {
  return db.query.profiles.findFirst({
    where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
  });
}

/**
 * Get a profile by email within an org.
 */
export async function getProfileByEmail(email: string, orgId: string) {
  return db.query.profiles.findFirst({
    where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
  });
}

type ProfileFilters = {
  role?: "applicant" | "member" | "admin";
  status?: string;
};

/**
 * List profiles with optional filters within an org.
 */
export async function listProfiles(orgId: string, filters: ProfileFilters = {}) {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];

  if (filters.role) conditions.push(eq(profiles.role, filters.role));
  if (filters.status) conditions.push(eq(profiles.status, filters.status));

  return db.query.profiles.findMany({
    where: and(...conditions),
  });
}
```

**Step 2: Rewrite applications.ts** (similar pattern — add orgId param, use Drizzle)

**Step 3: Rewrite payments.ts, shelters.ts, camp-years.ts** (same pattern)

**Step 4: Update index.ts barrel exports**

Remove Supabase types from exports. Ensure all functions now take `orgId` as first or second parameter instead of `supabase: Client`.

**Step 5: Update all callers**

Every file that imports from `@/lib/queries/*` needs updating:
- Remove `supabase` client creation
- Pass `orgId` from `requireOrgContext()`
- Handle direct return values instead of `{ data, error }`

**Step 6: Run tests**

Run: `pnpm test -- queries`
Expected: Tests pass (after updating test mocks)

**Step 7: Commit**

```bash
git add src/lib/queries/
git commit -m "feat: rewrite query helpers from Supabase to Drizzle with org_id"
```

---

### Task 2.2: Migrate server actions domain-by-domain

This is the largest task — 131 files with `.from()` calls. Migrate domain by domain.

**Pattern for each file:**

Before:
```typescript
"use server";
import { createClient } from "@/lib/supabase/server";
import { requireAuth } from "@/lib/errors/helpers";

export async function someAction() {
  const user = await requireAuth();
  const supabase = await createClient();
  const { data, error } = await supabase.from("table").select("*").eq("id", id).single();
  if (error) throw new ActionError(error.message);
  return data;
}
```

After:
```typescript
"use server";
import { eq, and } from "drizzle-orm";
import { db } from "@/lib/drizzle";
import { tableName } from "@/lib/drizzle/schema/schema";
import { requireOrgContext } from "@/lib/auth/clerk";

export async function someAction() {
  const { orgId, userId } = await requireOrgContext();
  const result = await db.query.tableName.findFirst({
    where: and(eq(tableName.id, id), eq(tableName.orgId, orgId)),
  });
  if (!result) throw new NotFoundError("Thing");
  return result;
}
```

**Migration order (priority):**

| # | Domain | Files | Key directories |
|---|--------|-------|-----------------|
| 1 | Members/profiles | ~20 | `admin/members/`, `member/profile/`, `member/directory/` |
| 2 | Applications | ~10 | `admin/applications/`, `public/apply/` |
| 3 | Shifts | ~8 | `admin/shifts/`, `member/shifts/` |
| 4 | Shelters | ~8 | `admin/shelters/`, `member/shelter/` |
| 5 | Payments/dues | ~10 | `admin/payments/`, `admin/dues/`, `member/pay-dues/` |
| 6 | Kitchen/menu | ~6 | `admin/kitchen/` |
| 7 | Documents | ~6 | `admin/documents/`, `member/documents/` |
| 8 | Camp events | ~4 | `admin/camp-events/`, `member/summer-camp/` |
| 9 | Settings | ~15 | `admin/settings/` |
| 10 | Everything else | ~30 | remaining files |

**For each domain:**
1. List all files with `.from()` calls in that domain
2. Rewrite each file from Supabase to Drizzle
3. Add `orgId` filtering to every query
4. Replace `unwrap()` / `unwrapMutation()` with direct Drizzle results
5. Replace `createClient()` with `requireOrgContext()`
6. Run: `pnpm run build` to check types
7. Run: `pnpm test -- <domain-pattern>` to check tests
8. Commit after each domain

**Commit pattern:**
```bash
git commit -m "feat: migrate <domain> queries from Supabase to Drizzle"
```

---

### Task 2.3: Migrate API routes

**Files:** 24+ API route files in `src/app/api/`

Same pattern as server actions but also replace `getAuthenticatedUser()` with Clerk JWT validation (already done in Task 1.7).

**API routes to migrate:**
- `src/app/api/admin/applications/[id]/route.ts`
- `src/app/api/admin/applications/route.ts`
- `src/app/api/admin/bikes/[id]/route.ts`
- `src/app/api/admin/bikes/route.ts`
- `src/app/api/admin/checkin/checkout/route.ts`
- `src/app/api/admin/checkin/route.ts`
- `src/app/api/admin/documents/signed-pdf/route.ts`
- `src/app/api/admin/inventory/audit/route.ts`
- `src/app/api/admin/inventory/route.ts`
- `src/app/api/admin/members/[id]/route.ts`
- `src/app/api/admin/members/route.ts`
- `src/app/api/admin/notifications/route.ts`
- `src/app/api/admin/tasks/route.ts`
- `src/app/api/member/application/route.ts`
- `src/app/api/member/bikes/route.ts`
- `src/app/api/member/documents/sign/route.ts`
- `src/app/api/member/events/route.ts`
- `src/app/api/member/events/rsvp/route.ts`
- `src/app/api/member/packing/[id]/route.ts`
- `src/app/api/member/packing/route.ts`
- `src/app/api/member/profile/route.ts`
- `src/app/api/member/profile/photo/route.ts`
- `src/app/api/member/shifts/route.ts`
- `src/app/api/booking/[slug]/route.ts`

**For each API route:**
1. Replace `getAuthenticatedUser(request)` with Clerk auth (already updated in Task 1.7)
2. Replace `.from()` calls with Drizzle queries
3. Add `orgId` scoping

**Commit:**
```bash
git commit -m "feat: migrate API routes from Supabase to Drizzle"
```

---

### Task 2.4: Migrate page components

**Files:** Server component pages that query Supabase directly

These are pages in `src/app/(portal)/` that call `createClient()` and `.from()` directly in the page component.

**Key pages:**
- `src/app/(portal)/admin/dashboard/page.tsx`
- `src/app/(portal)/admin/budget/page.tsx`
- `src/app/(portal)/admin/dues/page.tsx`
- `src/app/(portal)/admin/headcounts/*/page.tsx`
- `src/app/(portal)/admin/inventory/*/page.tsx`
- `src/app/(portal)/admin/kitchen/*/page.tsx`
- `src/app/(portal)/member/dashboard/page.tsx`
- `src/app/(portal)/member/bikes/page.tsx`
- `src/app/(portal)/member/shifts/page.tsx`
- `src/app/(portal)/layout.tsx` (portal layout queries profile)

**For each page:**
1. Replace `createClient()` + `.from()` with Drizzle queries
2. Get `orgId` from `requireOrgContext()`
3. Run build to verify

**Commit:**
```bash
git commit -m "feat: migrate page queries from Supabase to Drizzle"
```

---

### Task 2.5: Remove `unwrap()` / `unwrapMutation()`

**Files:**
- Modify: `src/lib/errors/helpers.ts`

After all `.from()` calls are migrated, `unwrap()` and `unwrapMutation()` are no longer needed.

**Step 1: Search for remaining usage**

Run: `grep -r "unwrap(" src/ --include="*.ts" --include="*.tsx" | grep -v "unwrapQuery" | grep -v ".test."`

**Step 2: If none remain, delete them from helpers.ts**

Keep `unwrapQuery()` (the new Drizzle version).

**Step 3: Commit**

```bash
git add src/lib/errors/helpers.ts
git commit -m "chore: remove Supabase unwrap/unwrapMutation helpers"
```

---

## Phase 3: Real-time Replacement — Polling

### Task 3.1: Create polling hook

**Files:**
- Create: `src/hooks/use-polling.ts`

**Step 1: Create the hook**

```typescript
// src/hooks/use-polling.ts
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";

interface UsePollingOptions<T> {
  queryKey: string[];
  fetcher: () => Promise<T>;
  intervalMs?: number;
  enabled?: boolean;
}

/**
 * Hook that polls a server endpoint at a regular interval.
 * Built on React Query's refetchInterval.
 */
export function usePolling<T>({ queryKey, fetcher, intervalMs = 5000, enabled = true }: UsePollingOptions<T>) {
  return useQuery({
    queryKey,
    queryFn: fetcher,
    refetchInterval: intervalMs,
    refetchIntervalInBackground: false,
    enabled,
  });
}
```

**Step 2: Commit**

```bash
git add src/hooks/use-polling.ts
git commit -m "feat: add usePolling hook based on React Query refetchInterval"
```

---

### Task 3.2: Create polling API endpoints

**Files:**
- Create: `src/app/api/poll/shifts/route.ts`
- Create: `src/app/api/poll/checkin/route.ts`
- Create: `src/app/api/poll/payments/route.ts`
- Create: `src/app/api/poll/application-activity/route.ts`
- Create: `src/app/api/poll/notifications/route.ts`

Each endpoint returns recent changes since a timestamp.

**Step 1: Create shifts polling endpoint**

```typescript
// src/app/api/poll/shifts/route.ts
import { NextResponse, type NextRequest } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { eq, and, gt } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { shiftSignups } from "@/lib/drizzle/schema/schema";

export async function GET(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = request.nextUrl.searchParams.get("since");
  const year = request.nextUrl.searchParams.get("year");

  const conditions = [];
  if (since) conditions.push(gt(shiftSignups.updatedAt, since));
  // Add org_id and year filtering as needed

  const signups = await db.query.shiftSignups.findMany({
    where: conditions.length > 0 ? and(...conditions) : undefined,
  });

  return NextResponse.json({ signups, timestamp: new Date().toISOString() });
}
```

**Step 2: Create similar endpoints for checkin, payments, application-activity, notifications**

Each follows the same pattern — auth check, timestamp filtering, return recent records.

**Step 3: Commit**

```bash
git add src/app/api/poll/
git commit -m "feat: add polling API endpoints for realtime replacement"
```

---

### Task 3.3: Replace realtime hooks with polling

**Files:**
- Rewrite: `src/hooks/use-realtime-shifts.ts` → `src/hooks/use-poll-shifts.ts`
- Rewrite: `src/hooks/use-realtime-checkin.ts` → `src/hooks/use-poll-checkin.ts`
- Rewrite: `src/hooks/use-realtime-payments.ts` → `src/hooks/use-poll-payments.ts`
- Rewrite: `src/hooks/use-realtime-application-activity.ts` → `src/hooks/use-poll-application-activity.ts`
- Rewrite: `src/hooks/use-realtime-notification-toasts.ts` → `src/hooks/use-poll-notifications.ts`
- Delete: `src/hooks/use-realtime-channel.ts`

**For each hook:**
1. Create new `use-poll-*.ts` file using `usePolling` hook
2. Update all component imports to use the new hook
3. Delete the old `use-realtime-*.ts` file and its test
4. Create a test for the new polling hook

**Step 1: Example — replace shifts hook**

```typescript
// src/hooks/use-poll-shifts.ts
"use client";

import { useRef } from "react";
import { usePolling } from "./use-polling";

interface UsePollShiftsOptions {
  year: number;
  enabled?: boolean;
}

export function usePollShifts({ year, enabled = true }: UsePollShiftsOptions) {
  const lastTimestamp = useRef(new Date().toISOString());

  return usePolling({
    queryKey: ["poll-shifts", String(year)],
    fetcher: async () => {
      const res = await fetch(`/api/poll/shifts?year=${year}&since=${lastTimestamp.current}`);
      const data = await res.json();
      lastTimestamp.current = data.timestamp;
      return data.signups;
    },
    intervalMs: 5000,
    enabled,
  });
}
```

**Step 2: Update components that use these hooks**

Find all imports of `use-realtime-*` and update to `use-poll-*`. The return shape should be compatible.

**Step 3: Delete old hooks and tests**

**Step 4: Rewrite broadcast.ts**

```typescript
// src/lib/notifications/broadcast.ts
// Replace Supabase Realtime broadcast with writing to a notifications table.
// The polling endpoint reads from this table.

import { db } from "@/lib/drizzle";
import { notificationLog } from "@/lib/drizzle/schema/schema";

export async function broadcastNotification(options: {
  title: string;
  body: string;
  category: string;
  link?: string;
  role?: string;
  orgId: string;
}) {
  await db.insert(notificationLog).values({
    title: options.title,
    body: options.body,
    category: options.category,
    link: options.link,
    targetRole: options.role,
    orgId: options.orgId,
  });
}
```

**Step 5: Commit**

```bash
git add src/hooks/ src/lib/notifications/broadcast.ts
git commit -m "feat: replace Supabase Realtime with polling hooks"
```

---

## Phase 4: Storage — Cloudflare R2

### Task 4.1: Create storage abstraction

**Files:**
- Create: `src/lib/storage/client.ts`
- Create: `src/app/api/storage/upload-url/route.ts`

**Step 1: Install AWS S3 SDK**

Run: `pnpm add @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`

**Step 2: Create storage client**

```typescript
// src/lib/storage/client.ts
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3 = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT!,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});

export async function getPresignedUploadUrl(bucket: string, key: string, contentType: string) {
  const command = new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType });
  return getSignedUrl(s3, command, { expiresIn: 300 });
}

export async function getPresignedDownloadUrl(bucket: string, key: string) {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  return getSignedUrl(s3, command, { expiresIn: 3600 });
}

export async function deleteFile(bucket: string, key: string) {
  const command = new DeleteObjectCommand({ Bucket: bucket, Key: key });
  await s3.send(command);
}

export function getPublicUrl(key: string) {
  return `${process.env.R2_PUBLIC_URL}/${key}`;
}
```

**Step 3: Create presigned upload endpoint**

```typescript
// src/app/api/storage/upload-url/route.ts
import { NextResponse, type NextRequest } from "next/server";

import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { getPresignedUploadUrl } from "@/lib/storage/client";

const schema = z.object({
  bucket: z.enum(["photos", "documents"]),
  filename: z.string(),
  contentType: z.string(),
});

export async function POST(request: NextRequest) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.message }, { status: 400 });

  const { bucket, filename, contentType } = parsed.data;
  const bucketName = bucket === "photos" ? process.env.R2_BUCKET_PHOTOS! : process.env.R2_BUCKET_DOCUMENTS!;
  const key = `${userId}/${Date.now()}-${filename}`;

  const url = await getPresignedUploadUrl(bucketName, key, contentType);

  return NextResponse.json({ url, key });
}
```

**Step 4: Commit**

```bash
git add src/lib/storage/ src/app/api/storage/ package.json pnpm-lock.yaml
git commit -m "feat: add R2 storage client and presigned upload endpoint"
```

---

### Task 4.2: Replace Supabase storage calls

**Files (6-15 files with storage references):**
- `src/app/api/member/profile/photo/route.ts`
- `src/app/(portal)/member/profile/photo-upload.tsx`
- `src/app/(portal)/member/profile/actions.ts`
- `src/app/(portal)/member/documents/actions.ts`
- `src/app/(portal)/admin/documents/actions.ts`
- `src/components/documents/document-viewer-dialog.tsx`
- `src/components/admin/upload-document-dialog.tsx`
- `src/components/admin/signatures-table.tsx`
- `src/hooks/use-supabase-upload.ts` → rewrite as `src/hooks/use-r2-upload.ts`

**For each file:**
1. Replace `supabase.storage.from(bucket).upload(...)` with R2 presigned URL upload
2. Replace `supabase.storage.from(bucket).getPublicUrl(...)` with `getPublicUrl(key)`
3. Replace `supabase.storage.from(bucket).createSignedUrl(...)` with `getPresignedDownloadUrl(bucket, key)`
4. Replace `supabase.storage.from(bucket).remove(...)` with `deleteFile(bucket, key)`

**Step 1: Rewrite upload hook**

```typescript
// src/hooks/use-r2-upload.ts
"use client";

import { useState, useCallback } from "react";

interface UploadOptions {
  bucket: "photos" | "documents";
  maxSizeMB?: number;
  accept?: string[];
}

interface UploadResult {
  key: string;
  url: string;
}

export function useR2Upload({ bucket, maxSizeMB = 10, accept }: UploadOptions) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(async (file: File): Promise<UploadResult | null> => {
    setError(null);

    if (maxSizeMB && file.size > maxSizeMB * 1024 * 1024) {
      setError(`File too large. Max ${maxSizeMB}MB.`);
      return null;
    }

    if (accept && !accept.some((type) => file.type.startsWith(type))) {
      setError(`Invalid file type. Accepted: ${accept.join(", ")}`);
      return null;
    }

    setUploading(true);
    try {
      // Get presigned URL
      const res = await fetch("/api/storage/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bucket, filename: file.name, contentType: file.type }),
      });
      const { url, key } = await res.json();

      // Upload directly to R2
      await fetch(url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });

      return { key, url: `${process.env.NEXT_PUBLIC_R2_PUBLIC_URL}/${key}` };
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      return null;
    } finally {
      setUploading(false);
    }
  }, [bucket, maxSizeMB, accept]);

  return { upload, uploading, error };
}
```

**Step 2: Update each file that uses storage**

**Step 3: Delete `src/hooks/use-supabase-upload.ts`**

**Step 4: Commit**

```bash
git add src/hooks/use-r2-upload.ts src/app/api/member/profile/photo/ src/app/\(portal\)/member/ src/app/\(portal\)/admin/documents/ src/components/
git commit -m "feat: replace Supabase Storage with R2 presigned URL uploads"
```

---

## Phase 5: Edge Functions → API Routes

### Task 5.1: Migrate notification functions

**Files:**
- Modify: `src/app/api/admin/notifications/route.ts` (merge OneSignal function)
- Create: `src/app/api/admin/notifications/push/route.ts` (APNs push)
- Delete (later): `supabase/functions/send-onesignal-notification/`
- Delete (later): `supabase/functions/send-push-notification/`

**Step 1: Merge OneSignal function into existing notifications route**

The OneSignal function sends notifications via REST API. Port the Deno code to Node.js:
- Replace `Deno.env.get()` with `process.env`
- Replace `fetch()` (same in Node.js)
- Replace Supabase DB queries with Drizzle

**Step 2: Port APNs push function**

The APNs function creates ES256 JWTs for Apple Push Notifications. The JWT signing logic is portable:
- Use `jose` or `jsonwebtoken` instead of Deno's crypto
- Replace Vault secret lookups with env vars
- Replace Supabase DB queries with Drizzle

**Step 3: Commit**

```bash
git add src/app/api/admin/notifications/
git commit -m "feat: migrate OneSignal and APNs edge functions to API routes"
```

---

### Task 5.2: Handle Apple auth webhook

**Files:**
- Delete: `supabase/functions/apple-auth-webhook/`

Clerk handles Apple Sign In internally. The Apple auth webhook (consent-revoked, account-delete events) is handled by Clerk's webhook system. The Clerk webhook route (Task 1.9) already handles `user.deleted`.

If Apple-specific revocation events need handling, add cases to the Clerk webhook.

**Step 1: Verify Clerk handles Apple events**

Check Clerk dashboard for Apple OAuth provider configuration.

**Step 2: Delete edge function**

**Step 3: Commit**

```bash
git add supabase/functions/
git commit -m "chore: delete Apple auth webhook (Clerk handles Apple Sign In)"
```

---

## Phase 6: Cleanup

### Task 6.1: Remove Supabase packages and files

**Files:**
- Delete: `src/lib/supabase/` (entire directory: server.ts, client.ts, env.ts, middleware.ts, index.ts)
- Delete: `src/types/database.ts` (Supabase-generated types)
- Delete: `supabase/` (entire directory: functions, migrations, config, seed)
- Modify: `package.json` (remove @supabase packages)

**Step 1: Remove npm packages**

Run: `pnpm remove @supabase/ssr @supabase/supabase-js`

**Step 2: Delete Supabase files**

```bash
rm -rf src/lib/supabase/
rm -f src/types/database.ts
```

**Step 3: Search for remaining Supabase imports**

Run: `grep -r "supabase" src/ --include="*.ts" --include="*.tsx" -l`
Expected: No files (or only docs/comments)

**Step 4: Delete supabase directory**

```bash
rm -rf supabase/
```

**Step 5: Commit**

```bash
git add -A
git commit -m "chore: remove all Supabase packages and files"
```

---

### Task 6.2: Remove Supabase env vars

**Files:**
- Modify: `.env.local`
- Modify: Vercel environment settings (manual)

Remove:
- `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`
- `COOKIE_DOMAIN` (if only used for Supabase cookies)
- `NEXT_PUBLIC_COOKIE_DOMAIN`

---

### Task 6.3: Update tests

**Files:** ~52 test files with Supabase mocks

**Pattern for each test file:**

Before:
```typescript
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ single: vi.fn() })) })) })),
    auth: { getUser: vi.fn() },
  })),
}));
```

After:
```typescript
vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      profiles: { findFirst: vi.fn(), findMany: vi.fn() },
      // ... other tables as needed
    },
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: vi.fn() })) })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn() })) })),
    delete: vi.fn(() => ({ where: vi.fn() })),
  },
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(() => ({ userId: "clerk_test_user", orgId: "clerk_test_org" })),
}));
```

**Step 1: Find all test files with Supabase mocks**

Run: `grep -r "supabase" src/ --include="*.test.*" -l`

**Step 2: Update each test file**

For each file:
1. Replace Supabase mock with Drizzle + Clerk mocks
2. Update test assertions for new return shapes
3. Run test to verify: `pnpm test -- <file>`

**Step 3: Commit after each batch**

```bash
git commit -m "test: update <domain> tests from Supabase to Drizzle mocks"
```

---

### Task 6.4: Update CLAUDE.md and documentation

**Files:**
- Modify: `CLAUDE.md`
- Modify: `docs/glossary.md` (if needed)

**Changes:**
1. Replace all Supabase references with Neon/Clerk
2. Update "Database" section: Neon connection, Drizzle-only (no more Supabase client)
3. Update "Auth" section: Clerk, `requireOrgContext()`, `requireClerkAuth()`
4. Remove Supabase client/server client references
5. Remove `unwrap()` / `unwrapMutation()` references
6. Update env var documentation
7. Update `db:types` / `db:pull` commands for Neon
8. Remove RLS references
9. Add multi-tenancy org_id documentation

---

### Task 6.5: Final verification

**Step 1: Build**

Run: `pnpm run build`
Expected: No TypeScript errors

**Step 2: Lint**

Run: `npx biome check`
Expected: No lint errors

**Step 3: Unit tests**

Run: `pnpm test`
Expected: All tests pass

**Step 4: E2E tests**

Run: `pnpm test:e2e`
Expected: All E2E tests pass (with Clerk test helpers)

**Step 5: Final commit**

```bash
git commit -m "docs: update CLAUDE.md for Neon + Clerk migration"
```

---

## Phase Dependency Graph

```
Phase 0 (DB foundation) ─────────────────────┐
    │                                          │
    v                                          │
Phase 1 (Clerk auth) ────────────────────┐    │
    │                                     │    │
    ├──> Phase 4 (R2 storage) ──────┐    │    │
    │                                │    │    │
    ├──> Phase 5 (Edge functions) ──┤    │    │
    │                                │    │    │
    v                                │    │    │
Phase 2 (Query migration) ──────────┤    │    │
    │                                │    │    │
    ├──> Phase 3 (Polling) ─────────┤    │    │
    │                                │    │    │
    v                                v    v    v
Phase 6 (Cleanup) ◄──── requires all above ───┘
```

---

## New Environment Variables

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Neon pooled connection string (replaces Supabase) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk frontend |
| `CLERK_SECRET_KEY` | Clerk backend |
| `CLERK_WEBHOOK_SECRET` | Clerk webhook signature verification |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | `/login` |
| `NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL` | `/member/dashboard` |
| `R2_ENDPOINT` | Cloudflare R2 S3-compatible endpoint |
| `R2_ACCESS_KEY_ID` | R2 credentials |
| `R2_SECRET_ACCESS_KEY` | R2 credentials |
| `R2_BUCKET_PHOTOS` | R2 bucket name for photos |
| `R2_BUCKET_DOCUMENTS` | R2 bucket name for documents |
| `R2_PUBLIC_URL` / `NEXT_PUBLIC_R2_PUBLIC_URL` | Public URL prefix for R2 (via Cloudflare CDN) |

---

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Query migration volume (131 files) | Bugs, regressions | Migrate domain-by-domain, build after each |
| Clerk session claims missing role | Auth failures | Configure publicMetadata in Clerk dashboard first |
| Mobile app auth breaks | API routes fail | Test Bearer token validation with Clerk JWT early |
| Views missing org_id | Data leaks across orgs | Audit all 39 views; add org_id to every one |
| Polling increases server load | Higher Vercel costs | Reasonable intervals (5-15s); `since` timestamp filtering |
| Drizzle type mismatches | TypeScript errors | Run `pnpm run build` after each domain migration |
| Test mock shape changes | Broken tests | Update tests alongside implementation, not as afterthought |
