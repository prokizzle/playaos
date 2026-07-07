# ADR-013: Enforce RLS on Drizzle queries via Clerk-JWT injection

**Status**: Accepted
**Date**: 2026-05-13
**Linear**: PLA-326

## Context

ADR-002 ([Supabase RLS + JWT Claims](./002-supabase-rls-auth.md)) established RLS as Layer 1 of authorization, with policies keyed on `auth.jwt()`. That ADR pre-dated two later migrations:

1. **Auth migration to Clerk** — the codebase no longer issues Supabase Auth JWTs. Clerk session tokens carry `sub` (user) and `publicMetadata.orgId` (tenant).
2. **Drizzle migration** — server reads/writes connect to Postgres via the `postgres` driver as `service_role`, **bypassing all RLS**.

The result: RLS policies still exist on tables like `api_keys`, `app_config`, and `page_blocks`, but they never fire from app code. Multi-tenancy is enforced only by `eq(table.orgId, ctx.orgId)` filters in app code. A missing or wrong filter leaks cross-org data silently.

PLA-326 reactivates Layer 1 by injecting Clerk session claims into the Postgres session for each authenticated query, so RLS policies execute as designed.

## Decision

### 1. Two Drizzle clients, distinct DB roles

Provision a restricted Postgres role `rls_client` (granted `anon` + `authenticated`) and a separate connection string `DATABASE_URL_RLS`. The existing `DATABASE_URL` continues to use the privileged role for admin paths.

`packages/db` exposes two clients:

- `dbAdmin` — service-role connection. Bypasses RLS. Used for webhooks, cron, migrations, system jobs.
- `dbRls` — restricted-role connection. RLS-enforced. Used for authenticated requests via the `.rls()` helper.

For source-compatibility, the existing `db` export remained during rollout (PLA-326–475) and was removed in PLA-476.

### 2. `.rls(token, fn)` transaction wrapper

Vendor a small `createDrizzle` helper in `packages/db/src/rls.ts` that exposes:

```ts
dbRls.rls(token, async (tx) => {
  // tx is a Drizzle transaction with request.jwt.claims set + role = authenticated
  return tx.query.profiles.findFirst({ ... });
});
```

Internally, each `.rls()` call opens a transaction and runs:

```sql
SELECT set_config('request.jwt.claims', $1, TRUE);  -- TRUE = scope to txn
SELECT set_config('request.jwt.claim.sub', $2, TRUE);
SET LOCAL role authenticated;
```

The token is **not verified** — Clerk already verified at the edge in `proxy.ts`. The helper just forwards the claims object so Postgres's `auth.jwt()` SQL function sees them.

### 3. Claims shape from `requireOrgContext()`

The context returned by `requireOrgContext()` already has `clerkUserId`, `clerkOrgId`, `role`, `email`, `orgId`. We serialize a minimal claims object matching what existing policies read:

```ts
{
  sub: clerkUserId,
  publicMetadata: { orgId },
  role: "authenticated",  // Postgres role, not app role
}
```

A `buildRlsToken(ctx)` helper in `@playa-os/db` centralizes this so call sites don't construct it by hand.

### 4. Pilot scope

This PR enforces RLS via Drizzle for **four high-stakes tables**:

- `profiles` — PII, cross-org read is the most damaging leak
- `applications` — sensitive answers, interview status
- `payments` — financial
- `dues_payments` — financial

Other tables continue through the admin client until follow-up PRs migrate them.

### 5. RLS policies on pilot tables

Each pilot table gets two policies (read + write) keyed on the same predicate the `api_keys` table already uses (see migration `20260425100000_create_api_keys.sql`):

```sql
org_id = ((auth.jwt() -> 'publicMetadata' ->> 'orgId'))::uuid
AND EXISTS (
  SELECT 1 FROM profiles p
  WHERE p.clerk_user_id = (auth.jwt() ->> 'sub')
    AND p.org_id = <table>.org_id
)
```

Role-specific gates (e.g. `super_admin` only) are layered on top per table where the table requires it.

### 6. Escape hatch

Anything that legitimately bypasses RLS — webhooks (`/api/webhooks/*`), cron handlers, system jobs, Edge Functions — must explicitly import `dbAdmin`. Importing `db` (legacy export) issues a runtime warning in non-production builds during the rollout phase and is removed once all call sites are migrated.

## Consequences

**Positive**:
- RLS layer (per ADR-002) is finally load-bearing — a missing `orgId` filter no longer leaks data
- Existing RLS policies on `api_keys` etc. start firing immediately (already authored against Clerk JWT shape)
- Two-client split makes the bypass path auditable: `grep "dbAdmin"` shows every privileged path
- Postgres-side enforcement works the same for future mobile/SDK API consumers when they hit Postgres directly

**Negative**:
- Every authenticated query becomes a transaction — small latency cost, prepared-statement reuse degrades
- Two DB connections to provision (`rls_client` role + `DATABASE_URL_RLS` env var) in every environment (local, preview, prod)
- Rollout is multi-PR — until every call site is converted, the `db` export still points at the admin client and protection is incomplete
- Test setup needs both connection strings; integration tests must seed the `rls_client` role locally

**Neutral**:
- Token is not re-verified inside `.rls()`. This is correct (Clerk verified at the edge) but worth flagging: a server-action call site that constructs the token by hand and lies about `sub` would not be caught by RLS. The `buildRlsToken(ctx)` helper exists to prevent this — all call sites should go through it.

## Rollout (multi-PR)

- **This PR (PLA-326)**: vendor `createDrizzle`, expose `dbAdmin` / `dbRls` / `buildRlsToken`, RLS policies on 4 pilot tables, migrate 1 pilot query helper (`getProfileByIdRls`) to prove the wiring end-to-end, cross-org integration test, ADR. Remaining helper migrations for the other 3 pilot tables roll out in PLA-475 alongside the rest of the codebase.
- **[PLA-475](https://linear.app/feelingmindful/issue/PLA-475)**: migrate remaining authenticated query call sites; add policies on all remaining tenant-scoped tables; flip `db` to issue runtime warnings.
  - Sub-PR 1 ([#247](https://github.com/feeling-mindful/playa-os/pull/247), shipped) — `getApplicationByIdRls` helper + integration test.
  - Sub-PR 2 ([#248](https://github.com/feeling-mindful/playa-os/pull/248), shipped) — `getPaymentByIdRls` + `listPaymentsRls` helpers; preemptive dead-duplicate-file cleanup.
  - Sub-PR 3 ([#249](https://github.com/feeling-mindful/playa-os/pull/249), shipped) — `listDuesPaymentsRls` helper with eager-loaded `payment` relation.
  - Sub-PR 4 (this work, in flight): **SELECT-only policy sweep** across ~80 remaining tenant tables (`org_id uuid NOT NULL`, no existing policy). Pattern: `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` + `CREATE POLICY ... FOR SELECT TO authenticated USING (org_id = public.current_org_id())`. **No write policies** — writes from `authenticated` are denied; production writes continue via `dbAdmin` (service_role). Excludes nullable-`org_id` tables (`org_integrations`, `waiver_templates`) and the intentional-deny-all `rate_limits` table, all of which need bespoke handling.
  - **Residual scope** (not yet started): migrate authenticated call sites in server actions / pages / MCP tools to use `dbRls`. The DB side is now ready.
- **[PLA-476](https://linear.app/feelingmindful/issue/PLA-476)**: remove legacy `db` export (shipped) — `dbAdmin` is the sole privileged client; `grep "dbAdmin"` audits bypass paths.
- **[PLA-477](https://linear.app/feelingmindful/issue/PLA-477)** (separate cleanup, **shipped**): reissue the older RLS policies to call the new `public.current_org_id()` helper instead of inlining the literal. Also introduces a sibling helper, **`public.current_clerk_user_id()`**, wrapping `(auth.jwt() ->> 'sub'::text)` — duplicated even more widely than the org_id literal across the same policies. Originally drafted as `auth.current_org_id()`; moved to `public` because Supabase no longer grants `CREATE` on the `auth` schema to the project owner. PR scope narrowed mid-flight: `dismissed_duplicates` and `account_merge_logs` were originally in scope but their existing policies reference an `org_id` column that does not exist on the live prod schema (pre-existing schema drift filed as [PLA-478](https://linear.app/feelingmindful/issue/PLA-478)); the 7 working policies on `api_keys`, `app_config`, and `page_blocks` shipped via `supabase/migrations/20260514032445_back_port_rls_policies_to_helpers.sql`.

## Files

- `packages/db/src/rls.ts` — `createDrizzle`, `.rls()` helper, `buildRlsToken`
- `packages/db/src/client.ts` — splits into `dbAdmin` (existing) + `dbRls` (new)
- `supabase/migrations/2026<...>_rls_client_role.sql` — creates `rls_client`, grants anon/authenticated
- `supabase/migrations/2026<...>_rls_policies_pilot.sql` — policies on the 4 pilot tables
- `packages/db/src/__tests__/rls.integration.test.ts` — cross-org leak test
- `.env.example` — adds `DATABASE_URL_RLS`
- `CLAUDE.md` — updates Database section: when to use `dbRls.rls()` vs `dbAdmin`
