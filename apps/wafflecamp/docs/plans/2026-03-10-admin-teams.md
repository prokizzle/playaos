# Admin Teams Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the free-text `admin_title` field with a structured one-to-many relationship to named admin teams, surfaced in Settings → Teams, admin profiles (dropdown), and the camp directory ("Waffle Council" section grouped by team).

**Architecture:** Add `lead_user_id` FK to `admin_teams` and `admin_team_id` FK to `profiles`. Drop the old `admin_team_members` join table and `admin_title` column. Rewrite three UI surfaces: Settings/Teams page, profile basic-info section, and the directory. Both FKs are nullable — no circular insert problem.

**Tech Stack:** Next.js 15 Server Components, Supabase service client, DaisyUI, TanStack Form, `withErrorHandling()`, `invalidate.*` from `@/lib/cache`.

**Design reference:** `docs/plans/2026-03-10-admin-teams-design.md`

---

### Task 1: Database Migration 00202

**Files:**
- Create: `supabase/migrations/00202_admin_teams_v2.sql`

**Step 1: Write the migration**

```sql
-- Migration: Restructure admin teams — FK on profiles, lead on teams, drop join table

-- 1. Add lead to admin_teams
ALTER TABLE admin_teams
  ADD COLUMN lead_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- 2. Add team FK to profiles
ALTER TABLE profiles
  ADD COLUMN admin_team_id UUID REFERENCES admin_teams(id) ON DELETE SET NULL;

-- 3. Drop admin_title column
ALTER TABLE profiles
  DROP COLUMN IF EXISTS admin_title;

-- 4. Drop the old join table (cascades its own RLS policies + indexes)
DROP TABLE IF EXISTS admin_team_members;

-- 5. Index the new FK for fast lookups
CREATE INDEX idx_profiles_admin_team_id ON profiles(admin_team_id);
CREATE INDEX idx_admin_teams_lead_user_id ON admin_teams(lead_user_id);
```

**Step 2: Apply locally**

```bash
supabase db push --local
```

Expected: Success, no errors.

**Step 3: Commit**

```bash
git add supabase/migrations/00202_admin_teams_v2.sql
git commit -m "feat(db): admin teams v2 — FK on profiles, lead_user_id on teams, drop join table"
```

---

### Task 2: Regenerate Drizzle Types

**Files:**
- Modify: `src/types/database.types.ts` (generated)
- Modify: `src/lib/drizzle/schema.ts` (generated)

This is a mandatory step whenever the schema changes. The generated types drive TypeScript across the whole codebase.

**Step 1: Regenerate types**

```bash
pnpm db:types
pnpm db:pull
```

**Step 2: Apply post-pull fixes** (per CLAUDE.md and `.claude/skills/db-regen/SKILL.md`)

After `db:pull`, check the generated files and apply these fixes if needed:
1. Replace `unknown("search_vector")` with `tsvector("search_vector")`, remove tsvector TODO comment
2. `.default(')` → `.default('')` (malformed default string)
3. Keep auth stub with `foreignColumns: [usersInAuth.id]`
4. Strip `usersInAuth` from `relations.ts`

Run:
```bash
npx biome check --write src/types/ src/lib/drizzle/
```

**Step 3: Build check**

```bash
pnpm run build 2>&1 | head -40
```

Expected: No TypeScript errors about `admin_title`, `admin_team_members`, or missing columns.

**Step 4: Commit**

```bash
git add src/types/database.types.ts src/lib/drizzle/schema.ts src/lib/drizzle/relations.ts
git commit -m "chore: regenerate types after admin_teams v2 migration"
```

---

### Task 3: Add Cache Invalidators

**Files:**
- Modify: `src/lib/cache/invalidate.ts`

The directory also needs revalidation on team changes, since team assignments show in `Waffle Council`.

**Step 1: Read current invalidate.ts**

Check if `settingsTeams` and `memberDirectory` already exist. Current file has `settingsTeams` already (used by existing teams actions). We need to ensure it also revalidates the directory.

**Step 2: Update invalidate.ts**

Find `settingsTeams` (around line 80+) and update it to also revalidate the directory:

```typescript
settingsTeams: () => {
  revalidatePath("/admin/settings/teams");
  revalidatePath("/member/directory");
},
```

If `settingsTeams` doesn't exist, add it before the closing `}` of the `invalidate` object.

Also confirm `adminProfiles` includes `revalidatePath("/member/directory")` — if not, add it since profile team assignment should refresh the directory.

**Step 3: Lint**

```bash
npx biome check --write src/lib/cache/invalidate.ts
```

**Step 4: Commit**

```bash
git add src/lib/cache/invalidate.ts
git commit -m "feat(cache): invalidate directory on team/profile mutations"
```

---

### Task 4: Rewrite Settings Teams Server Actions

**Files:**
- Modify: `src/app/(portal)/admin/settings/teams/actions.ts`

The current actions use `admin_team_members` join table. Rewrite them to use the new schema: `profiles.admin_team_id` FK and `admin_teams.lead_user_id`.

**Step 1: Write failing tests**

Create `src/app/(portal)/admin/settings/teams/actions.test.ts`:

```typescript
import { describe, expect, it, vi } from "vitest";

// We test the exported action signatures exist — server action internals are tested via E2E.
// This file guards against accidental deletion/rename of the expected exports.

it("exports createTeam", async () => {
  const mod = await import("./actions");
  expect(typeof mod.createTeam).toBe("function");
});

it("exports updateTeam", async () => {
  const mod = await import("./actions");
  expect(typeof mod.updateTeam).toBe("function");
});

it("exports deleteTeam", async () => {
  const mod = await import("./actions");
  expect(typeof mod.deleteTeam).toBe("function");
});

it("exports assignAdminToTeam", async () => {
  const mod = await import("./actions");
  expect(typeof mod.assignAdminToTeam).toBe("function");
});

it("exports removeAdminFromTeam", async () => {
  const mod = await import("./actions");
  expect(typeof mod.removeAdminFromTeam).toBe("function");
});

it("exports setTeamLead", async () => {
  const mod = await import("./actions");
  expect(typeof mod.setTeamLead).toBe("function");
});
```

**Step 2: Run tests — expect FAIL** (functions don't exist yet)

```bash
pnpm test -- actions.test
```

Expected: FAIL — `assignAdminToTeam`, `removeAdminFromTeam`, `setTeamLead` not found.

**Step 3: Rewrite actions.ts**

Replace the entire file content:

```typescript
"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export async function createTeam(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;
      const year = Number(formData.get("year"));

      const { error } = await supabase.from("admin_teams").insert({ name, description, year });
      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "createTeam" },
  );
}

export async function updateTeam(teamId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const name = formData.get("name") as string;
      const description = (formData.get("description") as string) || null;

      const { error } = await supabase
        .from("admin_teams")
        .update({ name, description })
        .eq("id", teamId);
      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "updateTeam" },
  );
}

export async function deleteTeam(teamId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      // NULLs admin_team_id on profiles via ON DELETE SET NULL cascade
      const { error } = await supabase.from("admin_teams").delete().eq("id", teamId);
      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "deleteTeam" },
  );
}

/** Assign an admin to a team. If they're on another team, this overwrites it. */
export async function assignAdminToTeam(adminId: string, teamId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase
        .from("profiles")
        .update({ admin_team_id: teamId })
        .eq("id", adminId);
      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "assignAdminToTeam" },
  );
}

/** Remove an admin from their current team (sets admin_team_id to null). */
export async function removeAdminFromTeam(adminId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { error } = await supabase
        .from("profiles")
        .update({ admin_team_id: null })
        .eq("id", adminId);
      if (error) throw error;
      invalidate.settingsTeams();
    },
    { action: "removeAdminFromTeam" },
  );
}

/**
 * Set the lead for a team. Also assigns the lead to the team if they aren't already.
 * Pass null to clear the lead without changing member assignments.
 */
export async function setTeamLead(teamId: string, leadId: string | null) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      // Update team lead
      const { error: teamError } = await supabase
        .from("admin_teams")
        .update({ lead_user_id: leadId })
        .eq("id", teamId);
      if (teamError) throw teamError;

      // Also assign the lead to this team if they're not already on it
      if (leadId !== null) {
        const { error: profileError } = await supabase
          .from("profiles")
          .update({ admin_team_id: teamId })
          .eq("id", leadId);
        if (profileError) throw profileError;
      }

      invalidate.settingsTeams();
    },
    { action: "setTeamLead" },
  );
}
```

**Step 4: Run tests — expect PASS**

```bash
pnpm test -- actions.test
```

Expected: 6/6 PASS.

**Step 5: Lint**

```bash
npx biome check --write src/app/\(portal\)/admin/settings/teams/actions.ts
```

**Step 6: Commit**

```bash
git add src/app/\(portal\)/admin/settings/teams/actions.ts \
        src/app/\(portal\)/admin/settings/teams/actions.test.ts
git commit -m "feat(teams): rewrite server actions for new schema (FK-based, no join table)"
```

---

### Task 5: Rebuild Settings Teams Page and Components

**Files:**
- Modify: `src/app/(portal)/admin/settings/teams/page.tsx`
- Modify: `src/app/(portal)/admin/settings/teams/team-form.tsx`
- Modify: `src/app/(portal)/admin/settings/teams/team-card.tsx`

The existing components use `admin_team_members`. Rebuild them using the new FK schema: fetch teams with their assigned admins via `profiles.admin_team_id`, and show lead via `admin_teams.lead_user_id`.

**Step 1: Rewrite page.tsx**

The page fetches teams for the selected year, then fetches admins assigned to each team (via `profiles.admin_team_id`). Also fetches all admin-role profiles for the "add admin" dropdown.

```typescript
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";
import { TeamCard } from "./team-card";
import { TeamForm } from "./team-form";

export const metadata: Metadata = { title: "Admin Teams | Admin Settings" };

export default async function TeamsSettingsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireAuth();
  const supabase = createServiceClient();

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "admin") redirect("/member/dashboard");

  const params = await searchParams;
  const currentYear = new Date().getFullYear();
  const selectedYear = params.year ? Number(params.year) : currentYear;

  const { data: campYears } = await supabase.from("camp_years").select("year").order("year", { ascending: false });
  const yearOptions = campYears?.map((y) => y.year) ?? [currentYear];
  if (!yearOptions.includes(selectedYear)) yearOptions.unshift(selectedYear);

  // Fetch teams for the selected year
  const { data: teams } = await supabase
    .from("admin_teams")
    .select("id, name, description, year, lead_user_id")
    .eq("year", selectedYear)
    .order("name");

  // Fetch all admins assigned to these teams
  const teamIds = (teams ?? []).map((t) => t.id);
  const { data: assignedAdmins } = teamIds.length
    ? await supabase
        .from("profiles")
        .select("id, name, email, admin_team_id")
        .eq("role", "admin")
        .in("admin_team_id", teamIds)
    : { data: [] };

  // Fetch all admins for "assign" dropdown (current year admins)
  const { data: allAdmins } = await supabase
    .from("profiles")
    .select("id, name, email, admin_team_id")
    .eq("role", "admin")
    .order("name");

  const teamsWithMembers = (teams ?? []).map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    year: team.year,
    leadUserId: team.lead_user_id,
    members: (assignedAdmins ?? [])
      .filter((a) => a.admin_team_id === team.id)
      .map((a) => ({ id: a.id, name: a.name ?? "Unknown", email: a.email })),
  }));

  const adminList = (allAdmins ?? []).map((a) => ({
    id: a.id,
    name: a.name ?? "Unknown",
    email: a.email,
    currentTeamId: a.admin_team_id,
  }));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-bold text-2xl text-base-content">Admin Teams</h1>
          <p className="mt-1 text-base-content/70">
            Manage the Waffle Council — assign admins and designate team leads.
          </p>
        </div>
        <form className="flex items-center gap-2">
          <label htmlFor="year-select" className="font-medium text-base-content/60 text-sm">Year</label>
          <select id="year-select" name="year" defaultValue={selectedYear} className="select select-bordered select-sm bg-base-200">
            {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="submit" className="btn btn-ghost btn-sm">Go</button>
        </form>
      </div>

      <TeamForm year={selectedYear} />

      {teamsWithMembers.length === 0 ? (
        <div className="py-12 text-center text-base-content/60">
          No teams for {selectedYear}. Create one above to get started.
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {teamsWithMembers.map((team) => (
            <TeamCard key={team.id} team={team} allAdmins={adminList} />
          ))}
        </div>
      )}
    </div>
  );
}
```

**Step 2: Rewrite team-form.tsx**

Simplified to just name + description (dropped `responsibilities` per new schema):

```typescript
"use client";

import { useState } from "react";
import { createTeam } from "./actions";

export function TeamForm({ year }: { year: number }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const form = e.currentTarget;
    const formData = new FormData(form);
    formData.set("year", String(year));
    const result = await createTeam(formData);
    setPending(false);
    if (result?.error) {
      setError(result.error);
    } else {
      form.reset();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title text-lg">Create New Team</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="team-name">Team Name *</label>
            <input id="team-name" name="name" required className="input input-bordered w-full" placeholder="e.g., Infrastructure" />
          </fieldset>
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="team-description">Description</label>
            <input id="team-description" name="description" className="input input-bordered w-full" placeholder="Short description of this team's area" />
          </fieldset>
        </div>
        {error && <p className="text-error text-sm">{error}</p>}
        <div className="card-actions justify-end">
          <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
            {pending ? <span className="loading loading-spinner loading-xs" /> : "Create Team"}
          </button>
        </div>
      </div>
    </form>
  );
}
```

**Step 3: Rewrite team-card.tsx**

Shows team members, lead badge, add/remove admin, set lead, edit name/description, delete team. The key interactions:
- **Set lead:** calls `setTeamLead(teamId, adminId)` — shows a dropdown of current team members
- **Add admin:** calls `assignAdminToTeam(adminId, teamId)` — shows admins not on this team; warns if they're on another team
- **Remove admin:** calls `removeAdminFromTeam(adminId)` — shows confirm
- **Delete team:** calls `deleteTeam(teamId)` — shows confirm

```typescript
"use client";

import { useState } from "react";
import { Crown, Trash2, UserMinus, UserPlus } from "lucide-react";
import { assignAdminToTeam, deleteTeam, removeAdminFromTeam, setTeamLead, updateTeam } from "./actions";

interface TeamMember { id: string; name: string; email: string; }
interface AdminOption { id: string; name: string; email: string; currentTeamId: string | null; }

interface Team {
  id: string;
  name: string;
  description: string | null;
  leadUserId: string | null;
  members: TeamMember[];
}

interface TeamCardProps {
  team: Team;
  allAdmins: AdminOption[];
}

export function TeamCard({ team, allAdmins }: TeamCardProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const unassignedAdmins = allAdmins.filter((a) => a.currentTeamId !== team.id);

  async function run(fn: () => Promise<{ error?: string } | undefined | void>) {
    setPending(true);
    setError(null);
    const result = await fn();
    setPending(false);
    if (result && "error" in result && result.error) setError(result.error);
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body space-y-4">
        {editing ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => updateTeam(team.id, new FormData(e.currentTarget)));
              setEditing(false);
            }}
            className="space-y-3"
          >
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`name-${team.id}`}>Team Name</label>
              <input id={`name-${team.id}`} name="name" defaultValue={team.name} required className="input input-bordered w-full" />
            </fieldset>
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor={`desc-${team.id}`}>Description</label>
              <input id={`desc-${team.id}`} name="description" defaultValue={team.description ?? ""} className="input input-bordered w-full" />
            </fieldset>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>Save</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <div className="flex items-start justify-between">
            <div>
              <h3 className="font-semibold text-lg">{team.name}</h3>
              {team.description && <p className="text-base-content/60 text-sm">{team.description}</p>}
            </div>
            <div className="flex gap-1">
              <button className="btn btn-ghost btn-xs" onClick={() => setEditing(true)}>Edit</button>
              <button
                className="btn btn-ghost btn-xs text-error"
                disabled={pending}
                onClick={() => {
                  if (confirm(`Delete team "${team.name}"? All assigned admins will be unassigned.`)) {
                    run(() => deleteTeam(team.id));
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Members list */}
        <div>
          <p className="mb-2 font-medium text-sm text-base-content/70">
            Members ({team.members.length})
          </p>
          {team.members.length === 0 ? (
            <p className="text-base-content/40 text-sm">No admins assigned yet.</p>
          ) : (
            <ul className="space-y-1">
              {team.members.map((member) => {
                const isLead = member.id === team.leadUserId;
                return (
                  <li key={member.id} className="flex items-center justify-between rounded p-1">
                    <div className="flex items-center gap-2">
                      {isLead && <Crown className="h-3.5 w-3.5 text-warning" />}
                      <span className="text-sm">{member.name}</span>
                      {isLead && <span className="badge badge-warning badge-xs">Lead</span>}
                    </div>
                    <div className="flex gap-1">
                      {!isLead && (
                        <button
                          className="btn btn-ghost btn-xs"
                          disabled={pending}
                          title="Set as lead"
                          onClick={() => run(() => setTeamLead(team.id, member.id))}
                        >
                          <Crown className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        className="btn btn-ghost btn-xs text-error"
                        disabled={pending}
                        title="Remove from team"
                        onClick={() => run(() => removeAdminFromTeam(member.id))}
                      >
                        <UserMinus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Add admin dropdown */}
        {unassignedAdmins.length > 0 && (
          <div className="flex items-center gap-2">
            <select
              className="select select-bordered select-sm flex-1"
              defaultValue=""
              onChange={(e) => {
                const id = e.target.value;
                if (!id) return;
                const admin = allAdmins.find((a) => a.id === id);
                const msg = admin?.currentTeamId
                  ? `This will move ${admin.name} from their current team. Continue?`
                  : null;
                if (!msg || confirm(msg)) {
                  run(() => assignAdminToTeam(id, team.id));
                }
                e.target.value = "";
              }}
            >
              <option value="">Add admin to team…</option>
              {unassignedAdmins.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}{a.currentTeamId ? " (on another team)" : ""}
                </option>
              ))}
            </select>
            <UserPlus className="h-4 w-4 text-base-content/40" />
          </div>
        )}

        {error && <p className="text-error text-sm">{error}</p>}
      </div>
    </div>
  );
}
```

**Step 4: Build check**

```bash
pnpm run build 2>&1 | grep -E "error|Error" | head -20
```

Expected: No errors in the settings/teams area.

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/settings/teams/
git commit -m "feat(teams): rebuild Settings Teams page with new FK schema"
```

---

### Task 6: Replace admin_title with Team Dropdown in Profile

**Files:**
- Modify: `src/app/(portal)/member/profile/actions.ts`
- Modify: `src/app/(portal)/member/profile/components/basic-info-section.tsx`
- Modify: `src/app/(portal)/member/profile/page.tsx` (to fetch teams for dropdown)

The profile form currently has an `admin_title` text input for admins. Replace it with a `<select>` showing current-year teams. Saving writes `profiles.admin_team_id`.

**Step 1: Update profileSchema and updateProfile in actions.ts**

In `src/app/(portal)/member/profile/actions.ts`:

1. Remove `admin_title: z.string().optional()` from `profileSchema`
2. Add `admin_team_id: z.string().uuid().nullable().optional()` to `profileSchema`
3. In `updateProfile()`, remove `admin_title: validated.data.admin_title || null` from the update object
4. Add `admin_team_id: validated.data.admin_team_id ?? null` to the update object (no need to cast — it's a UUID FK)

The schema change:
```typescript
// Remove:
admin_title: z.string().optional(),

// Add:
admin_team_id: z.string().uuid().nullable().optional(),
```

The update object change:
```typescript
// Remove:
admin_title: validated.data.admin_title || null,

// Add:
admin_team_id: validated.data.admin_team_id ?? null,
```

**Step 2: Update BasicInfoSection to accept teams prop and render dropdown**

The component is `"use client"`, driven by a `form` from TanStack Form. We need to:
1. Add a `teams` prop: `Array<{ id: string; name: string }>`
2. Replace the `admin_title` `form.Field` block with an `admin_team_id` `form.Field` `<select>`

New prop interface (add to the existing `BasicInfoSectionProps`):
```typescript
teams?: Array<{ id: string; name: string }>;
```

Replace the `admin_title` block (lines 166–187) with:
```tsx
{isAdmin && (
  <form.Field name="admin_team_id">
    {({ state, handleChange, handleBlur }) => (
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="admin_team_id">
          Team
        </label>
        <select
          id="admin_team_id"
          className="select select-bordered w-full"
          value={state.value ?? ""}
          onChange={(e) => handleChange(e.target.value || null)}
          onBlur={handleBlur}
        >
          <option value="">— No team assigned —</option>
          {(teams ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-base-content/60 text-sm">
          Shown in the Waffle Council section of the camp directory
        </p>
      </fieldset>
    )}
  </form.Field>
)}
```

**Step 3: Update the profile page to fetch teams and pass to BasicInfoSection**

In `src/app/(portal)/member/profile/page.tsx`, fetch current-year teams and pass to `BasicInfoSection`:

Find where the page fetches data (it already has `supabase` client). Add:
```typescript
const currentYear = new Date().getFullYear();
const { data: adminTeams } = isAdmin
  ? await supabase.from("admin_teams").select("id, name").eq("year", currentYear).order("name")
  : { data: [] };
```

Then pass `teams={adminTeams ?? []}` to `<BasicInfoSection>`.

**Step 4: Update ProfileFormData type to include admin_team_id**

The `ProfileFormData` type is exported from `actions.ts` — it's derived from `profileSchema` via `z.infer`. Adding `admin_team_id` to the schema automatically updates the type. But `basic-info-section.tsx` uses `form.Field name="admin_team_id"` — verify that `form` has this field by checking that `ProfileFormData` now includes it (it will via `z.infer`).

**Step 5: Run tests**

```bash
pnpm test -- basic-info
```

Expected: PASS (no test yet for admin_team_id, but existing tests shouldn't break).

**Step 6: Build check**

```bash
pnpm run build 2>&1 | grep -E "error|Error" | head -20
```

**Step 7: Commit**

```bash
git add src/app/\(portal\)/member/profile/
git commit -m "feat(profile): replace admin_title text input with team dropdown"
```

---

### Task 7: Update Camp Directory — Waffle Council Section

**Files:**
- Modify: `src/app/(portal)/member/directory/page.tsx`

The directory currently shows a flat list of admins under "Camp Leadership". Rename it to "Waffle Council" and group admins by team: lead shown first with a badge, then other members. Admins with no team shown in an "Unassigned" section.

**Step 1: Update the data fetching query**

The current query selects `*` from profiles. We need to also get team info. Update the admin query to join team:

```typescript
// Fetch admin profiles with their team (for Waffle Council grouping)
const { data: adminProfiles } = await supabase
  .from("profiles")
  .select("*, admin_teams(id, name, description, lead_user_id)")
  .eq("role", "admin")
  .neq("is_test_account", true)
  .order("name");
```

**Step 2: Build the grouping structure**

After fetching admins, group them by team:

```typescript
// Group admins by team for Waffle Council display
type TeamGroup = {
  teamId: string;
  teamName: string;
  teamDescription: string | null;
  leadId: string | null;
  members: typeof adminProfiles[number][];
};

const teamGroups = new Map<string, TeamGroup>();
const unassignedAdmins: typeof adminProfiles[number][] = [];

for (const admin of adminProfiles ?? []) {
  const team = (admin.admin_teams as { id: string; name: string; description: string | null; lead_user_id: string | null } | null);
  if (!team) {
    unassignedAdmins.push(admin);
    continue;
  }
  if (!teamGroups.has(team.id)) {
    teamGroups.set(team.id, { teamId: team.id, teamName: team.name, teamDescription: team.description, leadId: team.lead_user_id, members: [] });
  }
  teamGroups.get(team.id)!.members.push(admin);
}

// Sort each team: lead first, then alphabetical
for (const group of teamGroups.values()) {
  group.members.sort((a, b) => {
    if (a.id === group.leadId) return -1;
    if (b.id === group.leadId) return 1;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

const sortedTeamGroups = [...teamGroups.values()].sort((a, b) => a.teamName.localeCompare(b.teamName));
```

**Step 3: Replace the "Camp Leadership" JSX section**

Find the `{/* Camp Leadership Section */}` comment block (lines 127–173) and replace:

```tsx
{/* Waffle Council Section */}
{(adminProfiles?.length ?? 0) > 0 && !searchParams.q && (
  <div className="rounded-box bg-base-100 p-6 shadow">
    <div className="mb-6">
      <h2 className="font-semibold text-2xl">Waffle Council</h2>
      <p className="mt-2 text-base-content/60">
        The folks who keep the waffles flowing and the camp running smoothly.
      </p>
    </div>
    <div className="space-y-8">
      {sortedTeamGroups.map((group) => (
        <div key={group.teamId}>
          <div className="mb-3 border-b border-base-200 pb-1">
            <h3 className="font-semibold text-base-content">{group.teamName}</h3>
            {group.teamDescription && (
              <p className="text-base-content/50 text-sm">{group.teamDescription}</p>
            )}
          </div>
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {group.members.map((admin) => {
              const isLead = admin.id === group.leadId;
              const gravatarUrl = getGravatarUrl(admin.email || "", 128);
              const displayName = getDirectoryDisplayName(admin.name, admin.playa_name ?? null, admin.directory_name_display ?? null);
              return (
                <li key={admin.id}>
                  <Link href={`/member/directory/${admin.id}`} className="flex items-center gap-3 hover:opacity-80">
                    <Avatar name={admin.name} photoUrl={admin.profile_photo_path} gravatarUrl={gravatarUrl} size="md" />
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-semibold text-sm">{displayName}</h4>
                        {admin.is_747_alumni && (
                          <span className="badge badge-secondary badge-xs gap-0.5">
                            <Plane className="h-2.5 w-2.5" />747
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        <p className="font-medium text-primary text-xs">{group.teamName}</p>
                        {isLead && <span className="badge badge-warning badge-xs">Lead</span>}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {unassignedAdmins.length > 0 && (
        <div>
          <div className="mb-3 border-b border-base-200 pb-1">
            <h3 className="font-semibold text-base-content/60 text-sm">Unassigned</h3>
          </div>
          <ul className="grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {unassignedAdmins.map((admin) => {
              const gravatarUrl = getGravatarUrl(admin.email || "", 128);
              const displayName = getDirectoryDisplayName(admin.name, admin.playa_name ?? null, admin.directory_name_display ?? null);
              return (
                <li key={admin.id}>
                  <Link href={`/member/directory/${admin.id}`} className="flex items-center gap-3 hover:opacity-80">
                    <Avatar name={admin.name} photoUrl={admin.profile_photo_path} gravatarUrl={gravatarUrl} size="md" />
                    <div>
                      <h4 className="font-semibold text-sm">{displayName}</h4>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  </div>
)}
```

Remove the old query that separated `admins` and `regularMembers` from the same query — instead fetch them separately:
- Admins: `adminProfiles` query above (with team join)
- Regular members: same query as before but filtered to `role !== "admin"`

Update the main member query to only fetch non-admins:
```typescript
let query = supabase
  .from("profiles")
  .select("*")
  .eq("role", "member")   // Changed: only regular members
  .neq("is_test_account", true)
  .order("name");
```

**Step 4: Build check**

```bash
pnpm run build 2>&1 | grep -E "error|Error" | head -20
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/directory/page.tsx
git commit -m "feat(directory): rename Camp Leadership to Waffle Council, group by team"
```

---

### Task 8: Update DirectoryProfileCard and Detail Page

**Files:**
- Modify: `src/components/member/directory-profile-card.tsx`
- Modify: `src/app/(portal)/member/directory/[id]/page.tsx`

The detail page passes `adminTitle={member.admin_title}` to `DirectoryProfileCard`. Since `admin_title` is dropped, replace with `teamName`.

**Step 1: Update DirectoryProfileCard**

In `src/components/member/directory-profile-card.tsx`, change the prop interface:

```typescript
// Remove:
adminTitle: string | null;

// Add:
teamName: string | null;
```

In the component props destructuring, rename `adminTitle` → `teamName`.

In the JSX (line 82), change:
```tsx
// Remove:
{isAdmin && adminTitle && <p className="mt-1 font-medium text-lg text-primary">{adminTitle}</p>}

// Add:
{isAdmin && teamName && <p className="mt-1 font-medium text-lg text-primary">{teamName}</p>}
```

**Step 2: Update detail page to fetch and pass team name**

In `src/app/(portal)/member/directory/[id]/page.tsx`, update the profile query to join team:

```typescript
// Change:
supabase.from("profiles").select("*").eq("id", id).in("role", ["member", "admin"]).single(),

// To:
supabase.from("profiles").select("*, admin_teams(name)").eq("id", id).in("role", ["member", "admin"]).single(),
```

Then extract team name:
```typescript
const teamName = (member.admin_teams as { name: string } | null)?.name ?? null;
```

Pass to `DirectoryProfileCard`:
```tsx
// Change:
adminTitle={member.admin_title}

// To:
teamName={teamName}
```

**Step 3: Run tests**

```bash
pnpm test
```

Expected: All pass.

**Step 4: Build check (final)**

```bash
pnpm run build
```

Expected: Clean build — no TypeScript errors, no `admin_title` references remaining.

**Step 5: Verify no remaining admin_title references**

```bash
grep -r "admin_title" src/ --include="*.ts" --include="*.tsx"
```

Expected: No output.

**Step 6: Commit**

```bash
git add src/components/member/directory-profile-card.tsx \
        src/app/\(portal\)/member/directory/\[id\]/page.tsx
git commit -m "feat(directory): replace adminTitle prop with teamName in DirectoryProfileCard"
```

---

## Final Checklist

Before opening a PR, verify:

- [ ] `supabase/migrations/00202_admin_teams_v2.sql` exists and applied cleanly
- [ ] `pnpm run build` succeeds with no errors
- [ ] `pnpm test` passes
- [ ] `grep -r "admin_title" src/` returns nothing
- [ ] `grep -r "admin_team_members" src/` returns nothing
- [ ] Settings → Teams page shows teams grouped with lead badge and add/remove UI
- [ ] Profile page shows team dropdown (not text input) for admin users
- [ ] Directory shows "Waffle Council" section grouped by team with Lead badge
- [ ] Admins with no team appear in "Unassigned" group at the bottom
