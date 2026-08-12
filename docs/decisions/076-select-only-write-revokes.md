# 076 — SELECT-only tables revoke client write grants

**Status:** Accepted
**Date:** 2026-08-12
**Linear:** [PLA-1056](https://linear.app/feelingmindful/issue/PLA-1056)

## Context

Waffles-admin #580 (`743cb534`) fixed three PERMISSIVE RLS write policies that
OR-widened INSERT/UPDATE on `shift_signups`, `shelter_assignments`, and
`push_queue`. Postgres OR-combines PERMISSIVE policies for the same command, so
a policy whose WITH CHECK does not constrain the row widens access rather than
narrowing it — and `authenticated` held full DML on those tables.

PlayaOS never carried those policies. After ADR-013 / PLA-475, the three tables
are SELECT-only for browser roles; application writes go through `dbAdmin`
(service_role). PlayaOS also has no `shelter_assignments.requested_payer_user_id`,
so the payer UPDATE policy and reassignment trigger from waffles cannot be
ported as written.

What remained was a grant footgun: `anon` / `authenticated` still held
INSERT / UPDATE / DELETE / TRUNCATE. RLS already denied those statements
(no write policy), but a later careless PERMISSIVE write policy would make the
existing grants immediately exploitable.

## Decision

1. **Do not recreate** the waffles INSERT/UPDATE policies (or flip them to
   RESTRICTIVE). That would re-open PostgREST write paths PlayaOS closed.
2. **REVOKE** INSERT, UPDATE, DELETE, TRUNCATE on the three tables from `anon`
   and `authenticated`. Keep SELECT for Realtime / PostgREST reads under the
   existing SELECT policies.
3. **DROP POLICY IF EXISTS** for the three waffles policy names as idempotent
   cleanup if a remote ever inherited them.
4. Lock the property with a runtime RLS suite that asserts privilege denial
   (`permission denied`), not merely an RLS message.

## Consequences

### Good

- Grant layer matches SELECT-only intent; accidental write policies cannot
  become exploitable without also re-granting.
- Server write paths (`dbAdmin`) unchanged.
- Documents why PLA-1056 is not a literal SQL port of waffles #580.

### Bad

- Future intentional client-side writes on these tables need an explicit GRANT
  plus carefully scoped policies (the right friction).

## What we considered and rejected

- **Literal port of waffles #580** — policies do not exist; recreating them
  widens the attack surface relative to PlayaOS today.
- **REVOKE-only without runtime tests** — static migration reading cannot prove
  the grant stack (ADR-061 lesson).
