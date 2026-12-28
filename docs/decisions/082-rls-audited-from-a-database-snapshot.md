# ADR-082: RLS posture is audited from a database snapshot, not from migration text

**Status**: Accepted
**Date**: 2026-08-19
**Context**: PLA-924. Auditing RLS meant reading 32 migration files containing 147 `CREATE POLICY` and 80 `DROP POLICY` statements. The static audit that was supposed to make this tractable derived its facts by regex-parsing those files, and its model had drifted from the database without anyone noticing.

## Decision

`supabase/rls-snapshot.json` is the source of truth for the audit. It is generated from the database by `pnpm rls:snapshot`, committed, and read by `packages/db/src/__tests__/rls-policy-audit.test.ts`. Since ADR-140 the generator and the generic audit rules come from `@prokizzle/pg-rls-snapshot`; PlayaOS's guards and exemptions live in `packages/db/src/__tests__/rls-audit-config.ts`. A runtime test (`rls-snapshot-current.integration.test.ts`, in `pnpm test:rls`) regenerates it against a freshly migrated database and fails if the committed file differs.

The audit no longer parses migrations for RLS state. A few PlayaOS-specific tests still read them for grants and policy history that the snapshot does not record.

## Rationale (or "Why X over Y")

**The effective policy set is computed, not written.** It cannot be recovered from the SQL by any parser:

- `20260514175817_rls_select_policies_sweep.sql` enables RLS via
  `EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.table_name)` over a catalog query. The table list exists only at migration time.
- 80 `DROP POLICY` statements retract earlier `CREATE POLICY` statements, so a `CREATE` in the history says nothing about the live state.
- DDL is written in both `public.x` and `"public"."x"` styles, and the parser matched only the first.
- Realtime publication membership is set outside migrations. PLA-977 was an *empty publication* — a state no migration parser can observe.

The consequences were measured, not assumed. The parser saw 56 of 67 written `ENABLE ROW LEVEL SECURITY` statements and 67 of the database's 144 RLS-enabled tables. It passed anyway, because it was equally blind to quoted `CREATE TABLE`: its undersized list of public tables happened to match its undersized list of RLS tables. Fixing one regex broke the tie and surfaced the rest.

**Consolidating the migrations was the alternative, and it is the wrong fix.** Applied migrations are immutable history; rewriting them to group policies by domain carries real risk and would not have made the live state readable, because the sweep migration would still compute its table list at run time. The problem was never that the statements are spread across files. It was that the audit read the wrong artifact.

**Committing the snapshot rather than querying in CI** keeps the audit running in the normal unit-test job with no database, and makes an RLS posture change show up as a reviewable diff. The staleness risk that introduces is closed by the runtime check.

## Consequences

### Good

- The audit asserts what Postgres enforces. Four seeded regressions — a table losing RLS, a table losing all policies, a Realtime table's SELECT policy reverting to `current_org_id()`, and a new table published to Realtime without a sub-keyed policy — each fail exactly the intended assertion. The third is the PLA-977/978 shape, which the previous audit could not detect.
- Changing RLS posture shows up in review as a diff on a committed file.
- The audit gained `cmd` and `roles` per policy, so the ADR-061 guard now asserts that a *browser-reachable SELECT* policy is sub-keyed, rather than that some policy somewhere is. Policies granted only to system roles (e.g. `supabase_auth_admin`) are excluded generically instead of by a per-policy allowlist.

### Bad / Risks

- The snapshot can go stale between a migration landing and someone regenerating it. The runtime check catches this, but it is not a PR gate: `pnpm test:rls` needs Docker and runs on the pre-push hook (see ADR-061 and the Actions-minute constraint). A push made with `SKIP_RLS_TESTS=1` can land a stale snapshot.
- The committed snapshot is ~75 KB of generated JSON. It is noise in unrelated diffs when policies change, and it is excluded from Biome in `biome.json` — the formatter collapses short arrays, which would permanently defeat the byte comparison the staleness check relies on.
- The committed file is generated from a locally migrated database, and was verified field-for-field against production at the time of writing: same 144 tables, same 172 policies, no differing value. That agreement is what the runtime check keeps true; nothing else compares the two, so production drift introduced outside migrations would only surface the next time someone regenerates against production.

## What this surfaced

Reconciling the audit against the database turned up state that had been invisible:

- **Nine stale `KNOWN_MISSING_RLS` suppressions**, three labelled "core tenant table without RLS". All nine tables have RLS enabled. The audit could not see the migrations that enabled them.
- **Six tables with RLS on and no policy** — `organizations`, `org_integrations`, `waiver_templates`, `exchange_codes`, `refresh_tokens`, `security_events`. All are reached only through `dbAdmin` (zero `dbRls` call sites), so deny-all is intentional; it is now recorded as such.
- **`email_logs` declared admin-only but governed by `org_id = current_org_id()`**, i.e. readable by any authenticated member of the org. Unreachable today — every reader uses `dbAdmin`, and `current_org_id()` is NULL for browser sessions — so it is a latent over-grant rather than a live exposure. Tightening it is a security-posture decision tracked in PLA-1147, not changed here.
- **92 tables whose `authenticated` policies key only on `current_org_id()`.** Correct for `dbRls`, which injects the claim; deny-all for a raw browser session. None is Realtime-published, so none is currently broken — but each is a landmine for the next feature that subscribes to one.

## Related

- [ADR-061: RLS reachable from the browser must key on `sub`](061-rls-for-browser-sessions-must-key-on-sub.md)
- [ADR-013: Drizzle RLS enforcement](013-drizzle-rls-enforcement.md)
- [ADR-002: Supabase RLS auth](002-supabase-rls-auth.md)
