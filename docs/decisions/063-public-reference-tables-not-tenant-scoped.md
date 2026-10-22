# 063. Public reference tables are not tenant-scoped

> Runtime discovery superseded by [ADR-118](118-burning-man-mcp-on-demand-cache.md) (2026-10-22). Historical schema/data are retained; this document records the original design.

**Status:** Accepted

**Date:** 2026-07-31

## Context

PlayaOS reads Burning Man's public dataset (camps, art, events) live on every request via
`packages/shared/src/playa.ts`. That module is deliberately never-throw: a missing key, a
401, a network error, and a schema mismatch **all** degrade to `[]`.

On 2026-07-30 the MCP events widget returned nothing. The cause was that
`BURNING_MAN_API_KEY` had never been set on `playa-os-api` — a production action recorded in
PLA-848 and never completed. `fetchResource()` short-circuits before the network call when
the key is absent, so a completely unconfigured integration was indistinguishable from a
quiet upstream. It stayed that way until a user reported it.

Ingesting the dataset into our own tables (PLA-990) fixes the class of problem: it makes
"we have no data" a fact with a timestamp and a reason, enables Postgres FTS instead of
in-memory substring filtering, survives upstream downtime as staleness rather than
emptiness, and lets the data join to our own.

Two decisions in that schema depart from established conventions and need recording.

## Decision

### 1. These tables carry no `org_id`

`bm_camps`, `bm_art`, `bm_events` and `bm_sync_runs` are **global public reference data**,
not tenant data. Every row is already published on burningman.org and is identical for every
camp using PlayaOS. There is no tenant whose data it is.

This is an explicit exception to the multi-tenancy rule in CLAUDE.md ("every tenant-scoped
table has `orgId`; always include `eq(table.orgId, orgId)`"). The rule still holds for
everything it was written for; it does not apply to a shared read-only mirror of an external
public dataset. Adding a nullable `org_id` "for consistency" would be worse than useless —
it would imply a scoping relationship that does not exist and invite queries to filter on it.

Row identity is `(uid, year)`, not `uid`: camps re-register annually and reuse their uid.
This is what makes the multi-year archive queryable, which in turn is what lets us answer
usefully during the many months when the current year is still unpublished.

The one link to tenant data is `bm_camps.claimed_by_org_id` — nullable, `ON DELETE SET
NULL`, unenforced for now. A BRC registry listing and "this camp runs on PlayaOS" are
different claims; conflating them would let an agent state something false. The claiming
flow is PLA-994.

### 2. Public read, no public write, and contact PII withheld

RLS is enabled on all four tables with an unconditional `FOR SELECT USING (true)` on the
three data tables and **no write policies at all**. RLS denies by default, so anon and
authenticated get reads only; the ingest consumer writes as the service role, which bypasses
RLS entirely. `bm_sync_runs` gets no policy at all — operational history exposes our failure
modes and key-configuration state and is not public.

Two things about this are easy to get wrong later:

**Anon read is deliberate.** [ADR-062](062-account-required-public-mcp.md) now requires a
free account for the hosted MCP app, which makes anon access look like an oversight. It is
not: that ADR gates `/mcp` specifically and explicitly keeps "the public REST API as the
unauthenticated distribution surface for public gift-layer data" — concretely
`GET /api/public/events` and `/api/public/art`, mounted with no auth middleware. Do not
narrow these policies to `TO authenticated` on the assumption that account-gated MCP implies
account-gated data.

**`contact_email` is withheld by column privilege, not by RLS.** RLS is row-level and cannot
hide a column, and the SELECT policies expose whole rows. Without column grants, anyone
holding the publishable key could bulk-harvest camp and artist contact addresses in one
query. Upstream puts these behind an API key; re-publishing them unauthenticated would be
strictly worse than the source. So `REVOKE ALL` then `GRANT SELECT (<explicit columns>)`,
excluding `contact_email` (camps, art) and `contact` (events). This mirrors the
`listings.reply_email` precedent in `20260627151621_marketplace_listings_schema.sql`.

`REVOKE ALL`, not `REVOKE SELECT`: Supabase's default privileges grant ALL on newly created
tables to `anon` and `authenticated`. Revoking only SELECT leaves INSERT/UPDATE/DELETE in
place — verified on a real local stack, where anon held INSERT, UPDATE and REFERENCES on
every column of these tables before the fix. RLS did still deny those writes, but that makes
RLS the single control; dropping the grant as well means a future permissive policy cannot
silently become a write path.

## Verification

Static review cannot distinguish a working policy from a broken one — per
[ADR-061](061-rls-for-browser-sessions-must-key-on-sub.md), three deny-all policies shipped
that way. These tables carry the inverse risk (they are *meant* to be world-readable), so
the failure modes are accidental write access and accidental PII exposure, neither visible
by reading the migration.

`packages/db/src/__tests__/bm-reference-rls.integration.test.ts` drives the real grant and
policy stack as `anon` and `authenticated` via `SET LOCAL ROLE`, and is registered in
`pnpm test:rls`. It asserts the positive case first, deliberately: every denial assertion
would also pass against a table that does not exist.

The suite was mutation-tested — each of these makes it fail:

| Mutation | Result |
|---|---|
| Add `contact_email` back to the anon GRANT | 2 failed |
| Grant anon write + add a permissive `FOR ALL` policy | 6 failed |
| Expose `bm_sync_runs` to anon | 1 failed |
| Drop the SELECT policy (deny-all) | 2 failed |

It fails in both directions, which is the point: over-permission and under-permission are
both regressions here.

## Considered and rejected

- **Add a nullable `org_id` for consistency with every other table.** Rejected: it would
  encode a tenant relationship that does not exist, and invite `WHERE org_id = ...` filters
  that would silently return nothing.
- **Keep fetching live and just set the API key.** Rejected as insufficient. It fixes the
  instance, not the class — the next silent failure is equally invisible, there is still no
  way to search the dataset properly, and there is nothing to serve while the current year
  is unpublished. Setting the key (PLA-988) is still needed for ingest.
- **Hide `contact_email` with a view instead of column grants.** Rejected: a view is easy to
  bypass by querying the base table, and column privileges are enforced by Postgres itself.
  The precedent in `listings` already uses grants.
- **Hard composite FKs on `hosted_by_camp_uid` / `located_at_art_uid`.** Deferred, not
  rejected. Upstream documents these as "Camp uid" and "Art uid", so the join is real, but a
  hard FK rejects an entire event row whenever BM cites a camp absent from the camp dataset,
  and we do not yet know how often that happens. PLA-991 measures the orphan rate across the
  backfill and adds the FK only if it is zero. The columns are indexed either way.

## Consequences

- **+** "No data" becomes distinguishable from "broken", which is the failure that prompted
  this work.
- **+** The join keys upstream already publishes (`hosted_by_camp`, `located_at_art`) become
  usable. Events can render a camp *name* instead of the raw uid they display today.
- **+** `accepting_campers` ("Looking for new campers") becomes queryable — the only
  machine-readable signal that a camp is recruiting.
- **−** The data is now a mirror and can go stale. Mitigated by `bm_sync_runs` plus the
  staleness alert in PLA-993; staleness is at least observable, where emptiness was not.
- **−** A second exception to the tenant-scoping rule now exists. If a third appears,
  consider a naming convention (`bm_` here is already a hint) or a lint rule, rather than
  letting the exception quietly become the norm.
- **−** Column-level grants must be updated whenever a column is added, or the new column is
  invisible to anon. This is the safe direction to fail, but it is easy to be surprised by.
