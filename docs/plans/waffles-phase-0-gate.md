# Waffles tenant merge — Phase 0 gate (PLA-1167)

**Status**: one AC open (pooler health); everything else met.
**Date**: 2026-09-28.
**Background**: kickoff gate for the Waffles-admin → PlayaOS services migration. PlayaOS is
canonical infra (consolidation 2026-08-07); Waffles keeps its UI. No later phase dual-writes or
merges tenants until this exits green.

## AC status

| # | AC | Status | Evidence |
|---|---|---|---|
| 1 | PLA-1158 / PLA-1037 show pooler checkout errors = 0 on login (or explicit Nick waiver) | **OPEN** | PLA-1158 In Review (`ECHECKOUTTIMEOUT` down 207/day → ~8/day, PR #1939). The literal 72h-zero AC is unmet; the re-gate and conditions live in [PLA-1175](https://linear.app/feelingmindful/issue/PLA-1175). No waiver recorded. |
| 2 | Feature inventory frozen, one row per route with `parity \| gap \| defer \| drop` | **MET** | [`waffles-feature-freeze.md`](waffles-feature-freeze.md) (PLA-1176): 194 routes — parity 95, gap 46, defer 15, drop 38. Domain-level analysis: [`waffles-api-coverage.md`](waffles-api-coverage.md). |
| 3 | Schema/RLS diff written in `docs/plans/waffles-tenant-schema-diff.md` | **MET** | [`waffles-tenant-schema-diff.md`](waffles-tenant-schema-diff.md) (PLA-1177): 73 tables shared by name, 16 genuinely new, forward-migrate PlayaOS only (ADR-003). The "Open questions" list in that file is Phase 1/3 disposition, not a Phase 0 gap. |
| 4 | Waffles org slug + production hostname decided | **MET** | PLA-1178: slug **`wafflecamp`**, custom domain **`wafflecamp.com`**. Verification/redirect allowlisting per [ADR-090](../decisions/090-verified-custom-domain-vercel-allowlist.md); session stays on `{slug}.{BASE_DOMAIN}`. |
| 5 | Kill-switch: pause if still red after one week, no dual-write | **RECORDED** | See below. |

## Kill-switch

If the pooler gate (AC 1) is still red **one week after the first Phase 3 rehearsal** (or at the
Phase 5 go/no-go, whichever comes first), **pause the merge** — no dual-write, no tenant cutover.
Resume only after a clean 72h window with 0 new `ECHECKOUTTIMEOUT` events and the login-path
`CONNECTION_CLOSED` signature confirmed fixed or explicitly waived. Owner: Nick (per PLA-1175).

## Exit condition

Phase 0 exits green when AC 1 reports 0 new pooler checkout errors over a fresh 72h window, or Nick
records an explicit waiver. Nothing else is outstanding.

## Related

- [Waffles ↔ PlayaOS schema and RLS diff](waffles-tenant-schema-diff.md) (PLA-1177)
- [Waffles ↔ PlayaOS feature freeze](waffles-feature-freeze.md) (PLA-1176)
- [Waffles ↔ PlayaOS API coverage](waffles-api-coverage.md)
- [ADR-085: waffles-admin consumes the public API](../decisions/085-waffles-consumes-the-public-api.md)
- [ADR-090: verified custom domains](../decisions/090-verified-custom-domain-vercel-allowlist.md)
- [ADR-089: node scheduled jobs invoked by pg_cron](../decisions/089-node-scheduled-jobs-invoked-by-pg-cron.md)
