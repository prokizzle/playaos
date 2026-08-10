# Packing template sources — design

**Status:** Approved
**Date:** 2026-08-09

## Context

`packing_template_items` (ADR-071) holds a single curated, cited, 70-item base list, replacing
a 285-item list ("Burning Man Packing List" by Jessie Newburn) that was uncited and stated some
contested advice as fact. That old list is frozen at `scripts/packing-dedupe-legacy-list.ts`
(`LEGACY_PACKING_LIST`) (since moved to `packages/db/src/seed/packing-template/community-source.ts`
as `COMMUNITY_PACKING_LIST` — see Task 2 of the implementation plan), kept only so
`packing-dedupe-dry-run.ts` can classify existing camps' data against the names they were
originally seeded with. Its header explicitly says not to reuse it as a seed source.

The user wants that content back — not as a replacement for the curated base, but as an
additional list they can opt into, since it's more thorough than the curated set even though
less rigorously sourced.

## Decision

### One base table, tagged by source

`packing_template_items` gains a `source_list` column: `'curated'` (default, the existing 70
items) or `'community'` (the 285 Newburn items, newly seeded). A CHECK constraint validates the
two values, matching the existing `status` / `preferred_shelter` column pattern in this schema —
extending it to a third source later is a one-line migration, not a new table.

The community rows are generated from `LEGACY_PACKING_LIST` — the same frozen data the dry-run
tool already depends on. That file's "do not reuse" comment is updated, not removed: it was
guarding against silently reviving per-org copy-on-seed (the exact defect ADR-071 fixed), not
against a second, explicit, opt-in read of the same frozen data. The dry-run classifier and the
community-source generator both need the identical historical list to stay meaningful, so one
source of truth is correct, not a violation of the original guardrail's intent.

### Per-user join, not per-org

A new table, `packing_template_source_joins_user` (`supabase_user_id`, `source_list`, unique on
the pair), mirrors the shape of `packing_template_hides_user` — presence means joined. `curated`
is always included and is not itself joinable/leavable. Org-level joins (a camp admin opting
their whole camp into a source) are out of scope — nothing in this request needs it, and it can
be added later following the same `_org` / `_user` table-pair pattern the hides already use.

### Resolver: filtered at the query, not in the merge

`getResolvedPackingList` fetches the caller's joined sources and includes base rows where
`source_list = 'curated' OR source_list = ANY(joined)`. The pure resolver (`packing-resolver.ts`)
doesn't gain source-filtering logic — filtering happens in the SQL that builds its `base` input,
the same way shelter filtering happens inside the resolver but source filtering happens before
it, since source membership isn't a per-request context is (it's the caller's standing
preference, not something to recompute per merge). `BaseItem` and `ResolvedItem` gain an
optional `sourceList` field, populated for base-layer items only, so `playaos_my_packing_list`
can label community items distinctly (no dedup between curated and community items — accepted
per the earlier answer; occasional near-duplicates are hidden individually via the existing
`playaos_hide_packing_item` if unwanted).

### No change to the stateless template tool

`playaos_get_packing_template` (and the public REST endpoint / marketing site that share
`getPackingTemplate()`) stays curated-only and unpersonalized. It has no account lookup today
(unlike `playaos_my_packing_list`, which already resolves the caller's account) and is the one
canonical view multiple surfaces share — adding per-caller state to it would diverge it from
those other consumers for no benefit, since source-joining is inherently a personal preference.

### New MCP tools

- `playaos_list_packing_sources` (read) — lists available sources and which the caller has
  joined. Same shape as `playaos_my_camps`: a discovery tool, not an action.
- `playaos_join_packing_source` / `playaos_leave_packing_source` (write) — `source` is
  `z.enum(["community"])` for now (curated is never a valid argument, since it can't be left).

## Consequences

- `playaos_my_packing_list` output items gain an optional `sourceList` field; existing
  consumers reading `slug`/`category`/`name`/etc. are unaffected by the new field's presence.
- Joining `community` roughly triples the items in a caller's resolved list (70 → up to 355)
  with no attempt to reconcile near-duplicates against the curated set.
- The Newburn content ships without the citation/contested-advice review the curated base
  received — `playaos_list_packing_sources`'s description says so explicitly, and joined
  community items carry `sourceList: "community"` in every read, so a client can render that
  distinction rather than presenting all items with equal confidence.

## Related

- [ADR-071: Packing list composition](../../decisions/071-packing-list-composition.md)
