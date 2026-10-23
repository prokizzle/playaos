# ADR-085: waffles-admin consumes the public API, not the internal packages

**Status**: Accepted — supersedes [ADR-084](084-waffles-is-a-first-party-tenant.md)
**Partial supersession**: [ADR-120](120-camp-sites-in-the-workspace.md) moves the site into this workspace and uses workspace dependencies. Its authenticated API boundary remains unchanged.
**Date**: 2026-09-10
**Context**: PLA-1179. ADR-084 recorded waffles-admin joining as a first-party tenant importing `@playa-os/portal-data` and `@playa-os/db` directly, and explicitly rejected a `/api/v1` rewrite. That was taken from PLA-1179's own description ("Locked default: first-party adapter … Rejected: pk_live_* rewrite") and is **wrong**. The actual plan is the opposite: waffles-admin gets no direct Supabase connection, and everything goes through the API.

## Decision

**waffles-admin stays its own repository** and talks to PlayaOS only over published interfaces.

- **Data**: REST `/api/v1`, via the published `@playaos/api-client` from npm. Authenticated with an **org API key** held server-side in waffles-admin.
- **Identity**: login is delegated to the PlayaOS auth app (`auth.playaos.app`), which redirects back to waffles-admin. waffles-admin does not run its own login.
- **UI**: the `waffles` token pack for the published `@playaos/ui*` kit (Phase 4, PLA-1171), consumed from npm.
- **No direct database access.** No `@playa-os/*` imports, no Drizzle, no Supabase client, no pooler connection.

Unchanged from ADR-084: Waffles rows still live as `org_id = <waffles>` in the canonical PlayaOS database. This is still a tenant merge — only the **access path** changes. The Phase 0 schema/RLS diff ([`docs/plans/waffles-tenant-schema-diff.md`](../plans/waffles-tenant-schema-diff.md)) and the Phase 3 data migration stand as written.

## Rationale (or "Why X over Y")

**It is what [ADR-054](054-api-paradigm-rest-canonical-trpc-frozen.md) already says.** REST `/api/v1` is the canonical surface for first-party *and* external consumers. ADR-084 argued that an out-of-process app rendering its own pages was different in kind; it is not — waffles-admin is a separate deployment in a separate repository, so the network boundary exists whether or not we route through the API. Given that boundary, the published contract is the right seam.

**The namespace rule works as designed here.** waffles-admin touches only no-hyphen `@playaos/*` packages — `api-client`, `ui`, `ui-default`, `ui-kit` — every one of which is already published. It never needs a `@playa-os/*` internal package, so the pressure to publish those (rejected in ADR-084 as a workaround) disappears entirely rather than being resisted.

**The API surface is already broad.** Measured 2026-09-10, `services/api/src/routes/v1/index.ts` mounts **33 route groups**: accounts, applications, budget, bookkeeping, contacts, dues, shifts, tags, groups, documents, org, notifications, payments, realtime, bikes, referrals, shelters, kitchen, inventory, tasks, checkins, logistics, vehicle-passes, vendors, tickets, scholarships, meetings, onboarding, audit, reports, export, members. ADR-084 assumed a rewrite would mean building the API first; most of it exists.

**It decouples the deploys.** waffles-admin upgrades `@playaos/api-client` on its own cadence and cannot be broken by an internal refactor of `portal-data`. The API contract is a versioned seam; a direct package import is not.

**Central enforcement.** Rate limiting, audit logging and API-key scoping all happen once, at the API, instead of being reimplemented in a second consumer.

## Consequences

### Good

- One schema and one data layer, still — the point ADR-084 was reaching for survives.
- No internal package publishing; `src/__tests__/package-namespace-convention.test.ts` stays honest.
- No monorepo move, so no CI, tooling or ownership merge.
- waffles-admin cannot hold a pooler connection, which is relevant given PLA-1158: the connection budget stays concentrated in `services/api` where it can be managed.

### Bad / Risks

**1. The org key cannot scope to the logged-in member — waffles-admin becomes the authorization boundary.** This is the significant one. An org API key acts as *the camp*, not as a member, so `/api/v1` cannot by itself restrict a response to the person who is signed in. Identity arrives separately, via the PlayaOS auth redirect. That means:

- Every per-member rule ("a member sees only their own dues, documents, shifts") is enforced **in waffles-admin**, not by the API and not by RLS. RLS cannot help: the request carries org-level credentials.
- A bug in that layer is a cross-member data exposure *within* the Waffles org, and nothing downstream catches it.
- The key is a standing credential able to read every member's data. Its storage, rotation and blast radius need to be settled explicitly.

This needs a design before Phase 2 starts: how the acting member is carried from the auth redirect into each API call, and precisely which checks are waffles-admin's versus the API's. It should not be discovered during implementation.

**2. Coverage gaps must be closed as `/api/v1` endpoints.** Camp-scoped **packing** is the known one — it exists under `/api/public` (the gift layer), not v1. The Phase 0 inventory (PLA-1176) now has a second column to fill: not just "does PlayaOS have this feature" but "is it reachable over `/api/v1`".

**3. Latency and chattiness.** Server-rendered pages now make an HTTP round trip per data need. Query patterns that were nearly free in-process become network calls, and N+1 shapes that Drizzle absorbed will show up as request storms.

**4. A second availability dependency.** Waffles now needs `playa-os-api` up, not just the database.

**5. Realtime.** `apps/portal` uses Supabase Realtime hooks directly (`@playa-os/portal-infra/realtime`). waffles-admin cannot. There is a `realtime` v1 route group; whether it covers the Waffles surface is unverified.

## Notes

This supersedes ADR-084 in full. ADR-084's rejected alternatives remain rejected for the same reasons — re-skinning `apps/portal` (Waffles' look and feel is a hard requirement of the migration) and publishing `@playa-os/*` (namespace rule) — but its *chosen* option is replaced by this one.

The mobile app (PLA-1174) was always on `@playaos/api-client`; this puts the web app on the same footing, which removes the split ADR-084 created between the two.

## Related

- [ADR-084: Waffles is a first-party tenant](084-waffles-is-a-first-party-tenant.md) (superseded by this)
- [ADR-054: REST is canonical, tRPC frozen](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [Waffles ↔ PlayaOS schema and RLS diff](../plans/waffles-tenant-schema-diff.md)
- [ADR-089: Scheduled jobs that need Node run on services/api, invoked by pg_cron](089-node-scheduled-jobs-invoked-by-pg-cron.md): maps Waffles' scheduled jobs onto PlayaOS for the cutover
