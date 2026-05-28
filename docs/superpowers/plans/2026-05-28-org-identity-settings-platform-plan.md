# Org Identity & Settings at the platform level — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `/superpowers executing-plans` (review-checkpoint flow) or `/superpowers subagent-driven-development` (in-session) to implement this plan task-by-task. Every task is TDD: write the failing test first, run it to confirm the expected failure, implement, run to green, then commit. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fill the `apps/platform` `/orgs/[orgId]/settings` stub with General / Branding / Plan / Custom domain / Sign-in sections, backed by **platform server actions** that query `db` from `@playa-os/db` (and `@playa-os/portal-data` for the sign-in toggles) directly and authorize against the **route's `orgId`** via the shared `requireOrgAccess` helper. Ships the one schema change Slice 2 needs — `camp_settings` composite PK `(org_id, key)` — plus the `auth-sign-in.ts` `orgId` refactor.

**Spec:** `docs/superpowers/specs/2026-05-28-org-identity-settings-platform-design.md` (read it first).

**Architecture:** This slice follows the **canonical platform pattern** (confirmed against `apps/platform/src/app/orgs/[orgId]/integrations/actions.ts` + `apps/platform/src/lib/platform-auth.ts`): **no tRPC, no REST api-client, no `appRouter` import**. (Existing `services/api` tRPC procedures stay as-is for the portal/MCP runtime; this slice does NOT depend on them.)
- **Platform data lib + actions** (`apps/platform/src/app/orgs/[orgId]/settings/`): a `data.ts` reads/writes `organizations` + `camp_settings` directly through `db` and the `@playa-os/portal-data` `auth-sign-in` helpers. `actions.ts` server actions resolve the caller via `requirePlatformUser()`, authorize via `requireOrgAccess(orgId, user.id)` (returning `{ success: false, error: "not_authorized" }` on `null`), then delegate to `data.ts`. The server component loads via the data lib. Forms receive their actions as props (component-action pattern) so unit tests inject `vi.fn()`.
- **DB** (`packages/db`): migration `camp_settings` → composite PK `(org_id, key)`; `pnpm db:pull` + post-pull fixes.
- **portal-data** (`packages/portal-data`): `auth-sign-in.ts` parameterized to take `orgId` (drops `getDefaultOrgId()`); existing portal callers updated to pass their org. The platform sign-in toggles reuse these same helpers.

**Tech Stack:** Drizzle ORM + `db` from `@playa-os/db`, `@playa-os/portal-data`, Next.js 16 server actions (apps/platform), `@playaos/ui-kit`, Vitest, Supabase CLI migrations.

**Authz model:** `requireOrgAccess(orgId, userId)` is defined in `apps/platform/src/lib/platform-auth.ts` by the **org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1). Reuse it here — it returns the org row when the caller is the org **owner** OR a `super_admin` of the target org, else `null`. Every settings action gates on it; a `null` becomes `{ success: false, error: "not_authorized" }`. Actions operate on the route `orgId`, never a single session org.

**Out of scope (separate specs):** slug/subdomain rename, danger zone (delete/transfer), billing/plan upgrade, logo file upload (URL-paste only), PlayaOS-staff cross-org path.

---

## File Structure

> Authz: reuse `requireOrgAccess` from `apps/platform/src/lib/platform-auth.ts` (defined in the org-admins plan). No `services/api` / tRPC files in this slice.

### `packages/db/` changes

| File | Purpose |
|------|---------|
| `supabase/migrations/20260528040000_camp_settings_composite_pk.sql` (new) | Drop `key`-only PK, add composite PK `(org_id, key)`. |
| `packages/db/src/schema/schema.ts` (regen) | `campSettings.key` no longer `.primaryKey()`; composite `primaryKey({ columns: [orgId, key] })` in the table builder. |

### `packages/portal-data/` changes

| File | Purpose |
|------|---------|
| `src/settings/auth-sign-in.ts` (modify) | `getAuthSignInSettings(orgId)` / `setAuthSignInSettings(orgId, settings)`; drop `getDefaultOrgId()`. Upsert targets `[campSettings.orgId, campSettings.key]`. |
| `src/settings/auth-sign-in.test.ts` (new) | Unit tests for the parameterized fns. |

### `apps/portal/` changes (callers of the refactored fn)

| File | Purpose |
|------|---------|
| `src/app/admin/settings/auth/page.tsx` (modify) | Pass `orgId` from `requireOrgContext()` into `getAuthSignInSettings(orgId)`. |
| `src/app/admin/settings/auth/actions.ts` (modify) | Pass `orgId` into `setAuthSignInSettings(orgId, settings)`. |

### `apps/platform/` additions/changes

| File | Purpose |
|------|---------|
| `src/app/orgs/[orgId]/settings/data.ts` (new) | `getOrgSettings(orgId)` / `updateOrgSettings(orgId, fields)` / `saveCustomDomain(orgId, …)` / `getSignInOptions(orgId)` / `saveSignInOptions(orgId, …)` — query `db` + `@playa-os/portal-data` directly. |
| `src/app/orgs/[orgId]/settings/data.test.ts` (new) | Unit tests for the data lib (mock `@playa-os/db` + `@playa-os/portal-data`). |
| `src/app/orgs/[orgId]/settings/page.tsx` (replace stub) | Server component: `requirePlatformUser()` + `requireOrgAccess`, load settings via `data.ts`, render five section forms wired with the server actions. |
| `src/app/orgs/[orgId]/settings/actions.ts` (new) | `updateGeneral`, `updateBranding`, `saveCustomDomain`, `saveSignInOptions` server actions — `requireOrgAccess` then delegate to `data.ts`. |
| `src/app/orgs/[orgId]/settings/general-form.tsx` (new) | Name/description/tagline form; slug read-only. |
| `src/app/orgs/[orgId]/settings/general-form.test.tsx` (new) | actions-as-props test; slug read-only assertion. |
| `src/app/orgs/[orgId]/settings/branding-form.tsx` (new) | logoUrl/heroUrl + authLogoUrl/authPrimaryColor/authLegalCopy/authShowPoweredBy. |
| `src/app/orgs/[orgId]/settings/branding-form.test.tsx` (new) | actions-as-props test. |
| `src/app/orgs/[orgId]/settings/plan-card.tsx` (new) | Read-only plan + planExpiresAt. |
| `src/app/orgs/[orgId]/settings/plan-card.test.tsx` (new) | Renders read-only, no inputs. |
| `src/app/orgs/[orgId]/settings/custom-domain-form.tsx` (new) | customDomain + authCustomDomain. |
| `src/app/orgs/[orgId]/settings/custom-domain-form.test.tsx` (new) | actions-as-props test. |
| `src/app/orgs/[orgId]/settings/sign-in-toggles.tsx` (new) | Google/Apple/passkeys toggles. |
| `src/app/orgs/[orgId]/settings/sign-in-toggles.test.tsx` (new) | actions-as-props test. |

---

## Verification commands

Run from repo root (`.worktrees/org-migration-plans`):

- `npx biome check` — 0 errors (use `--write` to autofix).
- `pnpm test -- --run --pool=forks <pattern>` — per-task tests.
- `pnpm --filter @playa-os/platform run build` — platform RSC/build check.
- `pnpm build:packages` — after db schema or portal-data changes (so consumers resolve types).

---

## Task 1 — `camp_settings` composite PK migration + schema regen

**Files:**
- `supabase/migrations/20260528040000_camp_settings_composite_pk.sql` (new)
- `packages/db/src/schema/schema.ts` (regen via `pnpm db:pull` + post-fix)

- [ ] **Write the migration.** Create `supabase/migrations/20260528040000_camp_settings_composite_pk.sql`:

```sql
-- camp_settings: switch from a key-only primary key to a composite (org_id, key)
-- so the same setting key (e.g. auth_google_sign_in_enabled) can be stored per-org.
-- Without this, per-org sign-in toggles collide across tenants.

-- Drop the existing key-only primary key.
ALTER TABLE public.camp_settings DROP CONSTRAINT camp_settings_pkey;

-- org_id is already NOT NULL; add the composite primary key.
ALTER TABLE public.camp_settings ADD PRIMARY KEY (org_id, key);
```

> Verify the existing PK constraint name first: `supabase db inspect` / check `pg_constraint`. The default name for a table `camp_settings` is `camp_settings_pkey`; adjust the `DROP CONSTRAINT` line if it differs in this project.

- [ ] **Apply the migration:** `supabase db push`
- [ ] **Regen the schema:** `pnpm db:pull` (or run the `db-regen` skill).
- [ ] **Apply post-pull fixes** (per CLAUDE.md / `.claude/skills/db-regen/SKILL.md`):
  - `.default(')` → `.default("")`
  - Remove any pulled `pgStatStatements` / `pgStatStatementsInfo` views.
  - Re-add `orgId: uuid("org_id")` to any pgView that lost it (inventoryShoppingList, rvAmperageTotals, shelterOccupancy, shelterTypeDistribution, userPaymentStatus).
  - Restore the `citext("email")` fix if drizzle-kit emitted `unknown("email")`.
- [ ] **Verify the `campSettings` definition** in `packages/db/src/schema/schema.ts`. After regen it must read like (composite PK in the table-builder array, `key` no longer `.primaryKey()`):

```ts
export const campSettings = pgTable(
  "camp_settings",
  {
    key: text().notNull(),
    value: text().notNull(),
    description: text(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow(),
    updatedBy: uuid("updated_by"),
    orgId: uuid("org_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.key] }),
    index("idx_camp_settings_org").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "camp_settings_org_id_organizations_id_fk",
    }),
    pgPolicy("camp_settings_select_org", {
      as: "permissive",
      for: "select",
      to: ["authenticated"],
      using: sql`(org_id = current_org_id())`,
    }),
  ],
);
```

If `db:pull` did not emit the composite PK in that exact shape, hand-edit it to match (and ensure `primaryKey` is imported from `drizzle-orm/pg-core` in this file).
- [ ] **Diff-check the regen** against `origin/main` for silent column/table drops (per MEMORY.md `feedback_db_regen_diff_against_main`): `git diff origin/main -- packages/db/src/schema/schema.ts` — confirm the only change is `camp_settings`'s PK.
- [ ] **Rebuild packages:** `pnpm build:packages`
- [ ] **Typecheck the db package:** `pnpm --filter @playa-os/db exec tsc`
- [ ] **Commit:** `git commit -am "feat(db): camp_settings composite PK (org_id, key) for per-org settings"`

---

## Task 2 — Refactor `auth-sign-in.ts` to take `orgId`

**Files:**
- `packages/portal-data/src/settings/auth-sign-in.ts` (modify)
- `packages/portal-data/src/settings/auth-sign-in.test.ts` (new)

- [ ] **Write the failing test.** Create `packages/portal-data/src/settings/auth-sign-in.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

const inserted: Array<{ values: Record<string, unknown>; conflictTarget: unknown }> = [];

vi.mock("@playa-os/db/client", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() =>
          Promise.resolve([
            { key: "auth_google_sign_in_enabled", value: "true" },
            { key: "auth_apple_sign_in_enabled", value: "false" },
          ]),
        ),
      })),
    })),
    insert: vi.fn(() => ({
      values: vi.fn((values: Record<string, unknown>) => ({
        onConflictDoUpdate: vi.fn((arg: { target: unknown }) => {
          inserted.push({ values, conflictTarget: arg.target });
          return Promise.resolve();
        }),
      })),
    })),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  campSettings: { key: "key", value: "value", orgId: "org_id" },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { getAuthSignInSettings, setAuthSignInSettings } from "./auth-sign-in";

const ORG_ID = "55555555-5555-4555-8555-555555555555";

describe("auth-sign-in settings (per-org)", () => {
  it("getAuthSignInSettings reads the toggles for the given org", async () => {
    const result = await getAuthSignInSettings(ORG_ID);
    expect(result).toEqual({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false });
  });

  it("setAuthSignInSettings writes the given orgId and conflict-targets [orgId, key]", async () => {
    inserted.length = 0;
    const res = await setAuthSignInSettings(ORG_ID, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(res).toEqual({});
    expect(inserted).toHaveLength(3);
    for (const row of inserted) {
      expect(row.values).toMatchObject({ orgId: ORG_ID });
      // Composite PK conflict target — array of [orgId, key], not key alone.
      expect(Array.isArray(row.conflictTarget)).toBe(true);
    }
  });
});
```

- [ ] **Run — confirm it fails** (fns still take no `orgId` arg / conflict-target is `key` alone): `pnpm test -- --run --pool=forks auth-sign-in`
- [ ] **Implement.** Replace `packages/portal-data/src/settings/auth-sign-in.ts` with:

```ts
/**
 * Google/Apple/passkey sign-in toggles: read/write camp_settings, scoped per org.
 * Disabled by default. Super admins enable in the platform org settings.
 */

import { db } from "@playa-os/db/client";
import { campSettings } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

const KEY_GOOGLE = "auth_google_sign_in_enabled";
const KEY_APPLE = "auth_apple_sign_in_enabled";
const KEY_PASSKEYS = "auth_passkeys_enabled";

export interface AuthSignInSettings {
  googleEnabled: boolean;
  appleEnabled: boolean;
  /** Passkeys (WebAuthn). Feature-flagged until provider support is finalized. */
  passkeysEnabled: boolean;
}

/**
 * Read sign-in provider toggles for an org. No auth required so the login page can read.
 * Missing key = disabled (default).
 */
export async function getAuthSignInSettings(orgId: string): Promise<AuthSignInSettings> {
  try {
    const rows = await db
      .select({ key: campSettings.key, value: campSettings.value })
      .from(campSettings)
      .where(
        and(
          eq(campSettings.orgId, orgId),
          inArray(campSettings.key, [KEY_GOOGLE, KEY_APPLE, KEY_PASSKEYS]),
        ),
      );

    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      googleEnabled: map.get(KEY_GOOGLE) === "true",
      appleEnabled: map.get(KEY_APPLE) === "true",
      passkeysEnabled: map.get(KEY_PASSKEYS) === "true",
    };
  } catch (error) {
    logError(error, { action: "getAuthSignInSettings" });
    return { googleEnabled: false, appleEnabled: false, passkeysEnabled: false };
  }
}

/**
 * Update sign-in provider toggles for an org. Call from a super_admin-only path.
 * Conflict target is the composite PK (org_id, key) so each org has its own row.
 */
export async function setAuthSignInSettings(
  orgId: string,
  settings: AuthSignInSettings,
): Promise<{ error?: string }> {
  try {
    const target = [campSettings.orgId, campSettings.key];
    // Upsert each setting individually — Drizzle's onConflictDoUpdate set
    // clause applies the same value to all rows in a batch insert, so we
    // run them separately to ensure each key gets its own value.
    await Promise.all([
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_GOOGLE, value: settings.googleEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.googleEnabled ? "true" : "false" } }),
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_APPLE, value: settings.appleEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.appleEnabled ? "true" : "false" } }),
      db
        .insert(campSettings)
        .values({ orgId, key: KEY_PASSKEYS, value: settings.passkeysEnabled ? "true" : "false" })
        .onConflictDoUpdate({ target, set: { value: settings.passkeysEnabled ? "true" : "false" } }),
    ]);

    return {};
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unknown error" };
  }
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks auth-sign-in`
- [ ] **Update portal callers** so they compile (the platform sign-in toggles reuse these helpers via the Task 3 data lib; this step is the portal type-fix). Edit `apps/portal/src/app/admin/settings/auth/page.tsx`:
  - Change `const { role } = await requireOrgContext();` → `const { role, orgId } = await requireOrgContext();`
  - Change `const settings = await getAuthSignInSettings();` → `const settings = await getAuthSignInSettings(orgId);`
- [ ] Edit `apps/portal/src/app/admin/settings/auth/actions.ts`:
  - Change `const { role } = await requireOrgContext();` → `const { role, orgId } = await requireOrgContext();`
  - Change `const setResult = await setAuthSignInSettings(settings);` → `const setResult = await setAuthSignInSettings(orgId, settings);`
- [ ] **Rebuild packages + typecheck portal:** `pnpm build:packages && pnpm --filter @playa-os/portal exec tsc`
- [ ] **Lint:** `npx biome check packages/portal-data/src/settings/ apps/portal/src/app/admin/settings/auth/`
- [ ] **Commit:** `git commit -am "refactor(portal-data): auth-sign-in settings take orgId (composite PK)"`

---

## Task 3 — Platform org-settings data lib (`db` + portal-data, no tRPC)

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/data.ts` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/data.test.ts` (new)

The data lib reads/writes settings directly. Identity/branding/plan/domain come from the `organizations` row via `db` from `@playa-os/db`; sign-in toggles reuse the `@playa-os/portal-data` `auth-sign-in` helpers refactored in Task 2. No tRPC, no `services/api`. The data lib does **not** re-check authz — the action layer (Task 4) gates with `requireOrgAccess` before calling it.

- [ ] **Write the failing test.** Create `apps/platform/src/app/orgs/[orgId]/settings/data.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

const orgRow = vi.fn();
const updateSet = vi.fn();

vi.mock("@playa-os/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn(() => ({ limit: vi.fn(() => orgRow()) })) })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => {
        updateSet(values);
        return { where: vi.fn(() => Promise.resolve()) };
      }),
    })),
  },
  organizations: {},
}));

vi.mock("drizzle-orm", () => ({ eq: vi.fn() }));

vi.mock("@playa-os/portal-data", () => ({
  getAuthSignInSettings: vi.fn(() =>
    Promise.resolve({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false }),
  ),
  setAuthSignInSettings: vi.fn(() => Promise.resolve({})),
}));

import { getSignInOptions, getOrgSettings, updateOrgSettings } from "./data";

const ORG = "44444444-4444-4444-8444-444444444444";

describe("getOrgSettings", () => {
  it("returns identity/branding/plan/domain fields for the org", async () => {
    orgRow.mockResolvedValue([{ name: "Camp Foo", slug: "camp-foo", plan: "free", customDomain: "foo.example" }]);
    await expect(getOrgSettings(ORG)).resolves.toMatchObject({ name: "Camp Foo", plan: "free" });
  });

  it("returns null for an unknown org", async () => {
    orgRow.mockResolvedValue([]);
    await expect(getOrgSettings(ORG)).resolves.toBeNull();
  });
});

describe("updateOrgSettings", () => {
  it("persists identity + branding fields to the org", async () => {
    await updateOrgSettings(ORG, { name: "New Name", authShowPoweredBy: false });
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ name: "New Name", authShowPoweredBy: false }));
  });
});

describe("getSignInOptions", () => {
  it("delegates to the portal-data helper scoped to the org", async () => {
    const { getAuthSignInSettings } = await import("@playa-os/portal-data");
    await getSignInOptions(ORG);
    expect(getAuthSignInSettings).toHaveBeenCalledWith(ORG);
  });
});
```

- [ ] **Run — confirm it fails** (module does not exist): `pnpm test -- --run --pool=forks settings/data`
- [ ] **Implement.** Create `apps/platform/src/app/orgs/[orgId]/settings/data.ts`:

```ts
import "server-only";

import { db, organizations } from "@playa-os/db";
import {
  type AuthSignInSettings,
  getAuthSignInSettings,
  setAuthSignInSettings,
} from "@playa-os/portal-data";
import { eq } from "drizzle-orm";

export interface OrgSettings {
  name: string;
  slug: string;
  description: string | null;
  tagline: string | null;
  logoUrl: string | null;
  heroUrl: string | null;
  plan: string | null;
  planExpiresAt: string | null;
  customDomain: string | null;
  authCustomDomain: string | null;
  authLogoUrl: string | null;
  authPrimaryColor: string | null;
  authLegalCopy: string | null;
  authShowPoweredBy: boolean;
}

export interface UpdateOrgSettingsFields {
  name: string;
  description?: string | null;
  tagline?: string | null;
  logoUrl?: string | null;
  heroUrl?: string | null;
  authLogoUrl?: string | null;
  authPrimaryColor?: string | null;
  authLegalCopy?: string | null;
  authShowPoweredBy?: boolean;
}

/** Read identity/branding/plan/domain fields for an org. Authz is enforced by the caller. */
export async function getOrgSettings(orgId: string): Promise<OrgSettings | null> {
  const [org] = await db
    .select({
      name: organizations.name,
      slug: organizations.slug,
      description: organizations.description,
      tagline: organizations.tagline,
      logoUrl: organizations.logoUrl,
      heroUrl: organizations.heroUrl,
      plan: organizations.plan,
      planExpiresAt: organizations.planExpiresAt,
      customDomain: organizations.customDomain,
      authCustomDomain: organizations.authCustomDomain,
      authLogoUrl: organizations.authLogoUrl,
      authPrimaryColor: organizations.authPrimaryColor,
      authLegalCopy: organizations.authLegalCopy,
      authShowPoweredBy: organizations.authShowPoweredBy,
    })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return org ?? null;
}

/** Persist identity + branding fields. Hex/url validation lives in the action layer (Zod). */
export async function updateOrgSettings(orgId: string, fields: UpdateOrgSettingsFields): Promise<void> {
  await db
    .update(organizations)
    .set({
      name: fields.name,
      description: fields.description ?? null,
      tagline: fields.tagline ?? null,
      logoUrl: fields.logoUrl ?? null,
      heroUrl: fields.heroUrl ?? null,
      authLogoUrl: fields.authLogoUrl ?? null,
      authPrimaryColor: fields.authPrimaryColor ?? null,
      authLegalCopy: fields.authLegalCopy ?? null,
      ...(fields.authShowPoweredBy === undefined ? {} : { authShowPoweredBy: fields.authShowPoweredBy }),
      updatedAt: new Date().toISOString(),
    })
    .where(eq(organizations.id, orgId));
}

export async function saveCustomDomain(
  orgId: string,
  customDomain: string,
  authCustomDomain: string | null,
): Promise<void> {
  await db
    .update(organizations)
    .set({ customDomain, authCustomDomain, updatedAt: new Date().toISOString() })
    .where(eq(organizations.id, orgId));
}

/** Sign-in provider toggles — reuse the portal-data helpers (composite-PK aware). */
export async function getSignInOptions(orgId: string): Promise<AuthSignInSettings> {
  return getAuthSignInSettings(orgId);
}

export async function saveSignInOptions(orgId: string, settings: AuthSignInSettings): Promise<void> {
  const result = await setAuthSignInSettings(orgId, settings);
  if (result.error) throw new Error(result.error);
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks settings/data`
- [ ] **Typecheck:** `pnpm build:packages && pnpm --filter @playa-os/platform exec tsc`
- [ ] **Lint:** `npx biome check apps/platform/src/app/orgs/`
- [ ] **Commit:** `git commit -am "feat(platform): org-settings data lib (db + portal-data, no tRPC)"`

---

## Task 4 — Platform settings server actions (`requireOrgAccess`-gated)

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/actions.ts` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/actions.test.ts` (new)

`"use server"` actions resolve the caller via `requirePlatformUser()`, authorize via `requireOrgAccess(orgId, user.id)` (reuse from `@/lib/platform-auth`; `null` → `{ success: false, error: "not_authorized" }`), validate input with Zod, then delegate to `data.ts`. `updateGeneral` / `updateBranding` re-read current settings so saving one section never blanks the others.

- [ ] **Write the failing test.** Create `apps/platform/src/app/orgs/[orgId]/settings/actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
const getOrgSettings = vi.fn();
const updateOrgSettings = vi.fn();
const saveSignInOptions = vi.fn();

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser, requireOrgAccess }));
vi.mock("./data", () => ({ getOrgSettings, updateOrgSettings, saveCustomDomain: vi.fn(), saveSignInOptions }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { saveSignInOptions as saveSignInOptionsAction, updateGeneral } from "./actions";

const ORG = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  requirePlatformUser.mockResolvedValue({ id: "caller-supa", email: "sa@test.com", firstName: "S", lastName: "A" });
  requireOrgAccess.mockResolvedValue({ id: ORG, name: "Camp", slug: "camp" });
});

describe("updateGeneral", () => {
  it("returns not_authorized when requireOrgAccess returns null", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await updateGeneral(ORG, { name: "X", description: null, tagline: null });
    expect(result).toEqual({ success: false, error: "not_authorized" });
    expect(updateOrgSettings).not.toHaveBeenCalled();
  });

  it("merges current branding and persists when authorized", async () => {
    getOrgSettings.mockResolvedValue({ logoUrl: "https://x/l.png", authShowPoweredBy: true });
    const result = await updateGeneral(ORG, { name: "New", description: "d", tagline: "t" });
    expect(updateOrgSettings).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ name: "New", logoUrl: "https://x/l.png" }),
    );
    expect(result).toEqual({ success: true });
  });
});

describe("saveSignInOptions action", () => {
  it("delegates to the data lib when authorized", async () => {
    saveSignInOptions.mockResolvedValue(undefined);
    const result = await saveSignInOptionsAction(ORG, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(saveSignInOptions).toHaveBeenCalledWith(ORG, {
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });
    expect(result).toEqual({ success: true });
  });
});
```

- [ ] **Run — confirm it fails:** `pnpm test -- --run --pool=forks settings/actions`
- [ ] **Implement.** Create `apps/platform/src/app/orgs/[orgId]/settings/actions.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import {
  getOrgSettings,
  saveCustomDomain as saveCustomDomainData,
  saveSignInOptions as saveSignInOptionsData,
  updateOrgSettings,
} from "./data";

export interface GeneralInput {
  name: string;
  description: string | null;
  tagline: string | null;
}

export interface BrandingInput {
  logoUrl: string | null;
  heroUrl: string | null;
  authLogoUrl: string | null;
  authPrimaryColor: string | null;
  authLegalCopy: string | null;
  authShowPoweredBy: boolean;
}

export interface CustomDomainInput {
  customDomain: string;
  authCustomDomain: string | null;
}

export interface SignInInput {
  googleEnabled: boolean;
  appleEnabled: boolean;
  passkeysEnabled: boolean;
}

export type ActionResult = { success: true } | { success: false; error: string };

const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Must be a hex color (e.g. #ff0000)")
  .nullable();
const httpUrl = z.string().url().nullable();

async function authorize(orgId: string): Promise<{ ok: true } | { ok: false; result: ActionResult }> {
  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return { ok: false, result: { success: false, error: "not_authorized" } };
  return { ok: true };
}

function toResult(promise: Promise<unknown>, orgId: string): Promise<ActionResult> {
  return promise.then(
    () => {
      revalidatePath(`/orgs/${orgId}/settings`);
      return { success: true } as const;
    },
    (error) => ({ success: false, error: error instanceof Error ? error.message : "Request failed" }) as const,
  );
}

export async function updateGeneral(orgId: string, input: GeneralInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  // Merge with a re-read so saving one section never blanks the others.
  const current = await getOrgSettings(orgId);
  return toResult(
    updateOrgSettings(orgId, {
      name: z.string().min(2).max(80).parse(input.name),
      description: input.description,
      tagline: input.tagline,
      logoUrl: current?.logoUrl ?? null,
      heroUrl: current?.heroUrl ?? null,
      authLogoUrl: current?.authLogoUrl ?? null,
      authPrimaryColor: current?.authPrimaryColor ?? null,
      authLegalCopy: current?.authLegalCopy ?? null,
      authShowPoweredBy: current?.authShowPoweredBy ?? true,
    }),
    orgId,
  );
}

export async function updateBranding(orgId: string, input: BrandingInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  httpUrl.parse(input.logoUrl);
  httpUrl.parse(input.heroUrl);
  hexColor.parse(input.authPrimaryColor);
  const current = await getOrgSettings(orgId);
  return toResult(
    updateOrgSettings(orgId, {
      name: current?.name ?? "",
      description: current?.description ?? null,
      tagline: current?.tagline ?? null,
      logoUrl: input.logoUrl,
      heroUrl: input.heroUrl,
      authLogoUrl: input.authLogoUrl,
      authPrimaryColor: input.authPrimaryColor,
      authLegalCopy: input.authLegalCopy,
      authShowPoweredBy: input.authShowPoweredBy,
    }),
    orgId,
  );
}

export async function saveCustomDomain(orgId: string, input: CustomDomainInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  const customDomain = z.string().min(4).max(253).parse(input.customDomain);
  return toResult(saveCustomDomainData(orgId, customDomain, input.authCustomDomain), orgId);
}

export async function saveSignInOptions(orgId: string, input: SignInInput): Promise<ActionResult> {
  const gate = await authorize(orgId);
  if (!gate.ok) return gate.result;
  return toResult(saveSignInOptionsData(orgId, input), orgId);
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks settings/actions`
- [ ] **Typecheck:** `pnpm --filter @playa-os/platform exec tsc`
- [ ] **Lint:** `npx biome check apps/platform/src/app/orgs/`
- [ ] **Commit:** `git commit -am "feat(platform): org settings server actions (requireOrgAccess + db)"`

---

## Task 5 — General section form (slug read-only)

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/general-form.test.tsx` (new)

- [ ] **Write the failing test.** Create `apps/platform/src/app/orgs/[orgId]/settings/general-form.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GeneralForm } from "./general-form";

describe("GeneralForm", () => {
  const initialValues = { name: "Camp Foo", slug: "camp-foo", description: "desc", tagline: "tag" };

  it("renders the slug read-only (not an editable input)", () => {
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral: vi.fn() }} />);
    // Slug is shown but there is no editable slug textbox.
    expect(screen.getByText("camp-foo")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /slug/i })).not.toBeInTheDocument();
  });

  it("submits name/description/tagline via the injected action", async () => {
    const updateGeneral = vi.fn().mockResolvedValue({ success: true });
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral }} />);

    fireEvent.change(screen.getByRole("textbox", { name: /name/i }), { target: { value: "Camp Bar" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateGeneral).toHaveBeenCalledWith({ name: "Camp Bar", description: "desc", tagline: "tag" }),
    );
  });

  it("shows the error returned by the action", async () => {
    const updateGeneral = vi.fn().mockResolvedValue({ success: false, error: "nope" });
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral }} />);
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(screen.getByText("nope")).toBeInTheDocument());
  });
});
```

- [ ] **Run — confirm it fails:** `pnpm test -- --run --pool=forks general-form`
- [ ] **Implement.** Create `apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { GeneralInput } from "./actions";

interface GeneralFormProps {
  initialValues: { name: string; slug: string; description: string | null; tagline: string | null };
  actions: {
    updateGeneral: (input: GeneralInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function GeneralForm({ initialValues, actions }: GeneralFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [name, setName] = useState(initialValues.name);
  const [description, setDescription] = useState(initialValues.description ?? "");
  const [tagline, setTagline] = useState(initialValues.tagline ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await actions.updateGeneral({
        name: name.trim(),
        description: description.trim() || null,
        tagline: tagline.trim() || null,
      });
      if (result.success) {
        setSuccess(true);
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update settings");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>Settings updated</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Name</legend>
        <input
          type="text"
          aria-label="Name"
          className="input input-bordered w-full bg-base-200"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Subdomain (slug)</legend>
        <p className="font-mono text-base-content/70 text-sm">{initialValues.slug}</p>
        <p className="mt-1 text-base-content/60 text-xs">Renaming the subdomain is not supported here.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Tagline</legend>
        <input
          type="text"
          aria-label="Tagline"
          className="input input-bordered w-full bg-base-200"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          maxLength={120}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          aria-label="Description"
          className="textarea textarea-bordered w-full bg-base-200"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={4}
          disabled={isPending}
        />
      </fieldset>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks general-form`
- [ ] **Lint:** `npx biome check apps/platform/src/app/orgs/[orgId]/settings/general-form.tsx`
- [ ] **Commit:** `git commit -am "feat(platform): org settings General form (slug read-only)"`

---

## Task 6 — Branding section form (logo/hero + auth branding)

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/branding-form.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/branding-form.test.tsx` (new)

- [ ] **Write the failing test.** Create `apps/platform/src/app/orgs/[orgId]/settings/branding-form.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BrandingForm } from "./branding-form";

describe("BrandingForm", () => {
  const initialValues = {
    logoUrl: "https://x/logo.png",
    heroUrl: null,
    authLogoUrl: null,
    authPrimaryColor: "#ff0000",
    authLegalCopy: null,
    authShowPoweredBy: true,
  };

  it("submits all branding fields via the injected action", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} actions={{ updateBranding }} />);

    fireEvent.change(screen.getByRole("textbox", { name: /hero image url/i }), {
      target: { value: "https://x/hero.jpg" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(
        expect.objectContaining({ logoUrl: "https://x/logo.png", heroUrl: "https://x/hero.jpg", authPrimaryColor: "#ff0000" }),
      ),
    );
  });

  it("toggles authShowPoweredBy", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} actions={{ updateBranding }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /powered by/i }));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(expect.objectContaining({ authShowPoweredBy: false })),
    );
  });
});
```

- [ ] **Run — confirm it fails:** `pnpm test -- --run --pool=forks branding-form`
- [ ] **Implement.** Create `apps/platform/src/app/orgs/[orgId]/settings/branding-form.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { BrandingInput } from "./actions";

interface BrandingFormProps {
  initialValues: BrandingInput;
  actions: {
    updateBranding: (input: BrandingInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function BrandingForm({ initialValues, actions }: BrandingFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [logoUrl, setLogoUrl] = useState(initialValues.logoUrl ?? "");
  const [heroUrl, setHeroUrl] = useState(initialValues.heroUrl ?? "");
  const [authLogoUrl, setAuthLogoUrl] = useState(initialValues.authLogoUrl ?? "");
  const [authPrimaryColor, setAuthPrimaryColor] = useState(initialValues.authPrimaryColor ?? "");
  const [authLegalCopy, setAuthLegalCopy] = useState(initialValues.authLegalCopy ?? "");
  const [authShowPoweredBy, setAuthShowPoweredBy] = useState(initialValues.authShowPoweredBy);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await actions.updateBranding({
        logoUrl: logoUrl.trim() || null,
        heroUrl: heroUrl.trim() || null,
        authLogoUrl: authLogoUrl.trim() || null,
        authPrimaryColor: authPrimaryColor.trim() || null,
        authLegalCopy: authLegalCopy.trim() || null,
        authShowPoweredBy,
      });
      if (result.success) {
        setSuccess(true);
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update branding");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>Branding updated</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Logo URL</legend>
        <input
          type="url"
          aria-label="Logo URL"
          className="input input-bordered w-full bg-base-200"
          value={logoUrl}
          onChange={(e) => setLogoUrl(e.target.value)}
          placeholder="https://example.com/logo.png"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Hero Image URL</legend>
        <input
          type="url"
          aria-label="Hero Image URL"
          className="input input-bordered w-full bg-base-200"
          value={heroUrl}
          onChange={(e) => setHeroUrl(e.target.value)}
          placeholder="https://example.com/hero.jpg"
          disabled={isPending}
        />
      </fieldset>

      <div className="divider text-xs">Auth page branding</div>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Logo URL</legend>
        <input
          type="url"
          aria-label="Auth Logo URL"
          className="input input-bordered w-full bg-base-200"
          value={authLogoUrl}
          onChange={(e) => setAuthLogoUrl(e.target.value)}
          placeholder="https://example.com/auth-logo.png"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Primary Color (hex)</legend>
        <input
          type="text"
          aria-label="Auth Primary Color"
          className="input input-bordered w-full bg-base-200"
          value={authPrimaryColor}
          onChange={(e) => setAuthPrimaryColor(e.target.value)}
          placeholder="#ff0000"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth Legal Copy</legend>
        <textarea
          aria-label="Auth Legal Copy"
          className="textarea textarea-bordered w-full bg-base-200"
          value={authLegalCopy}
          onChange={(e) => setAuthLegalCopy(e.target.value)}
          maxLength={2000}
          rows={3}
          disabled={isPending}
        />
      </fieldset>

      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={authShowPoweredBy}
          onChange={(e) => setAuthShowPoweredBy(e.target.checked)}
          disabled={isPending}
          aria-label="Show Powered by PlayaOS"
        />
        <span className="label-text">Show &ldquo;Powered by PlayaOS&rdquo;</span>
      </label>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks branding-form`
- [ ] **Commit:** `git commit -am "feat(platform): org settings Branding form (logo/hero + auth branding)"`

---

## Task 7 — Plan card (read-only) + Custom domain form

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/plan-card.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/plan-card.test.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/custom-domain-form.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/custom-domain-form.test.tsx` (new)

- [ ] **Write the failing tests.** Create `apps/platform/src/app/orgs/[orgId]/settings/plan-card.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlanCard } from "./plan-card";

describe("PlanCard", () => {
  it("renders plan + expiry read-only with no inputs or buttons", () => {
    render(<PlanCard plan="pro" planExpiresAt="2026-12-31T00:00:00.000Z" />);
    expect(screen.getByText(/pro/i)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("handles a null expiry", () => {
    render(<PlanCard plan="free" planExpiresAt={null} />);
    expect(screen.getByText(/free/i)).toBeInTheDocument();
  });
});
```

Create `apps/platform/src/app/orgs/[orgId]/settings/custom-domain-form.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CustomDomainForm } from "./custom-domain-form";

describe("CustomDomainForm", () => {
  it("submits customDomain + authCustomDomain via the injected action", async () => {
    const saveCustomDomain = vi.fn().mockResolvedValue({ success: true });
    render(
      <CustomDomainForm
        initialValues={{ customDomain: "foo.example", authCustomDomain: null }}
        actions={{ saveCustomDomain }}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: /^custom domain/i }), {
      target: { value: "bar.example" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /auth custom domain/i }), {
      target: { value: "auth.bar.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() =>
      expect(saveCustomDomain).toHaveBeenCalledWith({
        customDomain: "bar.example",
        authCustomDomain: "auth.bar.example",
      }),
    );
  });
});
```

- [ ] **Run — confirm both fail:** `pnpm test -- --run --pool=forks "plan-card|custom-domain-form"`
- [ ] **Implement `plan-card.tsx`.** Create `apps/platform/src/app/orgs/[orgId]/settings/plan-card.tsx`:

```tsx
interface PlanCardProps {
  plan: string | null;
  planExpiresAt: string | null;
}

export function PlanCard({ plan, planExpiresAt }: PlanCardProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-base-content/60 text-sm">Current plan:</span>
        <span className="badge badge-primary badge-lg capitalize">{plan ?? "free"}</span>
      </div>
      {planExpiresAt && (
        <p className="text-base-content/60 text-sm">
          Renews / expires {new Date(planExpiresAt).toLocaleDateString()}
        </p>
      )}
      <p className="text-base-content/60 text-xs">Upgrades and billing are managed separately.</p>
    </div>
  );
}
```

- [ ] **Implement `custom-domain-form.tsx`.** Create `apps/platform/src/app/orgs/[orgId]/settings/custom-domain-form.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import type { CustomDomainInput } from "./actions";

interface CustomDomainFormProps {
  initialValues: { customDomain: string | null; authCustomDomain: string | null };
  actions: {
    saveCustomDomain: (input: CustomDomainInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function CustomDomainForm({ initialValues, actions }: CustomDomainFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [customDomain, setCustomDomain] = useState(initialValues.customDomain ?? "");
  const [authCustomDomain, setAuthCustomDomain] = useState(initialValues.authCustomDomain ?? "");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await actions.saveCustomDomain({
        customDomain: customDomain.trim(),
        authCustomDomain: authCustomDomain.trim() || null,
      });
      if (result.success) {
        setSuccess(true);
        router.refresh();
      } else {
        setError(result.error ?? "Failed to save custom domain");
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>Custom domain saved</span>
        </div>
      )}

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Custom domain</legend>
        <input
          type="text"
          aria-label="Custom domain"
          className="input input-bordered w-full bg-base-200"
          value={customDomain}
          onChange={(e) => setCustomDomain(e.target.value)}
          placeholder="camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Auth custom domain</legend>
        <input
          type="text"
          aria-label="Auth custom domain"
          className="input input-bordered w-full bg-base-200"
          value={authCustomDomain}
          onChange={(e) => setAuthCustomDomain(e.target.value)}
          placeholder="auth.camp.example.com"
          disabled={isPending}
        />
      </fieldset>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks "plan-card|custom-domain-form"`
- [ ] **Commit:** `git commit -am "feat(platform): org settings Plan card (read-only) + Custom domain form"`

---

## Task 8 — Sign-in toggles section

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/sign-in-toggles.tsx` (new)
- `apps/platform/src/app/orgs/[orgId]/settings/sign-in-toggles.test.tsx` (new)

- [ ] **Write the failing test.** Create `apps/platform/src/app/orgs/[orgId]/settings/sign-in-toggles.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SignInToggles } from "./sign-in-toggles";

describe("SignInToggles", () => {
  const initial = { googleEnabled: false, appleEnabled: false, passkeysEnabled: false };

  it("saves the updated google toggle via the injected action", async () => {
    const saveSignInOptions = vi.fn().mockResolvedValue({ success: true });
    render(<SignInToggles initialValues={initial} actions={{ saveSignInOptions }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /google/i }));
    await waitFor(() =>
      expect(saveSignInOptions).toHaveBeenCalledWith(
        expect.objectContaining({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false }),
      ),
    );
  });

  it("surfaces an action error", async () => {
    const saveSignInOptions = vi.fn().mockResolvedValue({ success: false, error: "boom" });
    render(<SignInToggles initialValues={initial} actions={{ saveSignInOptions }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /apple/i }));
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });
});
```

- [ ] **Run — confirm it fails:** `pnpm test -- --run --pool=forks sign-in-toggles`
- [ ] **Implement.** Create `apps/platform/src/app/orgs/[orgId]/settings/sign-in-toggles.tsx`:

```tsx
"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import type { SignInInput } from "./actions";

interface SignInTogglesProps {
  initialValues: SignInInput;
  actions: {
    saveSignInOptions: (input: SignInInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function SignInToggles({ initialValues, actions }: SignInTogglesProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [google, setGoogle] = useState(initialValues.googleEnabled);
  const [apple, setApple] = useState(initialValues.appleEnabled);
  const [passkeys, setPasskeys] = useState(initialValues.passkeysEnabled);

  const save = (next: SignInInput) => {
    setError(null);
    startTransition(async () => {
      const result = await actions.saveSignInOptions(next);
      if (result.success) {
        router.refresh();
      } else {
        setError(result.error ?? "Failed to update sign-in options");
      }
    });
  };

  const handleGoogle = (checked: boolean) => {
    setGoogle(checked);
    save({ googleEnabled: checked, appleEnabled: apple, passkeysEnabled: passkeys });
  };
  const handleApple = (checked: boolean) => {
    setApple(checked);
    save({ googleEnabled: google, appleEnabled: checked, passkeysEnabled: passkeys });
  };
  const handlePasskeys = (checked: boolean) => {
    setPasskeys(checked);
    save({ googleEnabled: google, appleEnabled: apple, passkeysEnabled: checked });
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={google}
          onChange={(e) => handleGoogle(e.target.checked)}
          disabled={isPending}
          aria-label="Google Sign-In enabled"
        />
        <span className="label-text">Google Sign-In</span>
      </label>
      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={apple}
          onChange={(e) => handleApple(e.target.checked)}
          disabled={isPending}
          aria-label="Apple Sign-In enabled"
        />
        <span className="label-text">Apple Sign-In</span>
      </label>

      <div className="divider text-xs">Advanced sign-in options</div>

      <label className="label cursor-pointer justify-start gap-3">
        <input
          type="checkbox"
          className="toggle toggle-primary"
          checked={passkeys}
          onChange={(e) => handlePasskeys(e.target.checked)}
          disabled={isPending}
          aria-label="Passkey Sign-In enabled"
        />
        <span className="label-text">Passkey Sign-In (WebAuthn)</span>
      </label>
      <p className="text-base-content/60 text-sm">
        Providers are off by default; enable only after configuring them in the Supabase Dashboard.
      </p>
    </div>
  );
}
```

- [ ] **Run — confirm green:** `pnpm test -- --run --pool=forks sign-in-toggles`
- [ ] **Commit:** `git commit -am "feat(platform): org settings Sign-in toggles section"`

---

## Task 9 — Wire the settings page (server component) + final verification

**Files:**
- `apps/platform/src/app/orgs/[orgId]/settings/page.tsx` (replace stub)

- [ ] **Replace the stub.** Overwrite `apps/platform/src/app/orgs/[orgId]/settings/page.tsx`:

```tsx
import { Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { updateBranding, updateGeneral, saveCustomDomain, saveSignInOptions } from "./actions";
import { BrandingForm } from "./branding-form";
import { CustomDomainForm } from "./custom-domain-form";
import { getOrgSettings, getSignInOptions } from "./data";
import { GeneralForm } from "./general-form";
import { PlanCard } from "./plan-card";
import { SignInToggles } from "./sign-in-toggles";

export const dynamic = "force-dynamic";

interface OrgSettingsProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgSettingsPage({ params }: OrgSettingsProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Organization Settings" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const [settings, signIn] = await Promise.all([getOrgSettings(orgId), getSignInOptions(orgId)]);
  if (!settings) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Organization Settings" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Organization Settings" subtitle={settings.name} className="mb-6" />

      <div className="space-y-6">
        <Card title="General" className="shadow-sm">
          <GeneralForm
            initialValues={{
              name: settings.name,
              slug: settings.slug,
              description: settings.description,
              tagline: settings.tagline,
            }}
            actions={{ updateGeneral: (input) => updateGeneral(orgId, input) }}
          />
        </Card>

        <Card title="Branding" className="shadow-sm">
          <BrandingForm
            initialValues={{
              logoUrl: settings.logoUrl,
              heroUrl: settings.heroUrl,
              authLogoUrl: settings.authLogoUrl,
              authPrimaryColor: settings.authPrimaryColor,
              authLegalCopy: settings.authLegalCopy,
              authShowPoweredBy: settings.authShowPoweredBy,
            }}
            actions={{ updateBranding: (input) => updateBranding(orgId, input) }}
          />
        </Card>

        <Card title="Plan" className="shadow-sm">
          <PlanCard plan={settings.plan} planExpiresAt={settings.planExpiresAt} />
        </Card>

        <Card title="Custom Domain" className="shadow-sm">
          <CustomDomainForm
            initialValues={{ customDomain: settings.customDomain, authCustomDomain: settings.authCustomDomain }}
            actions={{ saveCustomDomain: (input) => saveCustomDomain(orgId, input) }}
          />
        </Card>

        <Card title="Sign-in" className="shadow-sm">
          <SignInToggles
            initialValues={signIn}
            actions={{ saveSignInOptions: (input) => saveSignInOptions(orgId, input) }}
          />
        </Card>
      </div>
    </div>
  );
}
```

- [ ] **Full verification suite** (per CLAUDE.md "Before pushing"):
  - `npx biome check` — 0 errors (run `--write` first to autofix formatting).
  - `pnpm test -- --run --pool=forks` — all green (the known pre-existing DB/email-env failures listed in CLAUDE.md aside).
  - `pnpm build:packages` — rebuild workspace packages.
  - `pnpm --filter @playa-os/platform run build` — platform RSC/Turbopack build (catches missing `"use client"`, RSC-boundary, and `server-only` violations).
  - `pnpm --filter @playa-os/portal run build` — confirm the auth-sign-in refactor + db schema change didn't break the portal.
- [ ] **Commit:** `git commit -am "feat(platform): wire /orgs/[orgId]/settings page (General/Branding/Plan/Domain/Sign-in)"`

---

## Notes for the executor

- **ADR check:** the `camp_settings` PK change is a schema-shape decision (new composite PK pattern) — per CLAUDE.md, consider whether an ADR is warranted. It's a contained per-org-correctness fix following existing multi-tenant conventions; if you judge it ADR-shaped, ship `docs/decisions/NNN-camp-settings-composite-pk.md` in Task 1's commit, otherwise add `[no-adr]` with a one-line reason to that commit body.
- **`requireOrgAccess` dependency:** this slice imports `requireOrgAccess` from `apps/platform/src/lib/platform-auth.ts`, which is **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1). If that slice has not landed yet, add the helper there first (or copy its Task 1 verbatim). Do NOT redefine it here.
- **No `getDefaultOrgId` callers left behind:** after Task 2, `grep -rn "getDefaultOrgId" packages/ apps/` should show no remaining `auth-sign-in` references (other unrelated callers, if any, are out of scope).
- **Caches:** the platform uses `router.refresh()` after mutations (no `invalidate.*` layer in apps/platform) — consistent with the existing platform forms.
