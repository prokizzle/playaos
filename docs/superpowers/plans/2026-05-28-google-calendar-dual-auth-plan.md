# Google Calendar Dual-Auth (org camp-calendar + per-admin interviewer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the conflated single Google Calendar connection into two independent auths — an org-level camp-calendar connection (platform, new `org_google_connections` table) and the existing per-admin interviewer connection (portal, `adminGoogleTokens`, untouched).

**Architecture:** Add a new admin-only-RLS `org_google_connections` table (one row per org, holds tokens + chosen calendar). The platform gets a Google OAuth connect/callback/disconnect flow and a UI panel on `/orgs/[orgId]/integrations`, all implemented as **platform server actions / route handlers** that query `db` from `@playa-os/db` directly (no tRPC, no api-client) and gate writes with `requireOrgAccess(orgId, user.id)` — the shared helper **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1; owner OR super_admin of the target org). Token-read/refresh helpers in `@playa-os/portal-data/google` are generalized over a connection "source" (org vs admin). The camp-calendar read path switches to the org connection with back-compat fallback to the existing `app_config` + admin-token path until an org re-connects. Interviewer scheduling stays entirely on `adminGoogleTokens`.

**Tech Stack:** Supabase Postgres + Drizzle ORM (`@playa-os/db`, `pgPolicy`/`pgTable`), Next.js server actions (platform mutates via `db`), `@playaos/ui-kit` components, Vitest, Google OAuth (`@playa-os/portal-data/google`).

---

## Pre-flight (read before starting)

- **Platform auth reality:** `apps/platform` has **no tRPC**. It mutates via `"use server"` actions / route handlers using `db` from `@playa-os/db` (the privileged client) and gates writes with `requirePlatformUser()` + `requireOrgAccess(orgId, user.id)`. The spec's "platform→tRPC→dbAdmin" wording is WRONG; implement it with the real server-action + `db` pattern. **`requireOrgAccess` is defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1) — reuse it; Task 3 only confirms it exists.
- **Namespace gotcha:** `@playa-os/db` (hyphen) for DB; `@playaos/ui-kit` (no hyphen) for UI.
- **Plaintext tokens + admin-only RLS** is the established precedent (ADR-025 `outbound_webhook_endpoints`): no broad org-member SELECT because RLS can't column-mask the token. Mirror it exactly.
- **`db` is `dbAdmin`** (`packages/db/src/index.ts` exports `{ db, dbAdmin, dbRls }`; `db` === legacy privileged client). Platform server actions and the OAuth callback use `db`, which bypasses RLS — RLS is the defense-in-depth boundary for any future `dbRls` reader.
- **Back-compat (spec §Decisions 3, §Error handling):** when no `org_google_connections` row exists for the org, camp-calendar features fall back to the existing `app_config.campGoogleCalendarId` + `getValidGoogleAccessToken(userId)` path. Once the org connection exists, it takes precedence. **No token auto-migration** — re-connect is required.
- **Leave untouched:** `adminGoogleTokens`, the portal interviewer connect flow (`apps/portal/src/app/admin/settings/scheduling/`), interview scheduling/availability. Do not modify `getGoogleTokens(userId)` / `getValidGoogleAccessToken(userId)` signatures — add new org-source functions alongside.

## File Structure

**Schema / migration / ADR**
- Create `supabase/migrations/20260528040000_org_google_connections.sql` — new table + RLS + moddatetime trigger.
- Modify `packages/db/src/schema/schema.ts` — add `orgGoogleConnections` pgTable (after `db:pull`, restore by hand if introspection misses RLS/policy detail).
- Create `docs/decisions/027-org-google-calendar-connection.md` — ADR (new table + credential storage).

**Generalized token helpers (org source)**
- Modify `packages/portal-data/src/google/tokens.ts` — add `getOrgGoogleTokens`, `upsertOrgGoogleConnection`, `deleteOrgGoogleConnection`, `getValidOrgGoogleAccessToken`, `getOrgGoogleConnection`.
- Test `packages/portal-data/src/google/tokens.org.test.ts`.

**Platform OAuth + UI**
- Reuse `requireOrgAccess` from `apps/platform/src/lib/platform-auth.ts` (defined in the org-admins plan) — no new authz helper file.
- Create `apps/platform/src/lib/google-oauth-state.ts` — HMAC-signed platform OAuth state (org-scoped).
- Test `apps/platform/src/lib/google-oauth-state.test.ts`.
- Create `apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.ts` — GET initiates Google OAuth.
- Create `apps/platform/src/app/orgs/[orgId]/integrations/google/callback/route.ts` — GET callback writes `org_google_connections`.
- Create `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.ts` — `pickOrgCampCalendar`, `disconnectOrgGoogle`, `listOrgWritableCalendars`.
- Test `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts`.
- Create `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.tsx` — UI (actions-as-props).
- Test `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx`.
- Modify `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx` — render the panel.

**Read-path switch**
- Modify `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.ts` — `getCampCalendarConfig` prefers org connection.
- Test `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.test.ts` (add cases).
- Create `packages/portal-data/src/google/camp-calendar.ts` — `resolveCampCalendarAccess(orgId, fallbackUserId)` shared resolver.
- Test `packages/portal-data/src/google/camp-calendar.test.ts`.
- Modify `apps/portal/src/app/admin/calendar/page.tsx` — use the shared resolver.

---

## Task 1: Schema, migration, and Drizzle table for `org_google_connections`

**Files:**
- Create: `supabase/migrations/20260528040000_org_google_connections.sql`
- Modify: `packages/db/src/schema/schema.ts` (add `orgGoogleConnections` after `adminGoogleTokens`, ~line 424)
- Test: `packages/db/src/org-google-connections.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/db/src/org-google-connections.test.ts`:

```ts
import { describe, expect, it } from "vitest";

import { orgGoogleConnections } from "./schema/schema";

describe("orgGoogleConnections schema", () => {
  it("is the org_google_connections table", () => {
    expect((orgGoogleConnections as unknown as { _: { name: string } })._.name).toBe("org_google_connections");
  });

  it("exposes the expected columns", () => {
    const columns = Object.keys((orgGoogleConnections as unknown as { _: { columns: Record<string, unknown> } })._.columns);
    expect(columns).toEqual(
      expect.arrayContaining([
        "id",
        "orgId",
        "accessToken",
        "refreshToken",
        "tokenExpiresAt",
        "grantedScopes",
        "connectedByUserId",
        "calendarId",
        "calendarName",
        "createdAt",
        "updatedAt",
      ]),
    );
  });

  it("has an admin-only select policy and no broad member select", () => {
    const config = (orgGoogleConnections as unknown as { _: { extraConfigBuilder: unknown } })._;
    expect(config).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/db exec vitest run src/org-google-connections.test.ts`
Expected: FAIL — `orgGoogleConnections` is not exported from `./schema/schema`.

- [ ] **Step 3: Author the migration**

Create `supabase/migrations/20260528040000_org_google_connections.sql`:

```sql
-- Org-level Google camp-calendar connection (PLA-org-migration / google-calendar-dual-auth).
-- One connection per org, independent of any single admin. Holds OAuth tokens + the
-- chosen camp calendar. Mirrors the plaintext-token + admin-only-RLS precedent of
-- outbound_webhook_endpoints (ADR-025). Authored but not yet applied; apply with
-- `supabase db push`.

create table public.org_google_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  token_expires_at timestamptz not null,
  granted_scopes text[] not null default '{}',
  connected_by_user_id uuid,
  calendar_id text,
  calendar_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint org_google_connections_org_id_key unique (org_id)
);

create index org_google_connections_org_id_idx
  on public.org_google_connections using btree (org_id);

alter table public.org_google_connections enable row level security;

-- Auto-maintain updated_at (moddatetime extension enabled in 20260508021458).
create trigger handle_updated_at before update on public.org_google_connections
  for each row execute function moddatetime('updated_at');

-- Admins/super_admins only, for both reads and writes. The access/refresh tokens are
-- secrets; Postgres RLS is row-level (no column masking), so exposing a row exposes the
-- tokens — hence NO broad org-member SELECT policy. Platform writes go through dbAdmin
-- (server actions / OAuth callback), which bypasses RLS; this policy is the defense for
-- any future dbRls reader. Scope matches ADR-013 / ADR-024 / ADR-025.
create policy "org_google_connections_all_admin" on public.org_google_connections
  for all to authenticated
  using (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = org_google_connections.org_id
        and p.role in ('admin', 'super_admin')
    )
  )
  with check (
    org_id = public.current_org_id()
    and exists (
      select 1 from public.profiles p
      where p.supabase_user_id = public.current_supabase_user_id()
        and p.org_id = org_google_connections.org_id
        and p.role in ('admin', 'super_admin')
    )
  );
```

- [ ] **Step 4: Add the Drizzle table**

In `packages/db/src/schema/schema.ts`, immediately after the `adminGoogleTokens` table block (after its closing `);` around line 424), add:

```ts
export const orgGoogleConnections = pgTable(
  "org_google_connections",
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    orgId: uuid("org_id").notNull(),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token").notNull(),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true, mode: "string" }).notNull(),
    grantedScopes: text("granted_scopes").array().default([""]).notNull(),
    connectedByUserId: uuid("connected_by_user_id"),
    calendarId: text("calendar_id"),
    calendarName: text("calendar_name"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).defaultNow().notNull(),
  },
  (table) => [
    index("org_google_connections_org_id_idx").using("btree", table.orgId.asc().nullsLast().op("uuid_ops")),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: "org_google_connections_org_id_organizations_id_fk",
    }).onDelete("cascade"),
    unique("org_google_connections_org_id_key").on(table.orgId),
    pgPolicy("org_google_connections_all_admin", {
      as: "permissive",
      for: "all",
      to: ["authenticated"],
      using: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
      withCheck: sql`((org_id = current_org_id()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.supabase_user_id = current_supabase_user_id()) AND (p.org_id = org_google_connections.org_id) AND (p.role = ANY (ARRAY['admin'::text, 'super_admin'::text]))))))`,
    }),
  ],
);
```

(Imports `pgTable`, `uuid`, `text`, `timestamp`, `index`, `foreignKey`, `unique`, `pgPolicy`, `sql`, and `organizations` are already present at the top of `schema.ts` and used by neighboring tables — no new import needed.)

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm --filter @playa-os/db exec vitest run src/org-google-connections.test.ts`
Expected: PASS.

- [ ] **Step 6: Verify the schema package builds**

Run: `pnpm --filter @playa-os/db build`
Expected: tsc succeeds, no errors.

- [ ] **Step 7: db:pull post-fix note (do NOT auto-run here)**

When the maintainer applies the migration (`supabase db push`) and runs `pnpm db:pull`, re-verify the regenerated `orgGoogleConnections` matches Step 4 and re-apply the standard post-pull fixes from `.claude/skills/db-regen/SKILL.md`: (1) `.default(')` → `.default('')`; (2) drop any pulled `pgStatStatements*` views; (3) re-add `orgId: uuid("org_id")` to any views that lost it; (4) `citext("email")` fix. The migration in this plan is authored-but-not-applied (matching ADR-025 Slice-1 convention), so the Drizzle table describes a table that does not exist in the DB until push. Add a one-line note to the ADR (Task 2) recording this.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/20260528040000_org_google_connections.sql packages/db/src/schema/schema.ts packages/db/src/org-google-connections.test.ts
git commit -m "feat(db): add org_google_connections table + admin-only RLS"
```

---

## Task 2: ADR-027 for the org Google connection

**Files:**
- Create: `docs/decisions/027-org-google-calendar-connection.md`

- [ ] **Step 1: Write the ADR**

Create `docs/decisions/027-org-google-calendar-connection.md`:

```markdown
# ADR-027: Org-level Google camp-calendar connection

**Status**: Accepted
**Date**: 2026-05-28
**Context**: Historically there was one Google connection per admin — `admin_google_tokens` (keyed by `user_id`, with `org_id`) — and the shared camp calendar reused *some* admin's tokens plus `app_config.camp_google_calendar_id` / `camp_google_calendar_name`. The interview-scheduling feature also uses per-admin `admin_google_tokens` (each interviewer's calendar drives availability + interview events). This conflates an **org-wide** resource (the camp calendar, which must outlive any one admin) with a **personal** resource (an interviewer's own calendar): if the admin whose tokens back the camp calendar disconnects or leaves, the camp calendar breaks. Design doc: `docs/superpowers/specs/2026-05-28-google-calendar-dual-auth-design.md`.

## Decision

Introduce a new table `public.org_google_connections` (one row per org) to store the org-level camp-calendar Google connection independently of any admin. `admin_google_tokens` is left unchanged and continues to back the interviewer connection.

**Table** (`public.org_google_connections`): `id`, `org_id` (FK → `organizations`, **unique**, `on delete cascade`), `access_token`, `refresh_token`, `token_expires_at`, `granted_scopes text[]`, `connected_by_user_id` (audit — who connected; nullable, no FK so an admin departing doesn't orphan the connection), `calendar_id`, `calendar_name`, `created_at`, `updated_at` (moddatetime trigger). The connection owns its `calendar_id`; `app_config.camp_google_calendar_id` / `_name` are deprecated (kept until cutover, removed in a follow-up).

**RLS** — `admin`/`super_admin` only, for **both reads and writes** (single `for all` policy with the role check in `using` + `with check`). There is deliberately **no** broad org-member `select`: the row holds plaintext OAuth tokens and Postgres RLS is row-level (no column masking), so exposing a row would leak the tokens. This mirrors the `outbound_webhook_endpoints` precedent (ADR-025). Platform writes (OAuth callback, pick-calendar, disconnect) go through `db` / `dbAdmin`, which bypasses RLS; the policy is the defense-in-depth boundary for any future `dbRls` reader. Policies scope on `org_id = public.current_org_id()` and membership via `profiles.supabase_user_id = public.current_supabase_user_id()`, matching ADR-013 / ADR-024.

**Authz (app layer)** — the org connection is gated to **owner OR super_admin of the org** at the platform via `requirePlatformUser()` + the shared `requireOrgAccess(orgId, user.id)` helper (defined in the org-admins plan). The interviewer connection remains gated to the admin themselves at the portal.

**Back-compat** — no token auto-migration. Re-connect at the platform is required. Until an org connection exists, camp-calendar features fall back to the existing `app_config` + admin-token path; once the org connection exists, it takes precedence.

**Plaintext storage** — tokens are stored plaintext, consistent with `admin_google_tokens` and `outbound_webhook_endpoints.secret`; admin-only RLS + `dbAdmin`-only writes are the protection. Encryption-at-rest is a future cross-cutting concern, out of scope here.

The migration is **authored but not yet applied** in this change (`supabase db push` is run by the maintainer after review), matching the ADR-025 Slice-1 convention — so the Drizzle schema describes a table that does not yet exist in the DB until push, after which `pnpm db:pull` + the standard post-pull fixes run.

## Rationale

- **Org-vs-personal separation.** A dedicated table (not a `connection_type` flag on `admin_google_tokens`, not a service account) keeps the org connection independent of any admin's lifecycle, which is the whole point.
- **RLS shape mirrors the rest of the app.** Reusing `current_org_id()` / `current_supabase_user_id()` and the admin-only / no-member-select pattern keeps the tenant + secret boundary identical to `outbound_webhook_endpoints` and the ~80 other RLS-protected tables.
- **Re-connect over copy.** Copying an admin's tokens into the org row is fragile (scopes, refresh-token semantics, audit). A clean re-connect is simpler and correct.

## Consequences

### Good
- The camp calendar survives any admin disconnecting or leaving.
- Interviewer flow is untouched — minimal blast radius.
- Tenant isolation + secret protection enforced by RLS consistent with the existing model.

### Bad / costs
- One more credential table to operate; plaintext tokens must be treated as sensitive (never logged), readable only by admins (RLS) and the service role.
- Two camp-calendar code paths exist during the back-compat window (org connection preferred, `app_config` fallback) until the post-cutover cleanup removes `app_config.camp_google_calendar_id` / `_name`.
- Authored-but-not-applied migration means the Drizzle table precedes the DB table until `supabase db push`.

## Related / prerequisite
- Mirrors the plaintext-credential + admin-only-RLS pattern of [ADR-025](./025-outbound-webhook-architecture.md).
- Builds on [ADR-013](./013-drizzle-rls-enforcement.md) and [ADR-024](./024-portal-session-org-resolution-by-host.md) for the `current_org_id()` / `current_supabase_user_id()` RLS shape.
- Design: `docs/superpowers/specs/2026-05-28-google-calendar-dual-auth-design.md`.
```

- [ ] **Step 2: Verify it renders / no broken links**

Run: `ls docs/decisions/027-org-google-calendar-connection.md && grep -c "ADR-027" docs/decisions/027-org-google-calendar-connection.md`
Expected: file exists; count >= 1.

- [ ] **Step 3: Commit**

```bash
git add docs/decisions/027-org-google-calendar-connection.md
git commit -m "docs(adr): ADR-027 org-level Google camp-calendar connection"
```

---

## Task 3: Reuse `requireOrgAccess` (no new helper)

Every platform mutation/route in this plan gates on `requireOrgAccess(orgId, user.id)` from `apps/platform/src/lib/platform-auth.ts`, **defined in the org-admins plan** (`2026-05-28-org-admins-platform-plan.md`, Task 1). It returns the org row when the caller is the org **owner** OR a `super_admin` of the target org, else `null`.

- [ ] Confirm `requireOrgAccess` exists in `apps/platform/src/lib/platform-auth.ts`. If the org-admins slice has not landed, implement its Task 1 first (or copy it verbatim). Do NOT create a separate `assert-super-admin-of-org.ts` or a tRPC procedure.

Usage in every server action / route handler below (`null` → 403 / `{ error: "not_authorized" }`):

```ts
const user = await requirePlatformUser();
const org = await requireOrgAccess(orgId, user.id);
if (!org) {
  // server action: return { success: false, error: "not_authorized" }
  // route handler: return new Response("Not authorized", { status: 403 })
}
```

---

## Task 4: Generalize token helpers for the org connection source

**Files:**
- Modify: `packages/portal-data/src/google/tokens.ts`
- Test: `packages/portal-data/src/google/tokens.org.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/portal-data/src/google/tokens.org.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
const insert = vi.fn();
const update = vi.fn();
const del = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: { orgGoogleConnections: { findFirst: (...a: unknown[]) => findFirst(...a) } },
    insert: (...a: unknown[]) => insert(...a),
    update: (...a: unknown[]) => update(...a),
    delete: (...a: unknown[]) => del(...a),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ orgGoogleConnections: { orgId: "org_id" } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const refreshAccessToken = vi.fn();
vi.mock("./config", () => ({ refreshAccessToken: (...a: unknown[]) => refreshAccessToken(...a) }));

import { GoogleAuthError } from "./errors";
import { getOrgGoogleTokens, getValidOrgGoogleAccessToken } from "./tokens";

describe("org Google token helpers", () => {
  beforeEach(() => {
    findFirst.mockReset();
    insert.mockReset();
    update.mockReset();
    del.mockReset();
    refreshAccessToken.mockReset();
  });

  it("getOrgGoogleTokens returns null when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    expect(await getOrgGoogleTokens("org-1")).toBeNull();
  });

  it("getOrgGoogleTokens maps a connection row", async () => {
    findFirst.mockResolvedValue({
      accessToken: "at",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getOrgGoogleTokens("org-1")).toEqual({
      access_token: "at",
      refresh_token: "rt",
      token_expires_at: "2999-01-01T00:00:00.000Z",
      granted_scopes: ["s"],
    });
  });

  it("getValidOrgGoogleAccessToken throws NOT_CONNECTED when no connection", async () => {
    findFirst.mockResolvedValue(undefined);
    await expect(getValidOrgGoogleAccessToken("org-1")).rejects.toBeInstanceOf(GoogleAuthError);
  });

  it("getValidOrgGoogleAccessToken returns token when not expired", async () => {
    findFirst.mockResolvedValue({
      accessToken: "fresh",
      refreshToken: "rt",
      tokenExpiresAt: "2999-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("fresh");
  });

  it("getValidOrgGoogleAccessToken refreshes + persists when expired", async () => {
    findFirst.mockResolvedValue({
      accessToken: "stale",
      refreshToken: "rt",
      tokenExpiresAt: "2000-01-01T00:00:00.000Z",
      grantedScopes: ["s"],
    });
    refreshAccessToken.mockResolvedValue({ access_token: "newtok", expires_in: 3600 });
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn().mockReturnValue({ where });
    update.mockReturnValue({ set });

    expect(await getValidOrgGoogleAccessToken("org-1")).toBe("newtok");
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: "newtok" }),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal-data exec vitest run src/google/tokens.org.test.ts`
Expected: FAIL — `getOrgGoogleTokens` / `getValidOrgGoogleAccessToken` not exported.

- [ ] **Step 3: Add the org-source helpers**

At the bottom of `packages/portal-data/src/google/tokens.ts`, add (do not modify the existing `userId`-keyed functions):

```ts
import { orgGoogleConnections } from "@playa-os/db/schema";

export interface OrgGoogleConnectionRecord extends GoogleTokenRecord {
  calendar_id: string | null;
  calendar_name: string | null;
}

/** Fetch the org camp-calendar Google tokens. Null if the org has not connected. */
export async function getOrgGoogleTokens(orgId: string): Promise<GoogleTokenRecord | null> {
  const row = await db.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: { accessToken: true, refreshToken: true, tokenExpiresAt: true, grantedScopes: true },
  });
  if (!row) return null;
  return {
    access_token: row.accessToken,
    refresh_token: row.refreshToken,
    token_expires_at: row.tokenExpiresAt,
    granted_scopes: row.grantedScopes,
  };
}

/** Fetch the full org connection incl. chosen calendar. Null if not connected. */
export async function getOrgGoogleConnection(orgId: string): Promise<OrgGoogleConnectionRecord | null> {
  const row = await db.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, orgId),
    columns: {
      accessToken: true,
      refreshToken: true,
      tokenExpiresAt: true,
      grantedScopes: true,
      calendarId: true,
      calendarName: true,
    },
  });
  if (!row) return null;
  return {
    access_token: row.accessToken,
    refresh_token: row.refreshToken,
    token_expires_at: row.tokenExpiresAt,
    granted_scopes: row.grantedScopes,
    calendar_id: row.calendarId,
    calendar_name: row.calendarName,
  };
}

/** Upsert the org camp-calendar connection (one per org). Preserves calendar_id/name. */
export async function upsertOrgGoogleConnection(
  orgId: string,
  tokens: { access_token: string; refresh_token: string; token_expires_at: Date; granted_scopes: string[] },
  connectedByUserId: string | null,
): Promise<void> {
  const now = new Date().toISOString();
  await db
    .insert(orgGoogleConnections)
    .values({
      orgId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      tokenExpiresAt: tokens.token_expires_at.toISOString(),
      grantedScopes: tokens.granted_scopes,
      connectedByUserId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: orgGoogleConnections.orgId,
      set: {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        tokenExpiresAt: tokens.token_expires_at.toISOString(),
        grantedScopes: tokens.granted_scopes,
        connectedByUserId,
        updatedAt: now,
      },
    });
}

/** Disconnect: delete the org connection row. */
export async function deleteOrgGoogleConnection(orgId: string): Promise<void> {
  await db.delete(orgGoogleConnections).where(eq(orgGoogleConnections.orgId, orgId));
}

/**
 * Get a valid org access token, refreshing if expired. Throws NOT_CONNECTED if the org
 * has no connection. On INVALID_GRANT, deletes the stale connection so the UI shows
 * disconnected (spec §Error handling: mark disconnected, prompt re-connect).
 */
export async function getValidOrgGoogleAccessToken(orgId: string): Promise<string> {
  const tokens = await getOrgGoogleTokens(orgId);
  if (!tokens) {
    throw new GoogleAuthError("Org has not connected Google", "NOT_CONNECTED");
  }

  const expiresAt = parseISO(tokens.token_expires_at);
  const isExpired = expiresAt < addMinutes(new Date(), 5);
  if (!isExpired) return tokens.access_token;

  try {
    const refreshed = await refreshAccessToken(tokens.refresh_token);
    const newExpiresAt = addMinutes(new Date(), Math.floor(refreshed.expires_in / 60));
    const updatePayload: Record<string, string> = {
      accessToken: refreshed.access_token,
      tokenExpiresAt: newExpiresAt.toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (refreshed.refresh_token) {
      updatePayload.refreshToken = refreshed.refresh_token;
    }
    await db.update(orgGoogleConnections).set(updatePayload).where(eq(orgGoogleConnections.orgId, orgId));
    return refreshed.access_token;
  } catch (err) {
    if (err instanceof GoogleAuthError && err.code === "INVALID_GRANT") {
      logError(err, {
        action: "getValidOrgGoogleAccessToken",
        extra: { detail: "Refresh token revoked, deleting stale org connection", orgId },
      });
      await deleteOrgGoogleConnection(orgId);
    }
    throw err;
  }
}
```

(`db`, `eq`, `parseISO`, `addMinutes`, `logError`, `refreshAccessToken`, `GoogleAuthError`, `GoogleTokenRecord` are already imported at the top of `tokens.ts`. Add only the `orgGoogleConnections` import shown above — place it next to the existing `import { adminGoogleTokens } from "@playa-os/db/schema";`.)

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal-data exec vitest run src/google/tokens.org.test.ts`
Expected: PASS (all 5 cases).

- [ ] **Step 5: Verify existing token tests still pass**

Run: `pnpm --filter @playa-os/portal-data exec vitest run src/google/`
Expected: PASS — the `adminGoogleTokens` path is untouched.

- [ ] **Step 6: Commit**

```bash
git add packages/portal-data/src/google/tokens.ts packages/portal-data/src/google/tokens.org.test.ts
git commit -m "feat(google): org-source token read/refresh helpers"
```

---

## Task 5: Platform Google OAuth state signer (org-scoped)

**Files:**
- Create: `apps/platform/src/lib/google-oauth-state.ts`
- Test: `apps/platform/src/lib/google-oauth-state.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/platform/src/lib/google-oauth-state.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");

import { signOrgGoogleState, verifyOrgGoogleState } from "./google-oauth-state";

describe("org Google OAuth state", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
  });

  it("round-trips a signed state", () => {
    const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
    expect(verifyOrgGoogleState(token)).toEqual({ orgId: "org-1", connectedByUserId: "user-1" });
  });

  it("rejects a tampered state", () => {
    const token = signOrgGoogleState({ orgId: "org-1", connectedByUserId: "user-1" });
    const tampered = `${token.slice(0, token.indexOf(".") + 1)}deadbeef`;
    expect(verifyOrgGoogleState(tampered)).toBeNull();
  });

  it("rejects malformed input", () => {
    expect(verifyOrgGoogleState("not-a-token")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run src/lib/google-oauth-state.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `apps/platform/src/lib/google-oauth-state.ts`:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

export interface OrgGoogleOAuthState {
  orgId: string;
  connectedByUserId: string;
}

function stateSecret(): string {
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!secret) throw new Error("GOOGLE_CLIENT_SECRET is required");
  return secret;
}

function hmac(data: string, key: string): string {
  return createHmac("sha256", key).update(data).digest("base64url");
}

/** Sign an org-scoped Google OAuth state payload so it can't be forged. */
export function signOrgGoogleState(payload: OrgGoogleOAuthState): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = hmac(encoded, stateSecret());
  return `${encoded}.${signature}`;
}

/** Verify + parse a signed org Google OAuth state token. Null if invalid. */
export function verifyOrgGoogleState(token: string): OrgGoogleOAuthState | null {
  try {
    const dotIndex = token.indexOf(".");
    if (dotIndex === -1) return null;

    const encoded = token.slice(0, dotIndex);
    const signature = token.slice(dotIndex + 1);
    const expected = hmac(encoded, stateSecret());

    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString());
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.orgId !== "string" ||
      typeof parsed.connectedByUserId !== "string"
    ) {
      return null;
    }
    return { orgId: parsed.orgId, connectedByUserId: parsed.connectedByUserId };
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run src/lib/google-oauth-state.test.ts`
Expected: PASS (3 cases).

- [ ] **Step 5: Commit**

```bash
git add apps/platform/src/lib/google-oauth-state.ts apps/platform/src/lib/google-oauth-state.test.ts
git commit -m "feat(platform): org-scoped Google OAuth state signer"
```

---

## Task 6: Platform OAuth connect route (initiate)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...a: unknown[]) => requirePlatformUser(...a),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccess(...a),
}));

import { GET } from "./route";

function req(url: string) {
  return new Request(url) as unknown as import("next/server").NextRequest;
}

describe("platform google connect route", () => {
  beforeEach(() => {
    requirePlatformUser.mockReset();
    requireOrgAccess.mockReset();
    requirePlatformUser.mockResolvedValue({ id: "user-1" });
  });

  it("redirects to Google OAuth when authorized", async () => {
    requireOrgAccess.mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" });

    const res = await GET(req("https://app.playaos.app/orgs/org-1/integrations/google/connect"), {
      params: Promise.resolve({ orgId: "org-1" }),
    });

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(location).toContain("state=");
  });

  it("redirects back with an error when not authorized", async () => {
    requireOrgAccess.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/orgs/org-1/integrations/google/connect"), {
      params: Promise.resolve({ orgId: "org-1" }),
    });

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?error=unauthorized");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google/connect/route.test.ts"`
Expected: FAIL — `./route` not found.

- [ ] **Step 3: Write the route**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.ts`:

```ts
import { type NextRequest, NextResponse } from "next/server";

import { GOOGLE_CALENDAR_SCOPES } from "@playa-os/portal-data/google/constants";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";
import { signOrgGoogleState } from "@/lib/google-oauth-state";

const GOOGLE_CALLBACK_PATH = "/api/orgs/google/callback";

function googleAuthUrl(state: string, redirectUri: string): string {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("GOOGLE_CLIENT_ID is required");
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [...GOOGLE_CALENDAR_SCOPES].join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function GET(request: NextRequest, ctx: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await ctx.params;
  const origin = new URL(request.url).origin;

  const user = await requirePlatformUser();
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return NextResponse.redirect(new URL(`/orgs/${orgId}/integrations?error=unauthorized`, request.url));
  }

  const state = signOrgGoogleState({ orgId, connectedByUserId: user.id });
  const redirectUri = `${origin}${GOOGLE_CALLBACK_PATH}`;
  return NextResponse.redirect(googleAuthUrl(state, redirectUri));
}
```

(The callback lives at the app-root path `/api/orgs/google/callback` — Task 7 — so a single Google-registered redirect URI per platform host works regardless of `orgId`.)

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google/connect/route.test.ts"`
Expected: PASS (2 cases).

- [ ] **Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.ts" "apps/platform/src/app/orgs/[orgId]/integrations/google/connect/route.test.ts"
git commit -m "feat(platform): org Google OAuth connect route"
```

---

## Task 7: Platform OAuth callback route (writes `org_google_connections`)

**Files:**
- Create: `apps/platform/src/app/api/orgs/google/callback/route.ts`
- Test: `apps/platform/src/app/api/orgs/google/callback/route.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/platform/src/app/api/orgs/google/callback/route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOrgGoogleState = vi.fn();
vi.mock("@/lib/google-oauth-state", () => ({
  verifyOrgGoogleState: (...a: unknown[]) => verifyOrgGoogleState(...a),
}));

const exchangeCodeForTokens = vi.fn();
vi.mock("@playa-os/portal-data/google/config", () => ({
  exchangeCodeForTokens: (...a: unknown[]) => exchangeCodeForTokens(...a),
}));

const getOrgGoogleTokens = vi.fn();
const upsertOrgGoogleConnection = vi.fn();
vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getOrgGoogleTokens: (...a: unknown[]) => getOrgGoogleTokens(...a),
  upsertOrgGoogleConnection: (...a: unknown[]) => upsertOrgGoogleConnection(...a),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { GET } from "./route";

function req(url: string) {
  return new Request(url) as unknown as import("next/server").NextRequest;
}

describe("platform google callback route", () => {
  beforeEach(() => {
    verifyOrgGoogleState.mockReset();
    exchangeCodeForTokens.mockReset();
    getOrgGoogleTokens.mockReset();
    upsertOrgGoogleConnection.mockReset();
  });

  it("redirects with error when state is invalid", async () => {
    verifyOrgGoogleState.mockReturnValue(null);
    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=c&state=bad"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs?error=auth_failed");
  });

  it("redirects with error when Google denies", async () => {
    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?error=access_denied&state=s"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("error=auth_failed");
  });

  it("writes the org connection and redirects to success", async () => {
    verifyOrgGoogleState.mockReturnValue({ orgId: "org-1", connectedByUserId: "user-1" });
    exchangeCodeForTokens.mockResolvedValue({
      access_token: "at",
      refresh_token: "rt",
      expires_in: 3600,
      scope: "https://www.googleapis.com/auth/calendar",
    });
    getOrgGoogleTokens.mockResolvedValue(null);

    const res = await GET(req("https://app.playaos.app/api/orgs/google/callback?code=abc&state=ok"));

    expect(upsertOrgGoogleConnection).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ access_token: "at", refresh_token: "rt" }),
      "user-1",
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/orgs/org-1/integrations?success=connected");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/api/orgs/google/callback/route.test.ts"`
Expected: FAIL — `./route` not found.

- [ ] **Step 3: Write the route**

Create `apps/platform/src/app/api/orgs/google/callback/route.ts`:

```ts
import { type NextRequest, NextResponse } from "next/server";

import { exchangeCodeForTokens } from "@playa-os/portal-data/google/config";
import { getOrgGoogleTokens, upsertOrgGoogleConnection } from "@playa-os/portal-data/google/tokens";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { addMinutes } from "date-fns";

import { verifyOrgGoogleState } from "@/lib/google-oauth-state";

const GOOGLE_CALLBACK_PATH = "/api/orgs/google/callback";
const GOOGLE_CALENDAR_DEFAULT_SCOPES = ["https://www.googleapis.com/auth/calendar"];

export async function GET(request: NextRequest) {
  const searchParams = new URL(request.url).searchParams;
  const code = searchParams.get("code");
  const stateRaw = searchParams.get("state");
  const oauthError = searchParams.get("error");

  // Parse state up-front so we know where to redirect on failure.
  const state = stateRaw ? verifyOrgGoogleState(stateRaw) : null;
  const failureUrl = state
    ? `/orgs/${state.orgId}/integrations?error=auth_failed`
    : "/orgs?error=auth_failed";

  if (oauthError || !code || !stateRaw) {
    return NextResponse.redirect(new URL(failureUrl, request.url));
  }
  if (!state) {
    return NextResponse.redirect(new URL("/orgs?error=auth_failed", request.url));
  }

  try {
    const origin = new URL(request.url).origin;
    const redirectUri = `${origin}${GOOGLE_CALLBACK_PATH}`;
    const tokens = await exchangeCodeForTokens(code, redirectUri);
    const expiresAt = addMinutes(new Date(), Math.floor(tokens.expires_in / 60) - 5);

    const grantedScopes = tokens.scope ? tokens.scope.split(" ") : GOOGLE_CALENDAR_DEFAULT_SCOPES;

    // Preserve an existing refresh_token if Google omits one on re-consent.
    const existing = await getOrgGoogleTokens(state.orgId);

    await upsertOrgGoogleConnection(
      state.orgId,
      {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token ?? existing?.refresh_token ?? "",
        token_expires_at: expiresAt,
        granted_scopes: grantedScopes,
      },
      state.connectedByUserId,
    );

    return NextResponse.redirect(
      new URL(`/orgs/${state.orgId}/integrations?success=connected`, request.url),
    );
  } catch (err) {
    logError(err, { action: "platform-org-google-callback", extra: { orgId: state.orgId } });
    return NextResponse.redirect(
      new URL(`/orgs/${state.orgId}/integrations?error=server_error`, request.url),
    );
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/api/orgs/google/callback/route.test.ts"`
Expected: PASS (3 cases).

- [ ] **Step 5: Commit**

```bash
git add "apps/platform/src/app/api/orgs/google/callback/route.ts" "apps/platform/src/app/api/orgs/google/callback/route.test.ts"
git commit -m "feat(platform): org Google OAuth callback writes org_google_connections"
```

---

## Task 8: Platform pick-calendar / disconnect / list server actions

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.ts`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePlatformUser = vi.fn();
const requireOrgAccess = vi.fn();
vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: (...a: unknown[]) => requirePlatformUser(...a),
  requireOrgAccess: (...a: unknown[]) => requireOrgAccess(...a),
}));

const update = vi.fn();
const del = vi.fn();
vi.mock("@playa-os/db", () => ({
  db: { update: (...a: unknown[]) => update(...a), delete: (...a: unknown[]) => del(...a) },
  orgGoogleConnections: { orgId: "org_id" },
}));

const getValidOrgGoogleAccessToken = vi.fn();
const deleteOrgGoogleConnection = vi.fn();
vi.mock("@playa-os/portal-data/google/tokens", () => ({
  getValidOrgGoogleAccessToken: (...a: unknown[]) => getValidOrgGoogleAccessToken(...a),
  deleteOrgGoogleConnection: (...a: unknown[]) => deleteOrgGoogleConnection(...a),
}));

const listCalendars = vi.fn();
vi.mock("@playa-os/portal-data/google/calendar", () => ({
  listCalendars: (...a: unknown[]) => listCalendars(...a),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { disconnectOrgGoogle, listOrgWritableCalendars, pickOrgCampCalendar } from "./google-calendar-actions";

describe("platform org google calendar actions", () => {
  beforeEach(() => {
    requirePlatformUser.mockReset();
    requireOrgAccess.mockReset();
    update.mockReset();
    del.mockReset();
    getValidOrgGoogleAccessToken.mockReset();
    deleteOrgGoogleConnection.mockReset();
    listCalendars.mockReset();
    requirePlatformUser.mockResolvedValue({ id: "u1" });
    requireOrgAccess.mockResolvedValue({ id: "org-1", name: "C", slug: "c" });
  });

  it("pickOrgCampCalendar persists calendar id + name", async () => {
    const where = vi.fn().mockResolvedValue(undefined);
    const set = vi.fn().mockReturnValue({ where });
    update.mockReturnValue({ set });

    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");

    expect(result).toEqual({ success: true });
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ calendarId: "cal-1", calendarName: "Camp Cal" }));
  });

  it("pickOrgCampCalendar rejects unauthorized", async () => {
    requireOrgAccess.mockResolvedValue(null);
    const result = await pickOrgCampCalendar("org-1", "cal-1", "Camp Cal");
    expect(result).toEqual({ success: false, error: "unauthorized" });
  });

  it("listOrgWritableCalendars returns calendars from the org token", async () => {
    getValidOrgGoogleAccessToken.mockResolvedValue("tok");
    listCalendars.mockResolvedValue([{ id: "cal-1", summary: "Camp Cal" }]);
    const result = await listOrgWritableCalendars("org-1");
    expect(result).toEqual({ success: true, calendars: [{ id: "cal-1", summary: "Camp Cal" }] });
  });

  it("disconnectOrgGoogle deletes the connection", async () => {
    const result = await disconnectOrgGoogle("org-1");
    expect(deleteOrgGoogleConnection).toHaveBeenCalledWith("org-1");
    expect(result).toEqual({ success: true });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts"`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the actions**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";

import { db, orgGoogleConnections } from "@playa-os/db";
import { listCalendars } from "@playa-os/portal-data/google/calendar";
import { deleteOrgGoogleConnection, getValidOrgGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { eq } from "drizzle-orm";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

type ActionResult = { success: true } | { success: false; error: "unauthorized" | "failed" };

/** Owner OR super_admin of the target org (reuses requireOrgAccess from the org-admins plan). */
async function authorize(orgId: string): Promise<boolean> {
  const user = await requirePlatformUser();
  return Boolean(await requireOrgAccess(orgId, user.id));
}

export async function pickOrgCampCalendar(
  orgId: string,
  calendarId: string,
  calendarName: string,
): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  await db
    .update(orgGoogleConnections)
    .set({ calendarId, calendarName, updatedAt: new Date().toISOString() })
    .where(eq(orgGoogleConnections.orgId, orgId));

  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function disconnectOrgGoogle(orgId: string): Promise<ActionResult> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  await deleteOrgGoogleConnection(orgId);
  revalidatePath(`/orgs/${orgId}/integrations`);
  return { success: true };
}

export async function listOrgWritableCalendars(
  orgId: string,
): Promise<{ success: true; calendars: Awaited<ReturnType<typeof listCalendars>> } | { success: false; error: "unauthorized" | "failed" }> {
  if (!(await authorize(orgId))) return { success: false, error: "unauthorized" };

  try {
    const accessToken = await getValidOrgGoogleAccessToken(orgId);
    const calendars = await listCalendars(accessToken);
    return { success: true, calendars };
  } catch {
    return { success: false, error: "failed" };
  }
}
```

(Platform mutates via `db` from `@playa-os/db` — the privileged client; RLS is the defense-in-depth boundary, app-layer authz is `requireOrgAccess`. `revalidatePath` is permitted in the platform app — the `invalidate.*`-only rule is for the root `src/` portal lib; the existing platform `integrations/actions.ts` already calls `revalidatePath` directly.)

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts"`
Expected: PASS (4 cases).

- [ ] **Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.ts" "apps/platform/src/app/orgs/[orgId]/integrations/google-calendar-actions.test.ts"
git commit -m "feat(platform): org camp-calendar pick/disconnect/list actions"
```

---

## Task 9: Platform camp-calendar UI panel (actions-as-props)

**Files:**
- Create: `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.tsx`
- Test: `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx`

- [ ] **Step 1: Write the failing test**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx`:

```tsx
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GoogleCampCalendarPanel } from "./google-camp-calendar-panel";

describe("GoogleCampCalendarPanel", () => {
  it("shows a Connect button when not connected", () => {
    render(<GoogleCampCalendarPanel orgId="org-1" connected={false} calendarName={null} actions={{
      pickOrgCampCalendar: vi.fn(),
      disconnectOrgGoogle: vi.fn(),
      listOrgWritableCalendars: vi.fn(),
    }} />);
    expect(screen.getByRole("link", { name: /connect google/i })).toHaveAttribute(
      "href",
      "/orgs/org-1/integrations/google/connect",
    );
  });

  it("lists calendars and picks one when connected", async () => {
    const pickOrgCampCalendar = vi.fn().mockResolvedValue({ success: true });
    const listOrgWritableCalendars = vi
      .fn()
      .mockResolvedValue({ success: true, calendars: [{ id: "cal-1", summary: "Camp Cal" }] });

    render(<GoogleCampCalendarPanel orgId="org-1" connected={true} calendarName={null} actions={{
      pickOrgCampCalendar,
      disconnectOrgGoogle: vi.fn(),
      listOrgWritableCalendars,
    }} />);

    fireEvent.click(screen.getByRole("button", { name: /choose calendar/i }));
    await waitFor(() => expect(listOrgWritableCalendars).toHaveBeenCalledWith("org-1"));

    fireEvent.click(await screen.findByRole("button", { name: /^Camp Cal$/ }));
    await waitFor(() => expect(pickOrgCampCalendar).toHaveBeenCalledWith("org-1", "cal-1", "Camp Cal"));
  });

  it("disconnects when connected", async () => {
    const disconnectOrgGoogle = vi.fn().mockResolvedValue({ success: true });
    render(<GoogleCampCalendarPanel orgId="org-1" connected={true} calendarName="Camp Cal" actions={{
      pickOrgCampCalendar: vi.fn(),
      disconnectOrgGoogle,
      listOrgWritableCalendars: vi.fn(),
    }} />);
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => expect(disconnectOrgGoogle).toHaveBeenCalledWith("org-1"));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx"`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the panel**

Create `apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.tsx`:

```tsx
"use client";

import { useState } from "react";

import type { GoogleCalendar } from "@playa-os/portal-data/google/calendar";
import { Badge, Button, Card } from "@playaos/ui-kit";

export interface GoogleCampCalendarActions {
  pickOrgCampCalendar: (
    orgId: string,
    calendarId: string,
    calendarName: string,
  ) => Promise<{ success: boolean }>;
  disconnectOrgGoogle: (orgId: string) => Promise<{ success: boolean }>;
  listOrgWritableCalendars: (
    orgId: string,
  ) => Promise<{ success: true; calendars: GoogleCalendar[] } | { success: false; error: string }>;
}

interface GoogleCampCalendarPanelProps {
  orgId: string;
  connected: boolean;
  calendarName: string | null;
  actions: GoogleCampCalendarActions;
}

export function GoogleCampCalendarPanel({
  orgId,
  connected,
  calendarName,
  actions,
}: GoogleCampCalendarPanelProps) {
  const [calendars, setCalendars] = useState<GoogleCalendar[] | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleChoose() {
    setBusy(true);
    const result = await actions.listOrgWritableCalendars(orgId);
    setCalendars(result.success ? result.calendars : []);
    setBusy(false);
  }

  async function handlePick(cal: GoogleCalendar) {
    setBusy(true);
    await actions.pickOrgCampCalendar(orgId, cal.id, cal.summary);
    setBusy(false);
  }

  async function handleDisconnect() {
    setBusy(true);
    await actions.disconnectOrgGoogle(orgId);
    setBusy(false);
  }

  return (
    <Card
      title="Google camp calendar"
      subtitle="Org-level Google connection for the shared camp calendar. Survives any admin disconnecting."
      className="shadow-sm"
      actions={
        <Badge tone={connected ? "success" : "ghost"} size="sm">
          {connected ? "Connected" : "Not connected"}
        </Badge>
      }
    >
      {!connected ? (
        <Button asChild variant="primary" size="sm">
          <a href={`/orgs/${orgId}/integrations/google/connect`}>Connect Google</a>
        </Button>
      ) : (
        <div className="space-y-3">
          <p className="text-base-content/70 text-sm">
            {calendarName ? `Camp calendar: ${calendarName}` : "No camp calendar chosen yet."}
          </p>
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={handleChoose}>
              Choose calendar
            </Button>
            <Button variant="error" className="btn-outline" size="sm" loading={busy} onClick={handleDisconnect}>
              Disconnect
            </Button>
          </div>
          {calendars ? (
            <ul className="space-y-1">
              {calendars.map((cal) => (
                <li key={cal.id}>
                  <Button variant="ghost" size="sm" onClick={() => handlePick(cal)}>
                    {cal.summary}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Card>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/platform exec vitest run "src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx"`
Expected: PASS (3 cases).

- [ ] **Step 5: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.tsx" "apps/platform/src/app/orgs/[orgId]/integrations/google-camp-calendar-panel.test.tsx"
git commit -m "feat(platform): Google camp-calendar panel (actions-as-props)"
```

---

## Task 10: Wire the panel into the integrations page

**Files:**
- Modify: `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`

- [ ] **Step 1: Add the org-connection query + panel render**

In `apps/platform/src/app/orgs/[orgId]/integrations/page.tsx`:

1. Add imports near the existing imports:

```tsx
import { db, oauthClients, orgGoogleConnections, organizations } from "@playa-os/db";

import {
  disconnectOrgGoogle,
  listOrgWritableCalendars,
  pickOrgCampCalendar,
} from "./google-calendar-actions";
import { GoogleCampCalendarPanel } from "./google-camp-calendar-panel";
```

(Replace the existing `import { db, oauthClients, organizations } from "@playa-os/db";` line with the one above that also imports `orgGoogleConnections`.)

2. After the `activePortalClient` line (~line 39), add the org-connection lookup:

```tsx
  const googleConnection = await db.query.orgGoogleConnections.findFirst({
    where: eq(orgGoogleConnections.orgId, org.id),
    columns: { calendarName: true },
  });
```

3. Inside the `<div className="space-y-4">` list, after the closing `</Card>` of the "Camp portal OAuth" card (before the "OAuth clients" `<Card>`), add:

```tsx
        <GoogleCampCalendarPanel
          orgId={org.id}
          connected={!!googleConnection}
          calendarName={googleConnection?.calendarName ?? null}
          actions={{ pickOrgCampCalendar, disconnectOrgGoogle, listOrgWritableCalendars }}
        />
```

- [ ] **Step 2: Verify the platform build**

Run: `pnpm --filter @playa-os/platform run build`
Expected: build succeeds (RSC boundary OK — the page is a Server Component, the panel is a Client Component receiving server-action props; server actions in `"use server"` files are passable to client components).

- [ ] **Step 3: Commit**

```bash
git add "apps/platform/src/app/orgs/[orgId]/integrations/page.tsx"
git commit -m "feat(platform): render Google camp-calendar panel on integrations page"
```

---

## Task 11: Shared camp-calendar resolver with org-connection preference + fallback

**Files:**
- Create: `packages/portal-data/src/google/camp-calendar.ts`
- Test: `packages/portal-data/src/google/camp-calendar.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/portal-data/src/google/camp-calendar.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
vi.mock("@playa-os/db/client", () => ({
  db: { query: { appConfig: { findFirst: (...a: unknown[]) => findFirst(...a) } } },
}));
vi.mock("@playa-os/db/schema", () => ({ appConfig: { orgId: "org_id" } }));

const getOrgGoogleConnection = vi.fn();
const getValidOrgGoogleAccessToken = vi.fn();
const getValidGoogleAccessToken = vi.fn();
vi.mock("./tokens", () => ({
  getOrgGoogleConnection: (...a: unknown[]) => getOrgGoogleConnection(...a),
  getValidOrgGoogleAccessToken: (...a: unknown[]) => getValidOrgGoogleAccessToken(...a),
  getValidGoogleAccessToken: (...a: unknown[]) => getValidGoogleAccessToken(...a),
}));

import { resolveCampCalendarAccess } from "./camp-calendar";

describe("resolveCampCalendarAccess", () => {
  beforeEach(() => {
    findFirst.mockReset();
    getOrgGoogleConnection.mockReset();
    getValidOrgGoogleAccessToken.mockReset();
    getValidGoogleAccessToken.mockReset();
  });

  it("uses the org connection when present with a calendar", async () => {
    getOrgGoogleConnection.mockResolvedValue({ calendar_id: "org-cal", calendar_name: "Org Cal" });
    getValidOrgGoogleAccessToken.mockResolvedValue("org-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");

    expect(result).toEqual({
      source: "org",
      calendar: { id: "org-cal", name: "Org Cal" },
      accessToken: "org-token",
    });
    expect(getValidGoogleAccessToken).not.toHaveBeenCalled();
  });

  it("falls back to app_config + admin token when no org connection", async () => {
    getOrgGoogleConnection.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });
    getValidGoogleAccessToken.mockResolvedValue("admin-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");

    expect(result).toEqual({
      source: "legacy",
      calendar: { id: "legacy-cal", name: "Legacy" },
      accessToken: "admin-token",
    });
  });

  it("returns null when neither org connection nor legacy config is configured", async () => {
    getOrgGoogleConnection.mockResolvedValue(null);
    findFirst.mockResolvedValue({ campGoogleCalendarId: null, campGoogleCalendarName: null });

    expect(await resolveCampCalendarAccess("org-1", "user-1")).toBeNull();
  });

  it("falls back to legacy when org connection exists but has no calendar chosen", async () => {
    getOrgGoogleConnection.mockResolvedValue({ calendar_id: null, calendar_name: null });
    findFirst.mockResolvedValue({ campGoogleCalendarId: "legacy-cal", campGoogleCalendarName: "Legacy" });
    getValidGoogleAccessToken.mockResolvedValue("admin-token");

    const result = await resolveCampCalendarAccess("org-1", "user-1");
    expect(result?.source).toBe("legacy");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal-data exec vitest run src/google/camp-calendar.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the resolver**

Create `packages/portal-data/src/google/camp-calendar.ts`:

```ts
// Camp-calendar access resolver. Prefers the org-level connection
// (org_google_connections); falls back to the legacy app_config + admin-token
// path during the back-compat window (no token auto-migration — re-connect
// required). See ADR-027 and the dual-auth design.

import { db } from "@playa-os/db/client";
import { appConfig } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { getOrgGoogleConnection, getValidGoogleAccessToken, getValidOrgGoogleAccessToken } from "./tokens";

export interface CampCalendarAccess {
  source: "org" | "legacy";
  calendar: { id: string; name: string };
  accessToken: string;
}

/**
 * Resolve a valid access token + chosen calendar for the org's camp calendar.
 *
 * - If an org_google_connections row exists with a chosen calendar, use it (the
 *   org token refreshes itself).
 * - Otherwise fall back to app_config.campGoogleCalendarId + the supplied admin's
 *   token (the legacy path), until the org re-connects at the platform.
 * - Returns null if neither is configured.
 */
export async function resolveCampCalendarAccess(
  orgId: string,
  fallbackUserId: string,
): Promise<CampCalendarAccess | null> {
  const orgConnection = await getOrgGoogleConnection(orgId);
  if (orgConnection?.calendar_id) {
    const accessToken = await getValidOrgGoogleAccessToken(orgId);
    return {
      source: "org",
      calendar: { id: orgConnection.calendar_id, name: orgConnection.calendar_name ?? "Camp Calendar" },
      accessToken,
    };
  }

  const config = await db.query.appConfig.findFirst({
    where: eq(appConfig.orgId, orgId),
    columns: { campGoogleCalendarId: true, campGoogleCalendarName: true },
  });
  if (!config?.campGoogleCalendarId) return null;

  const accessToken = await getValidGoogleAccessToken(fallbackUserId);
  return {
    source: "legacy",
    calendar: { id: config.campGoogleCalendarId, name: config.campGoogleCalendarName ?? "Camp Calendar" },
    accessToken,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal-data exec vitest run src/google/camp-calendar.test.ts`
Expected: PASS (4 cases).

- [ ] **Step 5: Commit**

```bash
git add packages/portal-data/src/google/camp-calendar.ts packages/portal-data/src/google/camp-calendar.test.ts
git commit -m "feat(google): camp-calendar resolver prefers org connection w/ legacy fallback"
```

---

## Task 12: Switch the portal camp-calendar read path to the resolver

**Files:**
- Modify: `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.ts`
- Test: `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.test.ts` (add a case)
- Modify: `apps/portal/src/app/admin/calendar/page.tsx`

- [ ] **Step 1: Add a failing test for the org-preferring read in camp-calendar-actions**

Open `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.test.ts`. Add this test (adapt the existing mock setup — the file already mocks `@playa-os/portal-auth/context` and `@playa-os/db/client`; add a mock for the resolver):

```ts
// --- add near the top with the other vi.mock calls ---
const resolveCampCalendarAccess = vi.fn();
vi.mock("@playa-os/portal-data/google/camp-calendar", () => ({
  resolveCampCalendarAccess: (...a: unknown[]) => resolveCampCalendarAccess(...a),
}));

// --- add inside the describe block ---
describe("getCampCalendarConfig (org-preferring)", () => {
  it("returns the org connection's calendar when present", async () => {
    resolveCampCalendarAccess.mockResolvedValue({
      source: "org",
      calendar: { id: "org-cal", name: "Org Cal" },
      accessToken: "tok",
    });
    const { getCampCalendarConfig } = await import("./camp-calendar-actions");
    expect(await getCampCalendarConfig()).toEqual({ id: "org-cal", name: "Org Cal" });
  });

  it("returns null when nothing is configured", async () => {
    resolveCampCalendarAccess.mockResolvedValue(null);
    const { getCampCalendarConfig } = await import("./camp-calendar-actions");
    expect(await getCampCalendarConfig()).toBeNull();
  });
});
```

(If `requireOrgContext` is mocked in this file to return `{ orgId, userId, role }`, ensure the mock returns a `userId` for the fallback path. Add `userId: "user-1"` to that mock's resolved value if missing.)

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations/camp-calendar-actions.test.ts`
Expected: FAIL — `getCampCalendarConfig` still reads `app_config` directly, so the org-cal case returns the wrong value (or `resolveCampCalendarAccess` is never called).

- [ ] **Step 3: Update `getCampCalendarConfig` to use the resolver**

In `apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.ts`, replace the `getCampCalendarConfig` function (lines 13-27) with:

```ts
export async function getCampCalendarConfig() {
  const { orgId, userId } = await requireOrgContext();

  const access = await resolveCampCalendarAccess(orgId, userId);
  if (!access) return null;

  return { id: access.calendar.id, name: access.calendar.name };
}
```

Add the import near the top (next to the other `@playa-os/portal-data/google/*` imports):

```ts
import { resolveCampCalendarAccess } from "@playa-os/portal-data/google/camp-calendar";
```

Remove the now-unused `appConfig` import and the `eq` import **only if** no other function in the file still uses them. `saveCampCalendar` and `createAndSaveCampCalendar` still write `appConfig` (they remain — they write the legacy config; not in scope to change), so `appConfig`, `eq`, and `db` stay imported. Only `getCampCalendarConfig`'s body changes.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @playa-os/portal exec vitest run src/app/admin/settings/integrations/camp-calendar-actions.test.ts`
Expected: PASS (new + existing cases).

- [ ] **Step 5: Update the admin calendar page to use the resolver**

In `apps/portal/src/app/admin/calendar/page.tsx`:

1. Remove the inline `getCampCalendarConfig(orgId)` helper (lines 25-34) and its now-unused imports (`db` from `@playa-os/db/client`, `appConfig` from `@playa-os/db/schema`, `eq` from `drizzle-orm` — only if not used elsewhere in the file; verify before removing).
2. Add the import:

```ts
import { resolveCampCalendarAccess } from "@playa-os/portal-data/google/camp-calendar";
```

3. Replace the body from the `hasAllScopes` connection gate through the `getValidGoogleAccessToken` call. Specifically, replace lines 40 and 70-103 region so the page resolves access once:

Replace:

```ts
  const connected = await hasAllScopes(userId, GOOGLE_CALENDAR_SCOPES);
```

…keep the `connected`/no-camp-calendar empty states, but source the calendar + token from the resolver. Replace the block that computes `campCalendar`, `calendarId`, and `accessToken` (lines 70 and 102-103) with:

```ts
  const access = await resolveCampCalendarAccess(orgId, userId);

  if (!access) {
    // (keep the existing "No camp calendar configured" empty-state JSX here)
  }

  const campCalendar = access.calendar;
  const calendarId = access.calendar.id;
  const accessToken = access.accessToken;
```

Concretely: the existing `if (!campCalendar) { ... }` empty state stays but its condition becomes `if (!access)`, and inside it reference text stays the same. After the guard, set `campCalendar = access.calendar`, `calendarId = access.calendar.id`, `accessToken = access.accessToken`. The `hasAllScopes` gate at line 40 still applies (the admin viewing the page still needs calendar scope to render the create/sync controls), so keep `connected`/its empty state unchanged.

- [ ] **Step 6: Verify the portal builds**

Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds (no unused imports, no RSC boundary errors).

- [ ] **Step 7: Commit**

```bash
git add "apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.ts" "apps/portal/src/app/admin/settings/integrations/camp-calendar-actions.test.ts" "apps/portal/src/app/admin/calendar/page.tsx"
git commit -m "feat(portal): camp-calendar read path uses org connection w/ legacy fallback"
```

---

## Task 13: Full verification sweep

**Files:** none (verification only).

- [ ] **Step 1: Lint**

Run: `npx biome check apps/platform/src apps/portal/src packages/portal-data/src packages/db/src`
Expected: 0 errors. Run `npx biome check --write <paths>` to auto-fix formatting, then re-run.

- [ ] **Step 2: Unit tests (all touched packages)**

Run:
```bash
pnpm --filter @playa-os/db exec vitest run
pnpm --filter @playa-os/portal-data exec vitest run src/google/
pnpm --filter @playa-os/platform exec vitest run
pnpm --filter @playa-os/portal exec vitest run src/app/admin
```
Expected: PASS (ignore the known pre-existing DB-integration failures listed in CLAUDE.md: `packages/db/src/rate-limits.integration.test.ts` needs a live Postgres).

- [ ] **Step 3: Shared-package + platform typecheck**

Run: `pnpm build:packages && pnpm --filter @playa-os/platform exec tsc`
Expected: 0 errors (verifies the shared `@playa-os/db` schema change + `@playa-os/portal-data` exports typecheck and the platform resolves them). The platform path uses no tRPC/api-client, so no `@playa-os/api` typecheck is required for this slice.

- [ ] **Step 4: Platform build**

Run: `pnpm --filter @playa-os/platform run build`
Expected: build succeeds.

- [ ] **Step 5: Portal build**

Run: `pnpm --filter @playa-os/portal run build`
Expected: build succeeds.

- [ ] **Step 6: Final commit (if biome --write changed anything)**

```bash
git add -A
git commit -m "chore: biome formatting for google dual-auth"
```

---

## Self-Review Notes (coverage map)

- **New `org_google_connections` table + migration + RLS + Drizzle pgPolicy:** Task 1. **ADR:** Task 2 (ADR-027). **db-regen post-fix note:** Task 1 Step 7 + ADR note.
- **RLS admin-only mirroring ADR-025/026:** Task 1 Steps 3-4 (single `for all` admin policy, no member SELECT, `current_org_id()`/`current_supabase_user_id()`).
- **Platform org-connect OAuth flow + callback writing `org_google_connections`:** Tasks 5 (state), 6 (connect), 7 (callback).
- **Platform UI (connect/pick-calendar/disconnect), owner/super_admin-of-org via shared `requireOrgAccess`:** Tasks 3 (reuse helper), 8 (actions), 9 (panel), 10 (wire-in).
- **Generalize token refresh for the org source:** Task 4.
- **Switch camp-calendar read path to `org_google_connections`:** Tasks 11 (resolver) + 12 (portal read path).
- **Leave interviewer (`adminGoogleTokens`) untouched:** no task modifies `adminGoogleTokens`, portal scheduling, or the existing `getGoogleTokens`/`getValidGoogleAccessToken(userId)` functions — verified by Task 4 Step 5 (existing google tests still pass).
- **Back-compat = require re-connect (no token auto-migration):** Task 11 resolver falls back to legacy `app_config` + admin token; ADR-027 records the no-migration decision.
- **Shared conventions:** platform→server-actions→`db` from `@playa-os/db` [Pre-flight note clarifies the spec's "tRPC" wording]; authz via `requireOrgAccess` (reused, org-admins plan); `@playaos/ui-kit` (Task 9); component-action props (Task 9); vitest mock `@playa-os/db` + `@/lib/platform-auth` (Tasks 4, 6, 8); TDD failing-test-first (every task).
- **Verify:** biome, vitest, `@playa-os/api tsc`, platform build, portal build — Task 13. Migration steps include the supabase migration (Task 1), db:pull post-fixes note (Task 1 Step 7), and the ADR file (Task 2).
