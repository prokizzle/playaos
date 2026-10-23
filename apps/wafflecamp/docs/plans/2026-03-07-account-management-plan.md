# Account Management & Members Page Redesign — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add account management page with duplicate detection, account merging, and profile promotion; simplify members page to show only actual members.

**Architecture:** New `/admin/accounts` page with 3 tabs (Duplicates, Needs Attention, Orphans). Merge transfers auth identities via direct `auth.identities` table manipulation. Members API adds default status/role filters. Sidebar gets new nav item.

**Tech Stack:** Next.js App Router, Supabase (service client + raw SQL for auth.identities), DaisyUI tabs/modals, React Query, TanStack Table, Lucide icons

---

## Task 1: Database Migration — Audit Tables

**Files:**
- Create: `supabase/migrations/00193_account_management_tables.sql`

**Step 1: Write the migration**

```sql
-- Account merge audit log
CREATE TABLE account_merge_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  primary_profile_id uuid NOT NULL REFERENCES profiles(id),
  merged_profile_email text NOT NULL,
  merged_auth_provider text,
  merged_by uuid NOT NULL REFERENCES profiles(id),
  merged_at timestamptz NOT NULL DEFAULT now(),
  details jsonb DEFAULT '{}'::jsonb
);

-- Dismissed duplicate pairs (so admins can hide false positives)
CREATE TABLE dismissed_duplicates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id_a uuid NOT NULL,
  profile_id_b uuid NOT NULL,
  dismissed_by uuid NOT NULL REFERENCES profiles(id),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(profile_id_a, profile_id_b)
);
-- No FK on profile_id_a/b — one profile may be deleted after merge

-- RLS: only admins can read/write these tables
ALTER TABLE account_merge_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dismissed_duplicates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage merge logs"
  ON account_merge_logs FOR ALL
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));

CREATE POLICY "Admins can manage dismissed duplicates"
  ON dismissed_duplicates FOR ALL
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));
```

**Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Migration applied successfully

**Step 3: Regenerate types and Drizzle schema**

Run: `/db-regen` skill (runs `pnpm db:types`, `pnpm db:pull`, applies post-pull fixes)

**Step 4: Commit**

```bash
git add supabase/migrations/00193_account_management_tables.sql src/types/database.ts src/lib/drizzle/schema/
git commit -m "feat(db): add account_merge_logs and dismissed_duplicates tables"
```

---

## Task 2: Cache Invalidation + Sidebar Navigation

**Files:**
- Modify: `src/lib/cache/invalidate.ts`
- Modify: `src/components/admin-nav.tsx`

**Step 1: Add accounts cache invalidation**

In `src/lib/cache/invalidate.ts`, add after `adminContactsSync` (around line 61):

```typescript
adminAccounts: () => revalidatePath("/admin/accounts"),
```

**Step 2: Add Accounts nav item to sidebar**

In `src/components/admin-nav.tsx`:

1. Add `UserCog` to the Lucide import (line 6-37):
```typescript
import { ..., UserCog, ... } from "lucide-react";
```

2. In the "Members" section (around line 62-66), add the Accounts item after Members:
```typescript
{
  title: "Members",
  items: [
    { href: "/admin/applications", label: "Applications", icon: ClipboardList },
    { href: "/admin/members", label: "Members", icon: Users },
    { href: "/admin/accounts", label: "Accounts", icon: UserCog },
    { href: "/admin/member-tags", label: "Member Tags", icon: Tag },
  ],
},
```

**Step 3: Verify sidebar renders**

Run: `pnpm dev` and navigate to admin — confirm "Accounts" appears in sidebar under Members section.

**Step 4: Commit**

```bash
git add src/lib/cache/invalidate.ts src/components/admin-nav.tsx
git commit -m "feat(nav): add Accounts page to admin sidebar and cache invalidation"
```

---

## Task 3: Members Page Filter Simplification

**Files:**
- Modify: `src/app/api/admin/members/route.ts`
- Modify: `src/app/(portal)/admin/members/members-table.tsx`

**Step 1: Add default status/role filters to API route**

In `src/app/api/admin/members/route.ts`, after the existing role/status filter logic (lines 72-78), add default filters when none specified:

```typescript
// Default to showing only actual members (not applicants/registered)
if (!role || role === "all") {
  query = query.in("role", ["admin", "member"]);
}

if (!status || status === "all") {
  query = query.in("status", ["active", "approved", "inactive"]);
}
```

Replace the existing blocks at lines 72-78:
```typescript
if (role && role !== "all") {
  query = query.eq("role", role);
} else {
  // Default: only show admin + member roles (not applicants)
  query = query.in("role", ["admin", "member"]);
}

if (status && status !== "all") {
  query = query.eq("status", status);
} else {
  // Default: only show active, approved, inactive (not registered/pending)
  query = query.in("status", ["active", "approved", "inactive"]);
}
```

**Step 2: Update status/role filter dropdowns in members table**

In `src/app/(portal)/admin/members/members-table.tsx`, find the role filter `<select>` and status filter `<select>`. Remove `applicant` from role options and remove `registered`/`pending` from status options in the default view:

Role filter options:
```tsx
<option value="all">All Roles</option>
<option value="admin">Admin</option>
<option value="member">Member</option>
```

Status filter options:
```tsx
<option value="all">All Statuses</option>
<option value="active">Active</option>
<option value="approved">Approved</option>
<option value="inactive">Inactive</option>
```

**Step 3: Verify the members page shows only actual members**

Run: `pnpm dev`, navigate to `/admin/members`
Expected: No more "New User" or `registered/applicant` profiles in the table

**Step 4: Commit**

```bash
git add src/app/api/admin/members/route.ts src/app/(portal)/admin/members/members-table.tsx
git commit -m "feat(members): filter table to show only active members by default"
```

---

## Task 4: Accounts Page — Server Actions (Detect, Promote, Delete)

**Files:**
- Create: `src/app/(portal)/admin/accounts/actions.ts`

**Step 1: Write the server actions**

Create `src/app/(portal)/admin/accounts/actions.ts`:

```typescript
"use server";

import { invalidate } from "@/lib/cache";
import { logError, logInfo } from "@/lib/errors/logger";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/auth/require-auth";
import { createServiceClient } from "@/lib/supabase/server";
import { unwrapMutation } from "@/lib/supabase/unwrap";

// ── Types ──────────────────────────────────────────────

export interface DuplicateGroup {
  confidence: "high" | "medium";
  profiles: AccountProfile[];
}

export interface AccountProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  provider: string | null;
  lastSignIn: string | null;
  createdAt: string;
  applicationCount: number;
  campYearCount: number;
  shiftSignupCount: number;
}

// ── Detect Duplicates ──────────────────────────────────

export async function detectDuplicates() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  // Verify admin
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") throw new Error("Admin access required");

  // Get dismissed pairs
  const { data: dismissed } = await supabase.from("dismissed_duplicates").select("profile_id_a, profile_id_b");
  const dismissedSet = new Set(
    (dismissed ?? []).map((d) => [d.profile_id_a, d.profile_id_b].sort().join(":")),
  );

  // Find profiles with matching first+last name (high confidence)
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email, role, status, created_at")
    .neq("is_test_account", true)
    .order("created_at", { ascending: true });

  if (!profiles) return [];

  // Get auth metadata for all profiles
  const profileIds = profiles.map((p) => p.id);
  const { data: authData } = await supabase.rpc("get_auth_metadata", { user_ids: profileIds });

  const authMap = new Map<string, { provider: string | null; lastSignIn: string | null }>();
  for (const a of authData ?? []) {
    authMap.set(a.id, { provider: a.provider, lastSignIn: a.last_sign_in_at });
  }

  // Get related data counts
  const { data: appCounts } = await supabase
    .from("applications")
    .select("user_id")
    .in("user_id", profileIds);
  const { data: campYearCounts } = await supabase
    .from("member_camp_years")
    .select("user_id")
    .in("user_id", profileIds);

  const appCountMap = new Map<string, number>();
  for (const a of appCounts ?? []) {
    appCountMap.set(a.user_id, (appCountMap.get(a.user_id) ?? 0) + 1);
  }
  const campYearCountMap = new Map<string, number>();
  for (const c of campYearCounts ?? []) {
    campYearCountMap.set(c.user_id, (campYearCountMap.get(c.user_id) ?? 0) + 1);
  }

  // Group by normalized name
  const nameGroups = new Map<string, typeof profiles>();
  for (const p of profiles) {
    const key = `${(p.first_name ?? "").toLowerCase().trim()}:${(p.last_name ?? "").toLowerCase().trim()}`;
    if (!key || key === ":") continue;
    if (key === "new:user") continue; // Skip orphans — handled in Orphans tab
    const group = nameGroups.get(key) ?? [];
    group.push(p);
    nameGroups.set(key, group);
  }

  const duplicates: DuplicateGroup[] = [];

  for (const [, group] of nameGroups) {
    if (group.length < 2) continue;

    // Check if this pair is dismissed
    const pairKey = group.map((p) => p.id).sort().join(":");
    if (dismissedSet.has(pairKey)) continue;

    duplicates.push({
      confidence: "high",
      profiles: group.map((p) => ({
        id: p.id,
        firstName: p.first_name ?? "",
        lastName: p.last_name ?? "",
        email: p.email ?? "",
        role: p.role ?? "",
        status: p.status ?? "",
        provider: authMap.get(p.id)?.provider ?? null,
        lastSignIn: authMap.get(p.id)?.lastSignIn ?? null,
        createdAt: p.created_at ?? "",
        applicationCount: appCountMap.get(p.id) ?? 0,
        campYearCount: campYearCountMap.get(p.id) ?? 0,
        shiftSignupCount: 0, // TODO: add if shift_signups table exists
      })),
    });
  }

  return duplicates;
}

// ── Needs Attention ────────────────────────────────────

export interface NeedsAttentionProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  status: string;
  provider: string | null;
  lastSignIn: string | null;
  createdAt: string;
  reason: string;
}

export async function getNeedsAttention() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") throw new Error("Admin access required");

  // Profiles that are registered but have role=admin or role=member
  // OR profiles with "New User" name that have signed in
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, first_name, last_name, email, role, status, created_at")
    .neq("is_test_account", true)
    .eq("status", "registered")
    .order("created_at", { ascending: false });

  if (!profiles) return [];

  const profileIds = profiles.map((p) => p.id);
  const { data: authData } = await supabase.rpc("get_auth_metadata", { user_ids: profileIds });
  const authMap = new Map<string, { provider: string | null; lastSignIn: string | null }>();
  for (const a of authData ?? []) {
    authMap.set(a.id, { provider: a.provider, lastSignIn: a.last_sign_in_at });
  }

  const results: NeedsAttentionProfile[] = [];
  for (const p of profiles) {
    const auth = authMap.get(p.id);
    const isNewUser = p.first_name === "New" && p.last_name === "User";
    const hasSignedIn = !!auth?.lastSignIn;

    let reason = "";
    if (p.role === "admin" && p.status === "registered") {
      reason = "Admin with registered status — cannot access dashboard";
    } else if (p.role === "member" && p.status === "registered") {
      reason = "Member with registered status — needs promotion";
    } else if (isNewUser && hasSignedIn) {
      reason = "Signed in but name never updated from default";
    } else {
      continue; // Skip applicants that are just normal new applicants
    }

    results.push({
      id: p.id,
      firstName: p.first_name ?? "",
      lastName: p.last_name ?? "",
      email: p.email ?? "",
      role: p.role ?? "",
      status: p.status ?? "",
      provider: auth?.provider ?? null,
      lastSignIn: auth?.lastSignIn ?? null,
      createdAt: p.created_at ?? "",
      reason,
    });
  }

  return results;
}

// ── Orphans ────────────────────────────────────────────

export interface OrphanProfile {
  id: string;
  email: string;
  provider: string | null;
  createdAt: string;
}

export async function getOrphans() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") throw new Error("Admin access required");

  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, email, created_at")
    .eq("first_name", "New")
    .eq("last_name", "User")
    .neq("is_test_account", true)
    .order("created_at", { ascending: false });

  if (!profiles) return [];

  const profileIds = profiles.map((p) => p.id);
  const { data: authData } = await supabase.rpc("get_auth_metadata", { user_ids: profileIds });
  const authMap = new Map<string, { provider: string | null; lastSignIn: string | null }>();
  for (const a of authData ?? []) {
    authMap.set(a.id, { provider: a.provider, lastSignIn: a.last_sign_in_at });
  }

  // Only include profiles that have never signed in
  return profiles
    .filter((p) => !authMap.get(p.id)?.lastSignIn)
    .map((p) => ({
      id: p.id,
      email: p.email ?? "",
      provider: authMap.get(p.id)?.provider ?? null,
      createdAt: p.created_at ?? "",
    }));
}

// ── Promote to Active ──────────────────────────────────

export async function promoteToActive(profileIds: string[]) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      const currentYear = new Date().getFullYear();

      for (const profileId of profileIds) {
        // Get current profile
        const { data: p } = await supabase
          .from("profiles")
          .select("id, role, status, email, first_name, last_name")
          .eq("id", profileId)
          .single();
        if (!p) continue;

        // Update status to active, upgrade role if applicant
        const updates: Record<string, unknown> = { status: "active" };
        if (p.role === "applicant") {
          updates.role = "member";
        }

        const result = await supabase.from("profiles").update(updates as never).eq("id", profileId);
        unwrapMutation(result);

        // Upsert camp year record
        await supabase.from("member_camp_years").upsert(
          { user_id: profileId, year: currentYear },
          { onConflict: "user_id,year" },
        );

        // If draft application exists, mark as approved
        await supabase
          .from("applications")
          .update({ status: "approved" } as never)
          .eq("user_id", profileId)
          .eq("status", "draft");

        logInfo(`Admin ${user.id} promoted profile ${profileId} to active`, {
          action: "promoteToActive",
        });
      }

      invalidate.adminProfiles();
      invalidate.adminAccounts();
      invalidate.adminApplications();
    },
    { action: "promoteToActive" },
  );
}

// ── Dismiss Duplicate ──────────────────────────────────

export async function dismissDuplicate(profileIdA: string, profileIdB: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      const [idA, idB] = [profileIdA, profileIdB].sort();

      await supabase.from("dismissed_duplicates").insert({
        profile_id_a: idA,
        profile_id_b: idB,
        dismissed_by: user.id,
      });

      invalidate.adminAccounts();
    },
    { action: "dismissDuplicate" },
  );
}

// ── Delete Profile ─────────────────────────────────────

export async function deleteProfiles(profileIds: string[]) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      for (const profileId of profileIds) {
        const { error } = await supabase.auth.admin.deleteUser(profileId);
        if (error) {
          logError(error, { action: "deleteProfiles", extra: { profileId } });
          throw error;
        }
        logInfo(`Admin ${user.id} deleted profile ${profileId}`, { action: "deleteProfiles" });
      }

      invalidate.adminProfiles();
      invalidate.adminAccounts();
    },
    { action: "deleteProfiles" },
  );
}

// ── Merge Accounts ─────────────────────────────────────

export async function mergeAccounts(primaryId: string, duplicateId: string) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // 1. Get both users
      const { data: primaryUser } = await supabase.auth.admin.getUserById(primaryId);
      const { data: duplicateUser } = await supabase.auth.admin.getUserById(duplicateId);
      if (!primaryUser?.user || !duplicateUser?.user) {
        throw new Error("One or both users not found");
      }

      const duplicateEmail = duplicateUser.user.email ?? "";
      const duplicateProvider =
        duplicateUser.user.app_metadata?.provider ?? "email";

      // 2. Transfer auth identities from duplicate to primary via SQL
      // This moves OAuth identities so the primary can sign in with both emails
      const { error: transferError } = await supabase.rpc("transfer_auth_identities", {
        source_user_id: duplicateId,
        target_user_id: primaryId,
      });
      if (transferError) {
        logError(transferError, { action: "mergeAccounts.transferIdentities" });
        throw new Error(`Failed to transfer identities: ${transferError.message}`);
      }

      // 3. Delete duplicate's draft applications
      await supabase
        .from("applications")
        .delete()
        .eq("user_id", duplicateId)
        .eq("status", "draft");

      // 4. Delete duplicate auth user (cascades to profile)
      const { error: deleteError } = await supabase.auth.admin.deleteUser(duplicateId);
      if (deleteError) {
        logError(deleteError, { action: "mergeAccounts.deleteUser" });
        throw new Error(`Failed to delete duplicate user: ${deleteError.message}`);
      }

      // 5. Log the merge
      await supabase.from("account_merge_logs").insert({
        primary_profile_id: primaryId,
        merged_profile_email: duplicateEmail,
        merged_auth_provider: duplicateProvider,
        merged_by: user.id,
        details: {
          duplicate_id: duplicateId,
          primary_email: primaryUser.user.email,
          identities_transferred: true,
        },
      });

      logInfo(`Admin ${user.id} merged ${duplicateId} into ${primaryId}`, {
        action: "mergeAccounts",
      });

      invalidate.adminProfiles();
      invalidate.adminAccounts();
      invalidate.adminApplications();
    },
    { action: "mergeAccounts" },
  );
}
```

**Step 2: Commit**

```bash
git add src/app/\(portal\)/admin/accounts/actions.ts
git commit -m "feat(accounts): add server actions for duplicates, promote, merge, delete"
```

---

## Task 5: Database Function — Auth Metadata + Identity Transfer

**Files:**
- Create: `supabase/migrations/00194_account_management_functions.sql`

**Step 1: Write the migration with two SQL functions**

```sql
-- Function to get auth metadata (provider, last_sign_in) for a list of user IDs
-- Used by the accounts page to show provider info without exposing auth schema to client
CREATE OR REPLACE FUNCTION get_auth_metadata(user_ids uuid[])
RETURNS TABLE (
  id uuid,
  provider text,
  last_sign_in_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    u.id,
    u.raw_app_meta_data->>'provider' AS provider,
    u.last_sign_in_at
  FROM auth.users u
  WHERE u.id = ANY(user_ids);
$$;

-- Function to transfer auth identities from one user to another
-- Used during account merge to move OAuth identities to the primary account
CREATE OR REPLACE FUNCTION transfer_auth_identities(
  source_user_id uuid,
  target_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Move all identities from source to target
  UPDATE auth.identities
  SET user_id = target_user_id
  WHERE user_id = source_user_id;

  -- Update the target user's raw_app_meta_data to include all providers
  UPDATE auth.users
  SET raw_app_meta_data = jsonb_set(
    raw_app_meta_data,
    '{providers}',
    (
      SELECT jsonb_agg(DISTINCT provider)
      FROM auth.identities
      WHERE user_id = target_user_id
    )
  )
  WHERE id = target_user_id;
END;
$$;

-- Only service role can call these functions
REVOKE ALL ON FUNCTION get_auth_metadata(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_auth_metadata(uuid[]) TO service_role;

REVOKE ALL ON FUNCTION transfer_auth_identities(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION transfer_auth_identities(uuid, uuid) TO service_role;
```

**Step 2: Apply migration locally**

Run: `supabase db push --local`
Expected: Functions created successfully

**Step 3: Regenerate types**

Run: `pnpm db:types` (only types needed — no schema changes for functions)

**Step 4: Commit**

```bash
git add supabase/migrations/00194_account_management_functions.sql src/types/database.ts
git commit -m "feat(db): add auth metadata and identity transfer SQL functions"
```

---

## Task 6: Accounts Page — Layout and Tabs

**Files:**
- Create: `src/app/(portal)/admin/accounts/page.tsx`
- Create: `src/app/(portal)/admin/accounts/accounts-tabs.tsx`

**Step 1: Create the page (Server Component)**

Create `src/app/(portal)/admin/accounts/page.tsx`:

```tsx
import { AccountsTabs } from "./accounts-tabs";
import { detectDuplicates, getNeedsAttention, getOrphans } from "./actions";

export default async function AccountsPage() {
  const [duplicates, needsAttention, orphans] = await Promise.all([
    detectDuplicates(),
    getNeedsAttention(),
    getOrphans(),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Account Management</h1>
        <p className="text-base-content/60 text-sm">
          Resolve duplicates, link accounts, and manage profile status
        </p>
      </div>

      <AccountsTabs
        duplicates={duplicates}
        needsAttention={needsAttention}
        orphans={orphans}
      />
    </div>
  );
}
```

**Step 2: Create the tabs component (Client Component)**

Create `src/app/(portal)/admin/accounts/accounts-tabs.tsx`:

```tsx
"use client";

import { useState } from "react";

import type { DuplicateGroup, NeedsAttentionProfile, OrphanProfile } from "./actions";
import { DuplicatesTab } from "./duplicates-tab";
import { NeedsAttentionTab } from "./needs-attention-tab";
import { OrphansTab } from "./orphans-tab";

type Tab = "duplicates" | "attention" | "orphans";

interface AccountsTabsProps {
  duplicates: DuplicateGroup[];
  needsAttention: NeedsAttentionProfile[];
  orphans: OrphanProfile[];
}

export function AccountsTabs({ duplicates, needsAttention, orphans }: AccountsTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("duplicates");

  return (
    <div>
      <div role="tablist" className="tabs tabs-bordered">
        <button
          type="button"
          role="tab"
          className={`tab ${activeTab === "duplicates" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("duplicates")}
        >
          Duplicates
          {duplicates.length > 0 && (
            <span className="badge badge-error badge-sm ml-2">{duplicates.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={`tab ${activeTab === "attention" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("attention")}
        >
          Needs Attention
          {needsAttention.length > 0 && (
            <span className="badge badge-warning badge-sm ml-2">{needsAttention.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={`tab ${activeTab === "orphans" ? "tab-active" : ""}`}
          onClick={() => setActiveTab("orphans")}
        >
          Orphans
          {orphans.length > 0 && (
            <span className="badge badge-ghost badge-sm ml-2">{orphans.length}</span>
          )}
        </button>
      </div>

      <div className="mt-4">
        {activeTab === "duplicates" && <DuplicatesTab groups={duplicates} />}
        {activeTab === "attention" && <NeedsAttentionTab profiles={needsAttention} />}
        {activeTab === "orphans" && <OrphansTab profiles={orphans} />}
      </div>
    </div>
  );
}
```

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/accounts/
git commit -m "feat(accounts): add page layout with tabs skeleton"
```

---

## Task 7: Duplicates Tab + Merge Wizard

**Files:**
- Create: `src/app/(portal)/admin/accounts/duplicates-tab.tsx`
- Create: `src/app/(portal)/admin/accounts/merge-wizard.tsx`

**Step 1: Create the Duplicates tab**

Create `src/app/(portal)/admin/accounts/duplicates-tab.tsx`:

```tsx
"use client";

import { useRef, useState, useTransition } from "react";

import type { AccountProfile, DuplicateGroup } from "./actions";
import { dismissDuplicate } from "./actions";
import { MergeWizard } from "./merge-wizard";

const ROLE_COLORS: Record<string, string> = {
  admin: "badge-primary",
  member: "badge-secondary",
  applicant: "badge-ghost",
};

const STATUS_COLORS: Record<string, string> = {
  active: "badge-success",
  approved: "badge-info",
  registered: "badge-warning",
  inactive: "badge-ghost",
};

function ProfileCard({ profile }: { profile: AccountProfile }) {
  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-4 space-y-2">
      <div className="font-semibold">
        {profile.firstName} {profile.lastName}
      </div>
      <div className="text-sm text-base-content/60">{profile.email}</div>
      <div className="flex flex-wrap gap-1">
        <span className={`badge badge-sm ${STATUS_COLORS[profile.status] ?? ""}`}>
          {profile.status}
        </span>
        <span className={`badge badge-sm ${ROLE_COLORS[profile.role] ?? ""}`}>
          {profile.role}
        </span>
      </div>
      <div className="text-xs text-base-content/50 space-y-1">
        <div>Provider: {profile.provider ?? "email"}</div>
        <div>Last sign-in: {profile.lastSignIn ? new Date(profile.lastSignIn).toLocaleDateString() : "Never"}</div>
        <div>Created: {new Date(profile.createdAt).toLocaleDateString()}</div>
        {profile.campYearCount > 0 && <div>Camp years: {profile.campYearCount}</div>}
        {profile.applicationCount > 0 && <div>Applications: {profile.applicationCount}</div>}
      </div>
    </div>
  );
}

interface DuplicatesTabProps {
  groups: DuplicateGroup[];
}

export function DuplicatesTab({ groups }: DuplicatesTabProps) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [mergeTarget, setMergeTarget] = useState<DuplicateGroup | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleGroups = groups.filter(
    (g) => !dismissed.has(g.profiles.map((p) => p.id).sort().join(":")),
  );

  function handleDismiss(group: DuplicateGroup) {
    const ids = group.profiles.map((p) => p.id);
    const key = ids.sort().join(":");

    startTransition(async () => {
      await dismissDuplicate(ids[0], ids[1]);
      setDismissed((prev) => new Set([...prev, key]));
    });
  }

  if (visibleGroups.length === 0) {
    return (
      <div className="text-center py-12 text-base-content/50">
        No duplicate accounts detected
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {visibleGroups.map((group) => {
        const key = group.profiles.map((p) => p.id).sort().join(":");
        return (
          <div key={key} className="rounded-lg border border-base-300 bg-base-200/50 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span
                className={`badge badge-sm ${group.confidence === "high" ? "badge-error" : "badge-warning"}`}
              >
                {group.confidence} confidence
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {group.profiles.map((profile) => (
                <ProfileCard key={profile.id} profile={profile} />
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isPending}
                onClick={() => handleDismiss(group)}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setMergeTarget(group)}
              >
                Merge Accounts
              </button>
            </div>
          </div>
        );
      })}

      {mergeTarget && (
        <MergeWizard group={mergeTarget} onClose={() => setMergeTarget(null)} />
      )}
    </div>
  );
}
```

**Step 2: Create the Merge Wizard modal**

Create `src/app/(portal)/admin/accounts/merge-wizard.tsx`:

```tsx
"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { X } from "lucide-react";

import type { AccountProfile, DuplicateGroup } from "./actions";
import { mergeAccounts } from "./actions";

type Step = 1 | 2 | 3;

interface MergeWizardProps {
  group: DuplicateGroup;
  onClose: () => void;
}

function recommendPrimary(profiles: AccountProfile[]): string {
  // Prefer active status, then most data, then earliest created
  const scored = profiles.map((p) => ({
    id: p.id,
    score:
      (p.status === "active" ? 100 : 0) +
      (p.role === "admin" ? 50 : p.role === "member" ? 25 : 0) +
      p.campYearCount * 10 +
      p.applicationCount * 5,
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0].id;
}

export function MergeWizard({ group, onClose }: MergeWizardProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [primaryId, setPrimaryId] = useState(() => recommendPrimary(group.profiles));
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{ success: boolean; error?: string } | null>(null);

  const primary = group.profiles.find((p) => p.id === primaryId)!;
  const duplicate = group.profiles.find((p) => p.id !== primaryId)!;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  function handleClose() {
    dialogRef.current?.close();
    onClose();
    if (result?.success) {
      router.refresh();
    }
  }

  function handleConfirm() {
    startTransition(async () => {
      const res = await mergeAccounts(primaryId, duplicate.id);
      if (res?.error) {
        setResult({ success: false, error: res.error });
      } else {
        setResult({ success: true });
        setStep(3);
      }
    });
  }

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box max-w-2xl">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">
            {step === 1 && "Step 1 of 3: Choose Primary Account"}
            {step === 2 && "Step 2 of 3: Review Merge Plan"}
            {step === 3 && "Step 3 of 3: Merge Complete"}
          </h3>
          <button type="button" onClick={handleClose} className="btn btn-ghost btn-sm btn-square">
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === 1 && (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-base-content/60">
              The primary account keeps its profile data, history, and relationships.
              Auth identities from the other account will be transferred to it.
            </p>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {group.profiles.map((profile) => (
                <label
                  key={profile.id}
                  className={`cursor-pointer rounded-lg border-2 p-4 space-y-2 transition-colors ${
                    primaryId === profile.id ? "border-primary bg-primary/5" : "border-base-300"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="primary"
                      className="radio radio-primary radio-sm"
                      checked={primaryId === profile.id}
                      onChange={() => setPrimaryId(profile.id)}
                    />
                    <span className="font-semibold text-sm">
                      {primaryId === profile.id ? "PRIMARY" : "MERGE INTO"}
                    </span>
                  </div>
                  <div className="font-semibold">{profile.firstName} {profile.lastName}</div>
                  <div className="text-sm text-base-content/60">{profile.email}</div>
                  <div className="text-xs text-base-content/50">
                    {profile.status}/{profile.role} | {profile.provider ?? "email"} |
                    Camp years: {profile.campYearCount}
                  </div>
                </label>
              ))}
            </div>

            {primaryId === recommendPrimary(group.profiles) && (
              <div className="text-sm text-info">
                Recommended: {primary.email} (has more data)
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={handleClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>
                Next
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2 text-sm">
              <div><strong>Primary (kept):</strong> {primary.email}</div>
              <div><strong>Merged (deleted):</strong> {duplicate.email}</div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-success">
                <span>&#10003;</span>
                Transfer {duplicate.provider ?? "email"} identity to primary account
              </div>
              <div className="flex items-center gap-2 text-sm text-success">
                <span>&#10003;</span>
                {primary.firstName} can sign in with either email after merge
              </div>
              <div className="flex items-center gap-2 text-sm text-success">
                <span>&#10003;</span>
                Delete duplicate profile and auth user
              </div>
              {duplicate.applicationCount > 0 && (
                <div className="flex items-center gap-2 text-sm text-success">
                  <span>&#10003;</span>
                  Delete {duplicate.applicationCount} draft application(s) from duplicate
                </div>
              )}
            </div>

            <div role="alert" className="alert alert-warning">
              <span>This action cannot be undone.</span>
            </div>

            {result?.error && (
              <div role="alert" className="alert alert-error">
                <span>{result.error}</span>
              </div>
            )}

            <div className="modal-action">
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}>
                Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isPending}
                onClick={handleConfirm}
              >
                {isPending ? <span className="loading loading-spinner loading-sm" /> : "Confirm Merge"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="mt-4 space-y-4">
            <div role="alert" className="alert alert-success">
              <span>Merge completed successfully</span>
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2 text-success">
                <span>&#10003;</span> Auth identity transferred
              </div>
              <div className="flex items-center gap-2 text-success">
                <span>&#10003;</span> Duplicate profile deleted
              </div>
            </div>

            <div className="text-sm text-base-content/60">
              <strong>{primary.firstName} {primary.lastName}</strong> can now sign in with:
              <ul className="list-disc list-inside mt-1">
                <li>{primary.email} ({primary.provider ?? "email"})</li>
                <li>{duplicate.email} ({duplicate.provider ?? "email"})</li>
              </ul>
            </div>

            <div className="modal-action">
              <button type="button" className="btn btn-primary" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>close</button>
      </form>
    </dialog>
  );
}
```

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/accounts/duplicates-tab.tsx src/app/\(portal\)/admin/accounts/merge-wizard.tsx
git commit -m "feat(accounts): add duplicates tab with merge wizard"
```

---

## Task 8: Needs Attention Tab + Promote Dialog

**Files:**
- Create: `src/app/(portal)/admin/accounts/needs-attention-tab.tsx`
- Create: `src/app/(portal)/admin/accounts/promote-dialog.tsx`

**Step 1: Create the Needs Attention tab**

Create `src/app/(portal)/admin/accounts/needs-attention-tab.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { NeedsAttentionProfile } from "./actions";
import { deleteProfiles } from "./actions";
import { PromoteDialog } from "./promote-dialog";

interface NeedsAttentionTabProps {
  profiles: NeedsAttentionProfile[];
}

export function NeedsAttentionTab({ profiles }: NeedsAttentionTabProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [promoteTargets, setPromoteTargets] = useState<NeedsAttentionProfile[] | null>(null);
  const [isPending, startTransition] = useTransition();

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === profiles.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(profiles.map((p) => p.id)));
    }
  }

  function handleBulkPromote() {
    const targets = profiles.filter((p) => selected.has(p.id));
    setPromoteTargets(targets);
  }

  function handleBulkDelete() {
    if (!confirm(`Delete ${selected.size} profile(s)? This cannot be undone.`)) return;
    startTransition(async () => {
      await deleteProfiles([...selected]);
      setSelected(new Set());
      router.refresh();
    });
  }

  if (profiles.length === 0) {
    return (
      <div className="text-center py-12 text-base-content/50">
        No profiles need attention
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={handleBulkPromote}>
            Bulk Promote
          </button>
          <button
            type="button"
            className="btn btn-error btn-outline btn-sm"
            disabled={isPending}
            onClick={handleBulkDelete}
          >
            Delete
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selected.size === profiles.length}
                  onChange={toggleAll}
                />
              </th>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Provider</th>
              <th>Reason</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id} className="hover">
                <td>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selected.has(p.id)}
                    onChange={() => toggleSelect(p.id)}
                  />
                </td>
                <td className="font-medium">{p.firstName} {p.lastName}</td>
                <td className="text-sm">{p.email}</td>
                <td><span className="badge badge-sm">{p.role}</span></td>
                <td><span className="badge badge-warning badge-sm">{p.status}</span></td>
                <td className="text-xs">{p.provider ?? "email"}</td>
                <td className="text-xs text-base-content/60 max-w-xs">{p.reason}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => setPromoteTargets([p])}
                  >
                    Promote
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {promoteTargets && (
        <PromoteDialog
          profiles={promoteTargets}
          onClose={() => {
            setPromoteTargets(null);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}
```

**Step 2: Create the Promote dialog**

Create `src/app/(portal)/admin/accounts/promote-dialog.tsx`:

```tsx
"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

import { X } from "lucide-react";

import type { NeedsAttentionProfile } from "./actions";
import { promoteToActive } from "./actions";

interface PromoteDialogProps {
  profiles: NeedsAttentionProfile[];
  onClose: () => void;
}

export function PromoteDialog({ profiles, onClose }: PromoteDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  function handleClose() {
    dialogRef.current?.close();
    onClose();
  }

  function handlePromote() {
    startTransition(async () => {
      const result = await promoteToActive(profiles.map((p) => p.id));
      if (result?.error) {
        alert(`Error: ${result.error}`);
        return;
      }
      handleClose();
      router.refresh();
    });
  }

  const isBulk = profiles.length > 1;

  return (
    <dialog ref={dialogRef} className="modal">
      <div className="modal-box">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-lg">
            {isBulk ? `Promote ${profiles.length} Profiles to Active` : "Promote to Active Member"}
          </h3>
          <button type="button" onClick={handleClose} className="btn btn-ghost btn-sm btn-square">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {profiles.map((p) => (
            <div key={p.id} className="text-sm">
              <strong>{p.firstName} {p.lastName}</strong> ({p.email})
              <span className="text-base-content/50 ml-2">
                {p.role === "applicant" ? "applicant -> member" : `stays ${p.role}`}
              </span>
            </div>
          ))}

          <div className="mt-4 space-y-1 text-sm">
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span> Set status to "active"
            </div>
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span> {isBulk ? "Set role to member (unless admin)" : profiles[0].role === "applicant" ? 'Set role to "member"' : `Keep role "${profiles[0].role}"`}
            </div>
            <div className="flex items-center gap-2 text-success">
              <span>&#10003;</span> Create camp year record ({new Date().getFullYear()})
            </div>
          </div>
        </div>

        <div className="modal-action">
          <button type="button" className="btn btn-ghost" onClick={handleClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isPending}
            onClick={handlePromote}
          >
            {isPending ? <span className="loading loading-spinner loading-sm" /> : isBulk ? "Promote All" : "Promote"}
          </button>
        </div>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit" onClick={handleClose}>close</button>
      </form>
    </dialog>
  );
}
```

**Step 3: Commit**

```bash
git add src/app/\(portal\)/admin/accounts/needs-attention-tab.tsx src/app/\(portal\)/admin/accounts/promote-dialog.tsx
git commit -m "feat(accounts): add needs attention tab with promote dialog"
```

---

## Task 9: Orphans Tab

**Files:**
- Create: `src/app/(portal)/admin/accounts/orphans-tab.tsx`

**Step 1: Create the Orphans tab**

Create `src/app/(portal)/admin/accounts/orphans-tab.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { OrphanProfile } from "./actions";
import { deleteProfiles } from "./actions";

interface OrphansTabProps {
  profiles: OrphanProfile[];
}

export function OrphansTab({ profiles }: OrphansTabProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isPending, startTransition] = useTransition();

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selected.size === profiles.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(profiles.map((p) => p.id)));
    }
  }

  function handleBulkDelete() {
    if (!confirm(`Delete ${selected.size} orphan profile(s)? This cannot be undone.`)) return;
    startTransition(async () => {
      await deleteProfiles([...selected]);
      setSelected(new Set());
      router.refresh();
    });
  }

  if (profiles.length === 0) {
    return (
      <div className="text-center py-12 text-base-content/50">
        No orphaned profiles found
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {selected.size > 0 && (
        <div className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
          <span className="text-sm font-medium">{selected.size} selected</span>
          <button
            type="button"
            className="btn btn-error btn-outline btn-sm"
            disabled={isPending}
            onClick={handleBulkDelete}
          >
            {isPending ? <span className="loading loading-spinner loading-sm" /> : "Delete Selected"}
          </button>
        </div>
      )}

      <p className="text-sm text-base-content/60">
        These are seeded profiles with default "New User" name that have never signed in.
        They can be safely deleted or re-invited.
      </p>

      <div className="overflow-x-auto">
        <table className="table table-sm">
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={selected.size === profiles.length}
                  onChange={toggleAll}
                />
              </th>
              <th>Email</th>
              <th>Provider</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id} className="hover">
                <td>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={selected.has(p.id)}
                    onChange={() => toggleSelect(p.id)}
                  />
                </td>
                <td className="text-sm">{p.email}</td>
                <td className="text-xs">{p.provider ?? "email"}</td>
                <td className="text-xs">{new Date(p.createdAt).toLocaleDateString()}</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-error btn-outline btn-xs"
                    disabled={isPending}
                    onClick={() => {
                      if (!confirm(`Delete ${p.email}?`)) return;
                      startTransition(async () => {
                        await deleteProfiles([p.id]);
                        router.refresh();
                      });
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
```

**Step 2: Commit**

```bash
git add src/app/\(portal\)/admin/accounts/orphans-tab.tsx
git commit -m "feat(accounts): add orphans tab with bulk delete"
```

---

## Task 10: Build Verification + Lint

**Step 1: Run Biome lint**

Run: `npx biome check --write src/app/\(portal\)/admin/accounts/ src/lib/cache/invalidate.ts src/components/admin-nav.tsx`
Expected: All files formatted and lint-clean

**Step 2: Run TypeScript build**

Run: `pnpm run build`
Expected: Build succeeds with no type errors

**Step 3: Fix any issues found**

Address any type errors, missing imports, or lint issues.

**Step 4: Commit fixes if needed**

```bash
git add -A
git commit -m "fix: address lint and type errors from accounts page"
```

---

## Task 11: Manual Testing Checklist

Test on local dev (`pnpm dev`):

1. **Sidebar:** "Accounts" link appears between "Members" and "Member Tags"
2. **Members page:** No longer shows `registered` or `applicant` profiles
3. **Accounts page loads:** Three tabs visible with badge counts
4. **Duplicates tab:** Shows Logan Sato (or similar) as high-confidence match
5. **Dismiss:** Clicking dismiss hides the pair, refreshing keeps it hidden
6. **Merge wizard Step 1:** Both profiles shown, primary auto-recommended
7. **Merge wizard Step 2:** Review shows what will happen
8. **Merge wizard Step 3:** Confirm merge, success message shows
9. **Needs Attention tab:** Shows Paul (admin/registered) with "Promote" button
10. **Promote dialog:** Confirm promotes to active, page refreshes
11. **Bulk promote:** Select multiple, bulk promote works
12. **Orphans tab:** Shows "New User" profiles, delete works
13. **Bulk delete:** Select multiple orphans, bulk delete works

---

## Summary

| Task | Description | Files |
|------|-------------|-------|
| 1 | DB migration — audit tables | `supabase/migrations/00193_*` |
| 2 | Cache invalidation + sidebar nav | `invalidate.ts`, `admin-nav.tsx` |
| 3 | Members page filter simplification | `route.ts`, `members-table.tsx` |
| 4 | Server actions (detect, promote, merge, delete) | `accounts/actions.ts` |
| 5 | DB functions — auth metadata + identity transfer | `supabase/migrations/00194_*` |
| 6 | Page layout + tabs | `accounts/page.tsx`, `accounts-tabs.tsx` |
| 7 | Duplicates tab + merge wizard | `duplicates-tab.tsx`, `merge-wizard.tsx` |
| 8 | Needs Attention tab + promote dialog | `needs-attention-tab.tsx`, `promote-dialog.tsx` |
| 9 | Orphans tab | `orphans-tab.tsx` |
| 10 | Build verification + lint | All files |
| 11 | Manual testing | N/A |
