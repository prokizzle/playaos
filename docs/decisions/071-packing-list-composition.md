# 071. Three-layer packing list composed at read time, with shelter-aware defaults

**Status:** Accepted
**Date:** 2026-08-08

## Context

The packing list was a static TypeScript constant (`DEFAULT_PACKING_LIST`, 285 items)
copied into `packing_list_items` once per org by `seedDefaultPackingList`, guarded by an
existence check. Three defects followed directly from copy-on-seed:

- **Camps are frozen at creation.** An org created in 2025 can never receive an
  improvement to the base list — there is no mechanism by which it could, short of a
  data migration per change.
- **Nothing knows what you sleep in.** `shelters.shelter_type` already distinguishes rv,
  shiftpod, tent, hexayurt, car, truck, van, and trailer, and `shelter_assignments`
  already links a member to one, but the packing list ignored all of it — a shiftpod
  camper read tent-stake advice and an RV camper read both.
- **The content was one blog post,** uncredited-generator, uncited, and stating
  contested advice as fact (the clearest case: "no under-tent tarp," where community
  gear advice and Surviving Burning Man disagree).

Separately, "personal" packing was split across two unrelated stores —
`personal_items` (global, keyed on `supabase_user_id`) and `member_packing_items`
(org-scoped, keyed on `profiles.id` + year) — so a member's checkmarks did not follow
them between the marketing dashboard and their camp portal.

## Decision

### Three layers, composed at read time

| Layer | Table | Scope |
|---|---|---|
| Global base | `packing_template_items` | New — no `org_id`, no `supabase_user_id` |
| Camp | `packing_list_items` | Existing, `org_id`-scoped |
| Personal | `personal_items` | Existing, `supabase_user_id`-scoped (deliberately global, not org-scoped — a person's gear is a fact about them, not about the camp they're in this year) |

`resolved = (global − hidden) + camp adds + personal adds`, with `notes`/`qty`/`unit`
taken from the highest layer that specifies them (personal beats camp beats global) and
the shelter filter applied last. One pure resolver function
(`packages/db/src/queries/packing-resolver.ts`) serves the MCP tools,
`/dashboard/packing`, and `/member/packing`, so the merge rule has one implementation to
keep correct. `packages/db/src/queries/packing-composition.ts` wires the resolver to
real reads (base rows, camp/personal adds, both hide sets, and status).

### Identity is a slug, not a uuid

Global items carry a stable natural key (`slug`, e.g. `shelter/rebar-caps`) in addition
to their uuid primary key. Every hide, override, and status row references the slug,
never the uuid. The base list is regenerated wholesale by a generator
(`packages/db/src/seed/packing-template/`), so uuids are not stable across
regenerations — keying anything user-owned to a uuid would orphan it on the next
regen. Slugs are stable as long as an item means the same thing; camp and personal
"add" rows get synthetic slugs (`camp:<uuid>` / `me:<uuid>`) so the single status table
can key on slug uniformly across all three layers.

### Two hide tables, not one nullable-owner table

`packing_template_hides_org` (`org_id`, `slug`) and `packing_template_hides_user`
(`supabase_user_id`, `slug`) are separate tables rather than one hides table with a
nullable owner column. Each gets an RLS policy that is a plain equality check
(`org_id = current_org_id()` / `supabase_user_id = current_supabase_user_id()`). A
single table with a nullable owner would need a branching policy — the shape that
produced the deny-all incidents in [ADR-061](061-rls-for-browser-sessions-must-key-on-sub.md).

Both hide-table policies, and the single `packing_item_status` policy, are declared
`FOR ALL`, not `FOR SELECT`. This was not the first draft: Task 1's TypeScript schema
and Task 2's migration SQL initially specified different grants for the same three
tables — the hide tables were select-only in one of the two, which would have made it
impossible to ever write a hide row, a functional bug rather than a style choice. Caught
before either was applied, and reconciled toward `FOR ALL` everywhere, since hide/un-hide
and status read/write are both writes the owner must be able to perform, and Postgres
ORs permissive policies together anyway — a select+write split buys no extra
restriction, only a second policy name to keep in sync.

### Status unification

One table, `packing_item_status` (`supabase_user_id`, `slug`, `year` →
`have | need | packed | nope`), replaces the org-scoped `member_packing_items` and
`member_custom_packing_items` writes for every layer, because camp and personal adds
now carry slugs too.

### Shelter inference

`playaos_get_packing_template` resolves shelter, when not passed explicitly, in order:
the caller's `shelter_assignments` → `shelters.shelter_type` for the org and active
year, then `global_accounts.preferred_shelter` (new nullable column), then unfiltered.
A wrong inferred filter is worse than none, because the caller cannot see that
filtering happened — so an ambiguous case falls through rather than guessing.

`resolveShelterType()` (`packages/db/src/queries/shelter-preference.ts`) takes an
optional `orgId` to scope the assignment lookup. This parameter was not in the first
implementation: `profiles_supabase_user_id_org_id_key` is unique on
`(supabase_user_id, org_id)`, not on `supabase_user_id` alone, so one Supabase user can
hold shelter assignments in more than one camp. Without org scoping, a user active in
two camps could have org A's packing list filtered by an unrelated shelter assignment
from org B — a cross-tenant data leak into filtering logic. Caught and fixed
(scoping the assignment join to the caller's org) before this ever reached production.

### Joinable sources (2026-08-09 extension)

The curated base was deliberately narrower than the 285-item list it replaced (see "Content
rebuild, not an edit" below) — thoroughness was traded for citations and a single
non-contradictory voice. That trade isn't free: the old list covered more ground.

Rather than re-litigating that trade, `packing_template_items` gained a `source_list` column
(`'curated'`, always included, or `'community'`, opt-in) and a per-user join table
(`packing_template_source_joins_user`, same shape as the hides tables). Joining `'community'`
re-adds the old 285-item list — the exact frozen data at
`packages/db/src/seed/packing-template/community-source.ts` — as an additional, clearly
labeled (`sourceList: "community"` on every resolved item) source, not a replacement. No dedup
between curated and community items: a caller who joins both may see the same idea worded two
ways, and can hide either individually via `playaos_hide_packing_item`.

This is per-user only. Org-level source joins (a camp admin opting the whole camp in) would
follow the same `_org` / `_user` table-pair pattern the hides already use, but nothing has
asked for it yet.

### Content rebuild, not an edit

`packing_template_items` is populated by a real generator
(`packages/db/src/seed/packing-template/source.ts` + seed loader) committed alongside
the research it draws from (`docs/research/2026-08-08-packing/`), so the old
"regenerate via the seed generator; do not hand-edit" header — previously
unenforceable, because no generator existed — becomes true. New items go in
`source.ts` and must cite anything numeric, safety-relevant, or contested; items left
uncited are the self-evident ones ("sunscreen").

The rebuild is a full replacement (70 curated, cited items), not an incremental edit
of the 285-item original, and three of its first-draft citations pointed at the wrong
source — the Shiftpod manufacturer homepage, for facts that actually live in the
community-maintained unofficial manual and a third-party manufacturer's own spec sheet
(a 1,300 CFM swamp cooler spec, and the Horizon vs. Expedition A/C port sizes). A
reviewer cross-checked every numeric claim against the archived research reports and
these were corrected before merge.

## Alternatives considered

- **Keep the list a TypeScript constant, add shelter tags to it.** Rejected: this
  preserves the frozen-at-creation defect entirely — a const compiled into the app can
  update the code, not a camp that already copied it. Shelter tagging needs to reach
  existing camps without a data migration per change, which only a table read at
  request time provides.
- **Reuse `packing_catalog_items` as the curated base.** Rejected: that table is a
  community-submitted, vote-ranked pool with a different trust level from a
  cited-and-verified base list. Conflating them would either dilute the base with
  unvetted submissions or block community submissions behind a curation bar meant for
  the base. `packing_catalog_items` stays exactly as it is; a maintainer may later
  promote a high-vote catalog item into the template, but that promotion flow is not
  part of this change.
- **One hides table with a nullable owner column.** Rejected — see above; a branching
  policy on ownership is the shape ADR-061 already identified as risky.

## Deviations from the original plan, found during implementation

**The camp-copy dedupe migration is not part of this change.** The original plan had
one migration fold every existing camp's frozen packing-list copy into the new
composed model, including dropping `member_packing_items` and
`member_custom_packing_items` once their data was carried forward. A high-scrutiny
review of that migration — justified because it runs a real `DELETE` against every
existing org's data — found the carry-forward was incomplete: it only covers rows
promoted to overrides during dedupe, which a dry-run reporter (`scripts/
packing-dedupe-dry-run.ts`, included in this change) measured against the real
overlap between the old 285-item list and the rebuilt 70-item base by exact name: **2
matches**. That's the accepted consequence of a full content rebuild rather than a
light edit, but it means dropping either table as planned would have:

- destroyed nearly every member's packing status outside that small overlap,
- permanently destroyed `member_packing_items.member_notes`, which has no destination
  column in the new schema, and
- broken five live portal files that read and write these tables today, with no task
  anywhere in the plan that migrates them off.

A second review pass, after the drop statements were removed, found the fix itself
introduced a new bug: with `member_custom_packing_items` surviving, its pre-existing
`ON DELETE CASCADE` to `packing_list_categories` became reachable by the migration's
category-cleanup step, which deletes categories left with zero base-item rows —
silently cascading into every member's custom items in an emptied category. Both
issues were fixed on the working branch (an explicit `NOT EXISTS` guard closes the
cascade), but a further review found a defect the per-task reviews could not see:
**`packing_template_items` has no seed migration wired to run before the dedupe
migration would**, so on the original combined branch the dedupe's name-matching
joins would run against an empty table on first merge — the DELETE would silently
no-op today, and become a live, unmeasured DELETE the moment someone fixed the
seeding gap without re-running the dry-run first.

**Human decision: split the delivery.** This change ships the base table, its seed
migration (below), the resolver, composition, MCP surface, public API, and the
retirement of the old copy-on-seed path — everything needed to serve the curated,
shelter-filtered list today. The camp-copy dedupe migration (folding existing camps'
frozen copies into overrides, deleting true duplicates) is held for a follow-up PR,
gated on running `scripts/packing-dedupe-dry-run.ts` against real prod-shaped data —
not just an empty freshly-migrated database — and reading the counts, per the
migration's own stated precondition. Both old tables (`member_packing_items`,
`member_custom_packing_items`) remain fully intact in this change regardless; the
portal keeps working exactly as before. Retiring them — migrating the portal to
`packing_item_status` / `getResolvedPackingList`, deciding where `member_notes`
goes, then dropping — is tracked as **PLA-1071**, out of scope for both this change
and the follow-up dedupe PR.

**The seed gap itself is fixed in this change.** `seedPackingTemplate()` (the
upsert-by-slug function that loads `source.ts`'s curated content into
`packing_template_items`) had no caller anywhere in the repo — a final review found
the table would ship empty, silently returning nothing from the public packing page,
the MCP tools, and the ChatGPT connector. Since Supabase migrations are this repo's
only prod-mutation path from CI, the fix generates the seed data as a real migration
(`supabase/migrations/20260808210000_seed_packing_template.sql`, built by
`scripts/generate-packing-template-seed-sql.ts` from `generateTemplateRows()`'s
live output) rather than inventing a deploy-time TypeScript execution step. A test
pins the migration's content against the generator's current output byte-for-byte,
so a future `source.ts` edit without a matching regeneration fails loudly instead of
shipping stale content with a green suite.

Dropping `personal_items.status` (folded into `packing_item_status`, per the plan)
broke `packages/db/src/queries/packing-organizer.ts` mid-implementation — a file
backing the live `/dashboard/packing/organizer` route and the `playaos_my_packing_list`
MCP tool, which read and wrote that column directly. This was outside the plan's
originally scoped file list for that task; it was fixed in the same task by
repointing the organizer at `packing_item_status`, keyed by the item's `me:<uuid>`
slug and the same current-year scoping the migration's own carry-forward already uses.

A pre-existing, unrelated repo issue surfaced along the way: the new
`packing_template_items` table — public reference data by design, matching
`bm_camps`/`bm_art`/`bm_events` — tripped the static RLS-policy audit
(`packages/db/src/__tests__/rls-policy-audit.test.ts`), which had no way to know an
ungated public-SELECT policy was intentional here. Fixed by extending that audit's
`PUBLIC_OK_TABLES` allowlist rather than weakening the policy.

## Consequences

- New orgs start with an empty camp layer and compose against the base;
  `seedDefaultPackingList` is removed (not left as a no-op) and its two callers
  (`apps/platform/src/app/orgs/new/actions.ts`, `scripts/seed-reviewer-demo.ts`) were
  updated to stop calling it. `seedDefaultChecklist` is unaffected — it seeds a
  separate domain and keeps its copy-on-seed shape.
- `DEFAULT_PACKING_LIST` is deleted; `services/api/src/routes/public/packing-list.ts`
  now reads `packing_template_items` directly.
- `playaos_get_packing_template` gains an optional `shelter` parameter with the
  inference order above. `playaos_my_packing_list` is repointed from the raw personal
  layer to the merged three-layer view (the tool briefly existed as two names,
  `playaos_my_packing_list` and `playaos_my_resolved_packing_list`, before shipping —
  collapsed into one before merge so a caller has exactly one "my packing list" to
  reason about). `playaos_set_packing_item_status`, `playaos_hide_packing_item`, and
  `playaos_unhide_packing_item` are added so that same composed view is actionable —
  have/need/nope/packed/camp_has and hide/unhide all key on the `slug` the read tool returns,
  for any layer (base, camp, or personal).
- Joining `community` (`playaos_join_packing_source`) increases a caller's resolved list
  by up to 285 items (70 curated → up to 355 items) with no attempt to reconcile
  near-duplicates against the curated set. Every resolved item's `sourceList` field says
  which source it came from, so a client can render the distinction rather than presenting
  all items with equal confidence.
- RLS on all three new tables is exercised by `pnpm test:rls`, not just the static
  audit, per ADR-061 — the static audit cannot distinguish a working policy from one
  keyed on a claim a browser session never sends.
- The portal member page (`apps/portal/src/app/member/packing/`) and admin packing list
  now compose through `getResolvedPackingList` (PLA-1071). The marketing dashboard
  organizer still reads the personal layer directly. New camps see the curated base on
  the portal packing page. `member_packing_items` / `member_custom_packing_items` remain
  until a verified drop.
- **The camp-copy dedupe migration is deferred, not included in this change.** See
  Deviations above. `scripts/packing-dedupe-dry-run.ts` ships here so the follow-up PR
  can be gated on it; the migration that actually performs the dedupe/delete does not.
  Existing camps keep their frozen packing-list copy exactly as before until that
  follow-up lands — nothing about their data changes in this change.

## Amendment (2026-11-09): status stays per year, not per event (playa-0i3qp.11.64)

ADR-128 introduced canonical events, and ADR-132 put an event scope on published contracts. A camp
can now run two events in one year, so it had to be decided whether `packing_item_status` and
`packing_item_placements` gain an `event_id`. They do not. Personal packing stays keyed by
`(supabase_user_id, slug, year)`, with no `event_id` and no `org_id`, as ADR-128 and ADR-132 already
listed it among the annual surfaces. A member packs one set of gear per season, and the same personal
list serves every camp they belong to.

What changes around it:

- Every read and write resolves the year from the selected event (`resolveOptionalEventStorageYear`
  in the API, the rendered scope token in the portal). The member page states that the status covers
  that year, every event in it and every camp the member belongs to.
- `unpackAllForYear(supabaseUserId, year)` resets one member's one year in one transaction: `packed`
  becomes `have` and the year's placements are deleted. `need`, `nope`, `camp_has` and member notes
  are untouched. It first takes the member's per-year packing advisory lock (`lockPackingYear`), which
  every placement insert also takes after its camp-item lock, so a placement written mid-reset waits
  instead of keeping its bag while its status is reset. It then locks placement rows and status rows,
  each in slug order, the same order item writes use. It takes no container or camp-item lock, and a
  camp-item delete removes placements before statuses, so it cannot form a lock cycle. The portal
  action and `POST /api/v1/packing/unpack-all` take the year from the scope and never from the
  active year, and both refuse an archived event (403 `EVENT_READ_ONLY`). There is no MCP or public tool.
- `countPackingStatusBySlug(orgId, year)` counts only base slugs and the `camp:` slugs whose
  `packing_list_items` row belongs to `orgId`. Status rows carry no org, so before this a member of two
  camps added the other camp's adds and their own `me:` adds to the counted rows.

Re-keying status by event would have split one season's packing into copies that drift apart, and
needed a backfill guess for every existing row. If per-event packing is ever needed, it belongs in a
new event-scoped layer, not in this table.

## Amendment (2026-11-10): the shelter lookup follows the request scope (playa-0i3qp.11.5.12)

`resolveShelterType()` used to match the caller's assignment on `shelters.year = Y`. An event-created
shelter stores `event_id` and no `year`, so it never matched and the member got the unfiltered list.
The lookup now takes a required `PackingShelterScope`, and `getResolvedPackingList` and
`isKnownPackingSlug` require one too:

- `event`: `shelters.event_id = E`, whatever year the row carries. No legacy year provenance.
- `annual`: `shelters.year = Y AND shelters.event_id IS NULL`, so an event's shelter of the same year
  never answers.
- `none`: no assignment lookup. The explicit `shelter` argument and `global_accounts.preferred_shelter`
  still apply.

Callers derive it from the request's event scope, never the clock. A caller that cannot name one event
passes `none` rather than a year-keyed fallback: a year shared by several events, the `/api/v1`
packing default (active year, no params), the `/api/v1` packing organizer routes (they take no
`eventId`), the camp-wide admin view (no member), and the orgless personal views (public packing API,
`playaos_my_packing_list`, placement and single-item helpers). The year that keys packing status is
unchanged.

## Related

- [ADR-128: Canonical organization events and participation](128-canonical-organization-events-and-participation.md) — personal packing keeps its non-tenant, per-year key (amendment above)
- [ADR-132: Event scope on published contracts](132-event-scope-on-published-contracts.md) — personal packing is an annual-only surface; events resolve to their year
- [ADR-036: Packing status model](036-packing-status-model.md)
- [ADR-061: RLS reachable from the browser must key on `sub`](061-rls-for-browser-sessions-must-key-on-sub.md)
- [ADR-063: Public reference tables are not tenant-scoped](063-public-reference-tables-not-tenant-scoped.md)
- PLA-1071 (portal member/admin packing now reads `packing_item_status` / `getResolvedPackingList`; `member_notes` lives on the status row — [ADR-080](080-packing-status-member-notes.md). Dropping the old tables is still a follow-up after production verify.)
