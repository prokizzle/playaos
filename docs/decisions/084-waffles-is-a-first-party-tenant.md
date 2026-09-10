# ADR-084: Waffles is a first-party tenant, not an API-key consumer

**Status**: Superseded by [ADR-085](085-waffles-consumes-the-public-api.md)
**Date**: 2026-09-10
**Context**: PLA-1179, in the "Waffles-admin → PlayaOS Services Migration" project. waffles-admin is a separate Next.js app on its own Supabase project (`exampleprojectrefbbb`), reaching Supabase through `supabase-js`/PostgREST. It is the app PlayaOS was ported from, and it is the only camp running a full production season on pre-PlayaOS code.

> **Superseded 2026-09-10.** This ADR recorded waffles-admin importing `@playa-os/portal-data` and
> `@playa-os/db` directly, and rejected the `/api/v1` route. That is not the plan: waffles-admin gets
> **no direct Supabase connection** and reaches PlayaOS entirely over the published API. See
> [ADR-085](085-waffles-consumes-the-public-api.md). The tenant-merge framing below still holds —
> Waffles rows live as `org_id = <waffles>` in the canonical database — but the access path does not.

## Decision

waffles-admin becomes a **first-party tenant** of PlayaOS. Its rows live as `org_id = <waffles>` in the canonical PlayaOS database, and its server code consumes the internal workspace packages directly — `@playa-os/portal-data`, `@playa-os/db`, `@playaos/ui*` — once the app moves into the monorepo.

It **keeps its own UI**. This is not a re-skin of `apps/portal`.

It does **not** authenticate as an external API consumer. No `pk_live_*` keys, no rewrite onto `/api/v1`.

The published `@playaos/api-client` and `@playaos/sdk` remain the path for **wafflecamp-mobile** (Phase 7, PLA-1174) and for genuine third parties — not for the web app.

## Rationale (or "Why X over Y")

**The schemas are already close enough for direct consumption.** Measured against both live databases on 2026-09-10 (see [`docs/plans/waffles-tenant-schema-diff.md`](../plans/waffles-tenant-schema-diff.md)): 73 tables shared by name; all 7 shared enums value-identical except `dues_type`, where PlayaOS is a strict superset. Of 29 Waffles-only tables, 11 are empty, one is regenerable derived data, and one maps onto an existing PlayaOS table. The genuinely new surface is ~16 small tables holding a few hundred rows in total. A direct `portal-data` adapter is a realistic amount of work; a protocol rewrite is not proportionate to that gap.

**Rejected: rewrite onto `pk_live_*` + `/api/v1`.** [ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md) makes REST `/api/v1` the canonical surface for first-party *and* external consumers, but "first-party" there means our own apps calling our own HTTP API where a network boundary already exists. Putting one in front of the flagship tenant's server-rendered pages adds a hop, an auth mode, and a rate limit between a Server Component and its own database, and it would require every `portal-data` query the app needs to first exist as a REST endpoint. That inverts the dependency: domain logic would be driven by what the API happens to expose rather than by the domain.

**Rejected: re-skin `apps/portal`.** Cheapest on paper — delete waffles-admin, point the Waffles org at the existing portal. Rejected because the resulting product looks like Dusk, and Waffles' look and feel is not negotiable for this migration. Phase 4 (PLA-1171) ships a `waffles` appearance-token pack for `@playaos/ui-kit` instead, so the shared kit can wear the Waffles brand rather than the Waffles app wearing Dusk's.

**Rejected: publish `@playa-os/*` to npm as a workaround.** Letting an out-of-repo app `pnpm add @playa-os/portal-data` would be the fastest unblock, and it is the wrong trade. The hyphen in `@playa-os/*` encodes `private: true`, enforced by `src/__tests__/package-namespace-convention.test.ts`. Publishing these packages to serve one consumer changes the contract for every consumer, and commits us to semver and a public API surface on packages deliberately kept internal so they can change freely. **The app moves into the monorepo when the adapter compiles** — that is the unblock, not publishing.

## Consequences

### Good

- One schema and one data layer. Fixes flow upstream by construction, which is what makes the waffles→PLA parity cron unnecessary after the cut (PLA-1192).
- No second implementation of camp domain logic to keep in step. This is the same failure mode [ADR-083](083-pg-cron-is-the-only-scheduled-job-path.md) removed for scheduled jobs.
- Waffles gains everything already built on `portal-data` — RLS-enforced access via `dbRls` (ADR-013), the audit surface, the `/api/v1` and MCP surfaces — without porting any of it.

### Bad / Risks

- **Waffles' availability becomes coupled to playa-os backend health.** This is not hypothetical. The PLA-1175 gate check on 2026-09-10 found the playa-os Supavisor pooler still failing (~88 `ECHECKOUTTIMEOUT`/day, PLA-1158 unresolved 12 days after its fix deployed), while the Waffles project answered normally. The migration also converts Waffles from PostgREST/HTTP onto that pooled connection path — the exact path that is degraded. **PLA-1158 must close before Phase 3 rehearsals**, and the gate currently reads NO-GO.
- Until waffles-admin is inside the monorepo, the Phase 2 facade (PLA-1188) carries a flag-gated dual path (`PLAYAOS_BACKEND=legacy|playaos`). Two code paths, temporarily.
- wafflecamp-mobile stays on the old Supabase project until Phase 7. The old project cannot be deleted while it does.

## Notes

This decision governs the **web** app. It does not decide PowerSync, which stays open until Phase 7 (PLA-1174).

Deferred or dropped by the same programme, recorded here so they are not relitigated: rideshare (tables verified empty — dropped), Sanity → block-canvas, Crowded, and WAFW-224 behaviour kept as-is.

## Related

- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [ADR-013: Drizzle RLS enforcement](013-drizzle-rls-enforcement.md)
- [ADR-083: pg_cron is the only scheduled-job path](083-pg-cron-is-the-only-scheduled-job-path.md)
- [Waffles ↔ PlayaOS schema and RLS diff](../plans/waffles-tenant-schema-diff.md)
