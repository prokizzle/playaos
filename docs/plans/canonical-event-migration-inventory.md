# Canonical event migration inventory

**Date**: 2026-10-28
**Source revision**: `abf78383c` (local `origin/main` at audit start).
**Decision**: [ADR-128](../decisions/128-canonical-organization-events-and-participation.md).
**State**: Design/inventory complete for this source snapshot; implementation and live-data preflight remain separate Beads issues. This document is a mapping specification, not a task/status tracker.

## Scope and reproducibility

The audit reads tracked schema/domain/application sources in the isolated `feat/canonical-events` worktree. It does not query production, connect to user Supabase stacks, infer deployed policy from Drizzle declarations, or include unrelated root-checkout edits. SocratiCode search and dependency graph supplied orientation; the graph is older than this worktree and does not replace tracked-source inspection.

Four tab-separated source manifests accompany this mapping:

| Manifest | Contents |
|---|---|
| [Schema](canonical-event-schema-inventory.tsv) | All 162 `pgTable` declarations in `packages/db/src/schema`, declaration locations, annual fields, constraint names and target identity class |
| [Views](canonical-event-view-inventory.tsv) | All 69 `pgView` declarations and their event-projection treatment or justified exception |
| [Consumers](canonical-event-consumer-inventory.tsv) | 2,450 lexical candidate source/test rows (regenerated at `cc46265d9`) with a disposition, owner and reason per row; includes imported camp websites/native consumers. Signals and matching line numbers are computed at scan time and printed by `--explain`, not committed (playa-0i3qp.11.24) |
| [SQL references](canonical-event-sql-reference-inventory.tsv) | 272 historical migration files matching identity/operational signals; reference only, never edit/replay old migrations to implement this change |

These are conservative source candidates, not 2,450 proven defects or a promise to change every file. A table reference without `year` may still need scope from its parent. Conversely, `bm_events.event_id`, Google/provider event IDs and personal/public years are not canonical tenant event IDs. Generated OpenAPI/SDK output is regenerated from migrated contracts, not hand-edited based on this lexical manifest.

## Implementation outcomes (2026-10-30)

The schema, mapping ledger and synthetic `.10.1` backfill rehearsal are implemented in source and merged through PR #2204. The shared `.10.2` backfills for applications/documents, finances and logistics are merged through PRs #2206, #2207 and #2208. Each runner preserves source identity, links only from explicit provenance, and leaves ambiguous associations unresolved. A rollback-only `.10.3` preflight now runs all four backfill stages in one transaction and reports unresolved source rows without persisting changes. Its isolated integration rehearsal verifies missing-provenance blocking, rollback, partial-stage recovery and idempotent retries. The production-data preflight and cutover remain separate and have not been run. See the [migration preflight and recovery runbook](../runbooks/canonical-event-migration.md).

The `.11.1` query cutover adds `event_participation_summary`, an organization/event-keyed, security-invoker projection with confirmed, attending, awaiting-response, not-attending, waitlisted, pending, legacy-unknown, build and strike counts. It includes zero-participation events and never picks an event by year or active status. Synthetic same-year and authenticated-role checks pass on isolated Supabase. Event finance now has a separate `event_dues_summary` projection; its migration and Drizzle declaration use invoker security and revoke browser-role access because finance aggregates are read through privileged server-side query helpers. The existing annual `dues_summary` and its consumers remain on the legacy path until writer and report cutover.

The `playa-0i3qp.11.1.4` query exposes event dues-line/payor detail by organization and canonical event. It joins event lines to the organization-wide payment root only for payment state/date/method and never treats the root transaction amount as event revenue; annual year-based reads remain a separate compatibility path.

The next `.11.1` slice adds `event_daily_headcount`, keyed by organization, event and date. It derives its date window from the event and any configured phases, counts only confirmed attendees with known arrival/departure dates, and reports unknown-date totals plus the legacy proportional projection separately. It includes zero-attendee dates and uses security-invoker RLS. The old `daily_headcount` remains until event-scoped consumers cut over.

The event shift coverage projection is keyed by organization and event, includes events with no shifts, and excludes canceled or waitlisted signups from filled capacity. Legacy active-year shift projections remain until their event consumers cut over.

The event logistics report extension adds RV amperage/length totals, shelter type/capacity/occupancy totals, arrival-date dietary alerts for confirmed attendees, and shirt-size counts for confirmed attendees. These projections require explicit organization and event filters; health details are server-only, while the existing annual views remain for legacy consumers until route cutover.

The `playa-0i3qp.11.1.5` slice closes the view inventory. Ticket gaps, per-participant dues breakdown and payment status, vehicle-pass capacity, and build- and strike-window headcounts now have event-keyed, server-only projections. The build window counts confirmed attending participants flagged as build crew or arriving before the selected event's own start date. The strike window counts those flagged as strike crew or departing after its end date. No year-based event bounds are used. Payment status keeps the `get_payment_status` thresholds, but computes owed and paid amounts from event-keyed fee assignments and dues lines and excludes refunded lines. Every `pgView` declaration now has a row in the [view inventory](canonical-event-view-inventory.tsv): either a canonical event projection, an annual compatibility view with its named event replacement, or a justified exception (see below). The annual views remain for legacy consumers until their routes cut over (`.11.2`/`.11.5`). The legacy `ticket_gaps` and `sap_summary` declarations have no organization filter. They are retained unchanged for compatibility, and their retirement is tracked with the other legacy readers in `.11.5`.

Discovery rules: parse tracked `packages/db/src/schema/*.ts` declarations matching `export const NAME = pgTable/pgView("NAME"...)`; collect annual fields named with `year`. Scan tracked `.ts`, `.tsx`, `.sql` in apps, packages, services, root src, scripts, E2E and Supabase, excluding native generated platform trees, node_modules, dist and embedded docs. Classify `/migrations/` separately. Signals are (1) legacy camp/member/work-weekend tables and active-year/rollover/date-bound helpers, (2) exact `year/campYear/camp_year/acceptedYear/accepted_year` words, (3) exported schema symbols from event-affected domains, and (4) exact operational/provider `eventId/event_id/googleEventId/providerEventId` words. Each row records hit lines; no secrets or source contents are copied. Re-run these source rules at the actual implementation revision before closing the consumer inventory.

### Consumer dispositions (`playa-0i3qp.11.5.7`)

`scripts/canonical-event-consumer-inventory.ts` implements these discovery rules. Signal (1) is the words `member_camp_years`/`memberCampYears`, `camp_years`/`campYears`, `summer_camp_events`/`summerCampEvents`, `summer_camp_rsvps`/`summerCampRsvps`, `getActiveYear`, `getActiveCampYear`, `getPlanningYear`, `upsertCampYear`, `rollover_year`, `org_event_bounds` and `default_event_bounds`. Signal (3) is the camelCase schema symbols whose [schema manifest](canonical-event-schema-inventory.tsv) identity class is not one of the three retain-current-org, retain-personal or retain-global classes. Run at `abf78383c`, the script reproduces the original 2,339 rows exactly. The script itself and its tests are excluded so it does not list itself.

Each row also gets a `disposition`, `owner` and `reason`. Rules apply in this order:

| Disposition | Rule |
|---|---|
| `removed` | The file was in the previous manifest but no longer exists or matches a signal |
| `historical` | A migration path or `scripts/backfill-*`; never edited to implement the cutover |
| `legacy-backend` | `apps/wafflecamp`, behind the ADR-103 backend guard |
| `migrated` | Uses the event resolver (`resolveEventScope`, `resolveRequestEventScope`, `getRequestEventContext`, `getRequestEventScope`, event-scope query/body helpers, event context selection) or an event-keyed `getEvent*`/`listEvent*` query outside comments, and has no legacy-context signal left. It also has no migration blocker: a `new Date().getFullYear()`/`getUTCFullYear()` clock-year fallback, an annual drizzle comparison on a year column (`eq`, `ne`, `gt`/`gte`/`lt`/`lte`, `inArray`/`notInArray`, `between`), a year comparison in SQL text (`dp.year = ${year}`, `"year" = $1`, `year IN`, `= ANY`, `>=`, `BETWEEN`) or with an interpolated column on either side (`${view.year} = ${scope.year}`; on the value side only symbolic operators, so prose such as `fall in ${scope.year}` does not count; a line that also says `event_id IS NULL` is a guarded annual arm and does not count), or an import/re-export of the `active-year`/`camp-years` modules. Year words and `year: number` resolver inputs may remain, since ADR-132 still accepts `year` |
| `annual-exception` | An ADR-132 annual-only surface: bookkeeping years/close/rollover, inventory, photo export, the Burning Man catalog, personal packing or the directory `yearsAttended` card |
| `external-id` | Every event-id word is a provider, Google Calendar, Burning Man catalog or outbound-webhook delivery id (or the path is a webhook/calendar/catalog module), and the file has no year, legacy or event-affected-table signal |
| `owned:<bead>` | The longest path prefix in `scripts/lib/canonical-event-inventory-owners.ts` whose bead is in `OPEN_OWNERS` (`scripts/lib/canonical-event-inventory-exceptions.ts`). A prefix whose bead is in `CLOSED_OWNERS` no longer owns anything; its files fall through to the rules below (playa-0i3qp.11.5.11) |
| `reviewed-exception` | The exact path is an `ACTIVE_YEAR_READERS` entry (its ratchet reason) or a `REVIEWED_EXCEPTIONS` entry (`scripts/lib/canonical-event-inventory-reviewed.ts`). Each entry names an ADR-132 rule and says what the file does with the annual data. A test whose subject is one inherits the subject's classification. `--check` fails an entry the file no longer needs: it classifies the file with the map left out, and the entry stays only if the file would otherwise be unclassified |
| `not-annual` | No open owner, no legacy-context word in code, and no migration blocker |
| `unclassified` | None of the above. Not allowed for any discovered file |

At `cc46265d9` the manifest has 2,450 rows: 2,448 discovered and 2 removed (the deleted member attendance gate and its test). The 1,486 source candidates break down as follows:

| Disposition | Source candidates |
|---|---|
| owned | 947 (`.11.2` 349, `.11.3` 187, `.11.4` 152, `.11.5` 255, `.11.10` 4) |
| legacy-backend | 489 |
| migrated | 25 |
| annual-exception | 18 |
| external-id | 2 |
| historical | 4 |
| removed | 1 |
| unclassified | 0 |

The 964 test rows use the same rules (owned 655, legacy-backend 267, migrated 26, annual-exception 12, external-id 3, removed 1). Since the closure (playa-0i3qp.11.5.11) a test row may not stay unclassified either. Of the owned source candidates, 202 still have a legacy-context signal.

`pnpm tsx scripts/canonical-event-consumer-inventory.ts` regenerates the manifest. `--check` and the root test `src/__tests__/canonical-event-consumer-inventory.test.ts` fail in these cases:

- A discovered source candidate, or any file with a legacy-context signal, has no row.
- A discovered source candidate matches no disposition rule.
- A source candidate's stored disposition differs from what it classifies as now, for example a `migrated` file that gains a `getActiveYear` call.
- A source-candidate row has no disposition or reason, or is unclassified.

They only warn about a missing test row with weaker signals and about a stale row. Line-number drift therefore never fails the check.

The committed TSV holds only stable columns (`path, surface, kind, disposition, owner, reason`), so a row changes only when a file is added, removed or reclassified. That keeps PRs in different areas from conflicting on it (playa-0i3qp.11.24). On a conflict, take either side, `git add -N` new files, regenerate, then run `--check`.

## Table and column mapping

Every table has a baseline classification in the schema manifest. The following defines the target ownership and columns for classes requiring changes. `event_id` means a canonical org-owned UUID, not an alias for calendar year. Existing `user_id` columns that reference profiles keep their IDs/names where renaming is unnecessary; new participation uses `profile_id` explicitly.

| Source | Target and mapping | Identity/constraint treatment |
|---|---|---|
| `organizations`, `profiles` | Preserve org/person IDs, Supabase link, roles, membership defaults and personal data | Add unique `(org_id, id)` target on profiles if needed; current per-org auth uniqueness remains |
| `camp_years` | `events`; year/status/lessons/rolled-from map through explicit legacy provenance and source-event linkage | Source `(org_id, year)` maps to stable event UUID; no one-active-event constraint on new events |
| `member_camp_years` | `event_participations`; preserve UUID and profile, map year through source event, retain attendance/dates and all original logistics | Unique `(org_id, event_id, profile_id)`; typed specialization carries tickets/build/strike/container/transport details |
| `summer_camp_events` | Same canonical `events` with preserved UUID when possible; dates/capacity/description/window become event data; lodging/itinerary fields retain typed work-weekend detail | Remove `(org_id, year)` uniqueness after consumer cutover; never map to main camp event merely because year matches |
| `summer_camp_rsvps` | Same participation with explicit ID/provenance map; preserve nights/day-trip/dietary/payment evidence in appropriate detail/financial records | Same event/profile uniqueness; `amount_paid` is evidence, not a newly fabricated provider transaction |
| `applications`, `public_application_submission_receipts` | Replace operational `year` / `accepted_year` target with canonical event identity; preserve application ID, workflow state and receipt replay identity | Existing submitted application idempotency must return the same accepted event; receipt payload hash remains stable for old replay |
| Application audit/notes/scores/messages/workflow deliveries; interview tokens/bookings | Derive event from application when present; general org booking configuration remains org-level | Tenant/event parent links enforced; provider `google_event_id` remains untouched |
| `fee_tiers`, `dues_collections`, `fee_assignments`, `discounts_applied`, `scholarships`, `pricing_windows` | Replace operational year/camp_year with `event_id`; fees/waivers are configured per event | Unique keys include org/event plus existing profile/type/tier dimensions; preserve IDs and provider links |
| `discount_codes` | Keep code/provider identity; explicit event eligibility association replaces year as scope | Global code uniqueness is not silently weakened or copied; a shared code can have explicit eligible events |
| `payments`, `refund_events` | Preserve org-wide transaction/refund roots; line-item allocations associate obligations with events | Do not require participation or a single event on every transaction; preserve provider dedup, totals and refund attribution |
| `dues_payments` | Preserve line-item ID/payment links, replace operational year with event association where attributable | Unknown/donation amounts remain explicitly org-unallocated; no association guessed from timestamps |
| `documents`, `document_signatures`, reminders | Documents gain `event_id`; signature/reminder event derives from exact document; preserve signed snapshot/version/PDF and application link | Keep immutable signature identifiers/content and enforce cross-event parent consistency |
| `waiver_templates`, email templates | Keep system/org reusable templates | Event documents/messages select versions; templates are not signed artifacts |
| `shift_types` | Keep org-owned reusable role/type catalog | An event shift references an org-compatible type; event-specific copy/override is explicit, not type mutation affecting all events |
| `shifts`, `shift_signups` | Existing tables gain canonical event identity; participation eligibility enforced through same event/profile; maintain signup/assignment history | Existing shift/signup IDs preserved; atomic capacity locks/invariants operate on org/event/shift, including cancellation |
| `checklist_categories`, `checklist_items` | Retain reusable org definitions; new event requirement selection/snapshot defines the event's required content/mode/version | No silently changing completion meaning when template text changes |
| Checklist progress/custom items | Replace year with event/participation; retain completion evidence and custom item identity | Keys prevent another event inheriting completion; self acknowledgment is not legal signature |
| `commitments`, add-ons, member selections | Replace annual operating scope with event; definitions are event-owned (`event_id`) or reusable org-wide (`event_id IS NULL AND year IS NULL`); annual definitions keep `year` | Event selections may reference only their own event's or a reusable definition, enforced by the `enforce_member_{commitment,add_on}_definition_scope` triggers (ADR-129); choices/commitment values and financial obligations stay attached to their source event |
| `important_dates`, `tasks`, task comments | Add canonical event linkage; comments inherit task event; date markers do not define global identity | Replace year defaults and fixed build/strike rules with explicit event phase dates |
| `meetings`, date options, RSVPs | Event meetings use `event_id`, child records inherit; organization-only meetings remain explicitly org-wide | Do not make a general board meeting require camp attendance; null scope means org-wide only when contract explicitly permits it |
| Menu items/ingredients/daily notes | Event scopes dates/menu; ingredients inherit exact menu item | Same local date in two events cannot overwrite notes; event timezone determines display/day |
| `shelters`, assignments/payer requests | Preserve shelter/assignment identities as event arrangements; year becomes `event_id` | Org-owned asset catalog is distinct from this event placement; owner/guest/payment selection is event-specific |
| SAP allocations/day allocations/assignments | Replace year with event, preserving dates, slots and assigned IDs | Optional access-pass capability; existing day-capacity serialization must remain intact |
| Bike types/inventory and rentals | Fleet remains org-owned; rentals gain event identity, preserving consent/payment/check-in evidence | Avoid double-booking one asset across overlapping events; external vendor request IDs/agreements retain their identity |
| `admin_teams`, `admin_team_members` | Existing annual team instance gains event linkage; members inherit | Org admin privileges are not derived from a team/participation category |
| `inventory_items`, locations, transactions, audits | Stable assets/stock remain org-owned; separate event needs/allocation records carry `quantity_needed`, event packing/use requirements | Preserve existing cloned source IDs; do not deduplicate by similar name or reset stock on event rollover |
| `vendors`, quotes/payments/budgets/shopping | Stable vendor directory remains org-owned; engagements/quotes/budgets/shopping and attributable vendor payments gain event scope | A payment linked only to an org vendor cannot inherit an event automatically; explicit provenance/allocation is required |
| Givebutter integrations/widgets/tier mappings | Credentials/account connections remain org-scoped; year-scoped widgets/campaign configuration associate explicit events | Provider ticket/campaign/webhook IDs are preserved and never parsed as event UUIDs |
| Reminder settings/sends; kitchen briefing settings/sends | Keep org defaults/worker dispatch where useful; event scheduling/enablement and dedup include explicit event | Replace org/type/profile/week or org/date-only suppression with event-sensitive keys; do not duplicate already-sent work |
| Email/push logs/queues, notifications and photo export jobs | Preserve delivery/read/recipient identity; add event to payload/filter context where operation targets an event | Old payloads/version translation use provenance; no guessing from send date |
| `camp_settings`, org content/configs/services/provider connections | Preserve org defaults/credentials and reusable services; classify each key as org-default or event-specific configuration at cutover | Event dates/capability overrides/requirements do not remain hidden org-only keys |
| `member_groups`, memberships/tags | Keep enduring org crews/groups/tags | Event participation/crew assignment is explicit; group membership never grants event approval/access by itself |
| Marketplace/account/auth/security/rate-limit/service records | Preserve current identity and security boundary | Any embedded event filter is validated, but no wholesale conversion to tenant event UUIDs |

For profile relocation, `selected_dues_tier`, meownual acknowledgment, annual gate-derived state and event questionnaire answers become event/application/requirement facts. `playa_name`, prior experience, photo, contact, account setup and person preferences stay reusable org profile data. Existing `profiles.custom_fields` may contain both; questionnaire definition/mapping evidence determines ownership, and ambiguous answers are retained with provenance instead of cloned as confirmed answers for every event.

Parent enforcement target: an event-scoped child with both `event_id` and a resource FK must match `(org_id, event_id, parent_id)`. A participant-owned resource may reference `(org_id, event_id, profile_id)` on participation. Do not add an independent event FK that still permits attaching another event's application, document or shift. Financial transactions/donors and org-wide meetings are explicit exceptions, not nullable ambiguity on every operational table.

## Non-event annual/ID exceptions

- `bm_camps`, `bm_art`, `bm_events`, occurrences, embeddings and sync runs keep public dataset years and upstream IDs. Sync provenance/migration mappings remain global where currently global. A camp's private operational event may reference an edition without tenant ownership of the public dataset.
- `packing_item_status` and `packing_item_placements` are global personal state keyed to Supabase identity/slug/year, not org participation. Curated/source joins, global catalog/personal items/containers remain personal/public. The migration must not copy or expose one person's state to every camp. Event packing requirements are separately contextualized through shared composition, without rewriting this personal season identity.
- Legacy `member_packing_items` / `member_custom_packing_items` are already retirement candidates (PLA-1071); preserve/reconcile evidence without resurrecting them as canonical packing writes.
- `profiles.year_joined`, birthdays, true fiscal/annual membership periods and `vendor_quotes.prior_year_amount` are historical metadata. They do not become event FKs.
- `outbound_webhook_deliveries.event_id`, webhook `provider_event_id`, Google `google_event_id`, Documenso IDs and native calendar IDs retain external/delivery semantics. Rename new arguments in contexts that would otherwise conflate them.
- `member_current_year` gets no event-keyed view. It is a wide profile and annual-logistics adapter. Event readers combine `listEventParticipations`, `camp_participation_details` and profile reads, so a second projection would duplicate canonical participation. Its remaining consumers (native companion types and generated database types) cut over in `.11.3`/`.11.4`.
- `container_manifest`, `inventory_by_location`, `inventory_by_category` and `inventory_shopping_list` stay organization-wide. `inventory_items` is reusable org-owned stock with no event identity. Event need and allocation records are not modeled yet. Until they exist, an event-filtered manifest would have to guess from the legacy `year` column. Event packing allocation is owned by `.11.4`/`.11.5`.
- Global worker leases (`scheduled_job_runs`), accounts/devices/provider credentials/auth tokens and personal calendar-feed tokens do not automatically become event-owned. Worker fanout/feed content must still respect event access.

## Views and functions

The view manifest covers every current declaration, including views whose event dependence is inherited from membership rather than an explicit year column. Examples needing event-aware output/JOINs include `member_current_year`, `member_dues_status`, `user_payment_status`, `shift_eligibility_pool`, `shift_gap_members`, `ticket_gaps`, `daily_headcount`, build/strike headcounts, kitchen allergen/ingredient projections, shelter occupancy and event budget summaries. A legitimate org-wide fleet/asset/template summary remains org-wide; its event-filtered drilldown must explicitly select event participation/allocation. `tshirt_size_totals` currently counts attending members in the active camp year; migrate it as an event-aware aggregate that preserves attendance filtering, not as an org-wide profile count.

| Function/path | Change |
|---|---|
| `getActiveYear`, `getActiveCampYear`, `getPlanningYear`, `hasNoCampYears` in portal-data | Replace operational decisions with authenticated selected/explicit event queries; no implicit server-year identity. Retain only documented transitional legacy adapters |
| `upsertCampYear`, `getCampYear`, `getCampYearsForUsers`, `getYearsAttended`, `isAttending` | Participation/event queries; preserve historical compatibility only through explicit mapping. Row existence currently counts as attended in one helper; do not silently convert unknown legacy rows into confirmed attendance |
| `rollover_year(uuid, integer, integer)` | Explicit same-org source/target event configuration copy with provenance; never copy paid state/signatures/registrations or clone owned assets. Preserve idempotency and per-tenant scope |
| `org_event_bounds(uuid, integer)`, `default_event_bounds(integer)` | Explicit event/phase bounds; old computed Labor Day fallback is allowed only in untouched legacy contract, never used to invent new/backfilled event facts |
| Summer-camp `event_in_org` / `event_open_in_org` helpers and policies | Canonical event/profile checks with real browser-session identity; do not copy obsolete `current_org_id()`-only policy declarations |
| Views/SECURITY DEFINER RPCs in historical SQL manifest | New forward migration recreates dependencies/privileges in order; historical definitions are not proof of current deployed shape |

RLS snapshot is database-generated policy evidence (ADR-082), not a function inventory or proof that an insert using arbitrary profile/event IDs is safe. At execution, capture the intended database's table/constraint/function/view/policy definitions and compare with this source manifest before changing it. No live database has been inspected in this design issue.

## Consumer boundaries and release ownership

| Surface | Examples and required treatment | Beads work |
|---|---|---|
| Database + portal-data | Shared schema/queries/gates/contracts, financial helpers and role predicates | `.2.*`, `.10.*`, `.11.1` |
| Portal | Member layout currently loads/creates an annual row; admin settings/years/bookkeeping and apply/onboarding must select canonical event | `.11.2`, `.3`–`.6` |
| Public API + typed client | Year-bearing request/response schemas such as shifts and bookkeeping, receipt replay, member/app/dues interfaces | `.11.3` |
| React/SDK/embed/MCP | Propagate event identity and distinguish public BM IDs; same-org private roster access still checked | `.11.3` |
| Imported camp sites | `apps/wafflecamp` and `apps/brc-pickleball-club` API facades/types and any remaining legacy direct readers must cut over; historical bundled migrations stay untouched | `.11.2`/`.11.3` |
| Native companion | `apps/wafflecamp-mobile` camp-year types/selectors/member API and queued/offline payloads need versioned event context; preserve current maintenance, legacy write freeze and auth activation controls | `.11.3`/`.11.4` |
| Workers, integrations, cache | Reminder/week suppression, meal briefings, application emails, provider campaign mapping and old queued job payloads | `.11.4` |
| Platform/root public | Org creation/defaults, org switch, personal packing, public reference discovery. Migrate operational assumptions; keep real personal/global exceptions | `.11.2`/`.11.3` |
| Tests, generated contracts, E2E | Schema/type fixtures, runtime policy/reconciliation cases, generated OpenAPI/client types, explicit authenticated demo E2E | Each owner; final gate `.8` |

The lexical manifests do not prove a root component is live. Check route reachability before touching root `src/components`; portal changes belong in `apps/portal`. Keep workspace namespace/published contract conventions. No native auth activation, production cutover, EAS publishing or release flag change is implied by event model migration.

## Concrete migration invariants

Preserve org/profile/application/payment/refund/document/signature/provider IDs; retain mapped participation/RSVP identity or a ledger explaining unavoidable collision handling. All event links are tenant-valid, all event-owned child links agree with their parent, and totals/rows reconcile per org/event/source—not just globally.

Event uniqueness replaces annual uniqueness, including profile-fee-type/year keys, member-checklist item/year, summer-camp org/year and event/date-dependent kitchen/access allocations. Public application receipts retain replay semantics for the original submission. An unmatched org donation can remain unallocated; a required event-owned shift or document cannot be silently unallocated at cutover.

A historical dependent row without a member-year row may justify a provenance-marked `legacy_unknown` participation so referential integrity is not satisfied by deleting the row; it does not justify asserting approval, consent or attendance. Missing active dates and ambiguous financial/document associations block the affected cutover.

The preflight/migration issues must test interrupted/repeated runs, source/target UUID collisions, unsupported legacy states, orphan tenants/profiles, current/archived data, New Year boundaries, shared transactions, old job payloads and regionals in the same year. Fixture counts and finance/signature hashes are recorded before/after. Existing user Supabase stacks are never the test fixture target.

## Cutover and compatibility exit

The authoritative sequence, writer quiescence and recovery boundary are in [ADR-128](../decisions/128-canonical-organization-events-and-participation.md#migration-and-source-of-truth-sequence). The concrete migration issues are `.10.1` through `.10.3`; consumer closure/contraction is `.11.5`. Do not mark these complete from lexical scan counts or from the sales UI working.

Inventory closure requires every strong legacy-context candidate to be migrated or justified as a historical/public/personal/fiscal exception; broader domain candidates are inspected by their owner. Public clients have event-aware versions, identified legacy adapters have documented removal conditions, queued jobs are drained/versioned, and no annual operational writer remains authoritative. A compatibility mapping that silently chooses one festival is not closure.

## Inventory closure (`playa-0i3qp.11.5.11`)

The consumer inventory is closed. `.11.5` and its closed children own no rows. Every discovered file is `migrated`, `not-annual`, `historical`, `external-id`, `annual-exception`, `legacy-backend`, a `reviewed-exception` with a named rule, or owned by an open cutover bead. `--check` fails on an unclassified row and on a `REVIEWED_EXCEPTIONS` entry that no longer classifies as one. `scripts/canonical-event-inventory-close.test.ts` pins the owner sets and the exception list.

`REVIEWED_EXCEPTIONS` groups its entries under these rules: `annual-scope-branch`, `test-fixture`, `schema-type`, `camp-year-lifecycle`, `no-event-id-table`, `sole-mapped-legacy-year`, `display-only`, `account-wide`, `mirror-writer`, `main-event-carry`, `reusable-document`, `attendance-history`, `historical`, `year-wide-guard`, `camp-year-rollup`, `past-years-archive` and `year-shared-message`. `reusable-document` covers one event-less document serving every event of its year, each event keeping its own signatures: the shared `eventOrSharedYearRows` predicate and the db, admin and member document reads (playa-0i3qp.11.101). It returns after playa-0i3qp.11.5.17 removed its last entry; the embed waiver is an active-year reader since then. `sole-mapped-legacy-year` covers a year's legacy event-less rows read on an event path only by the year's sole camp-year mapping (`soleMappedEventSql`); `main-event-carry` covers the legacy main event carrying its `member_camp_years` values while the writer mirrors them; `year-shared-message` covers an event-less broadcast listed for every event of its year. `camp-year-rollup` covers a whole-camp-year read, the year's annual rows plus every event of that year, each once, that reconciles with `getCampYearFinanceSummary` (the bookkeeping year export's ledger, playa-0i3qp.11.3.23, and the camp year list's date counts, playa-0i3qp.11.100). `past-years-archive` covers an earlier years' archive read, annual rows by year and events by their comparison year, that never reads the current scope (member past resources, playa-0i3qp.11.2.68). The rules, their entries and reasons live in `scripts/lib/canonical-event-inventory-reviewed.ts`; this page carries no per-rule counts, so two PRs that add reviewed entries do not conflict here.

Open cutover owners after closure:

| Bead | Owns |
|---|---|
| `.11.2`, `.11.2.62`, `.11.2.64` | remaining portal pages and member routes (`.11.2.62`: the admin readiness report's bulk reader) |
| `.11.3`, `.11.3.14`, `.11.3.21` | REST, SDK, embed and MCP readers |
| `.11.3.23` | the bookkeeping year export (`export-actions.ts`), which filters dues by year and so omits event dues lines, whose year is NULL |
| `.11.4`, `.11.4.20` | jobs and integrations |
| `.11.5.13` | the platform importer's event attribution of year-keyed rows (`migration-year-event.ts`, `migration-consumed-columns.ts`, the year-table runner tests); `camp-year-import-intent.ts`, which refuses finalizing or archiving an imported year; its applications-first gate and `camp-year-event.ts`, the year -> event resolver, are reviewed `camp-year-lifecycle` exceptions |
| `.11.99` | annual dues paid flags (`annualDuesLinesFor`) that count event-attributed dues lines |
| `.11.100` | tasks, budget, member dashboard route, application workflow options, and every annual arm that filters an `event_id` table by year alone (17 files found in the #2465 audit: dashboard, logistics, kitchen, onboarding, payments and shelters queries; bike interest, event phase, meeting invitations, member bikes, bootstrap, mobile dashboard, admin payment pages, the unified sheet export; the Ops Binder export scope, admin logistics data, the member shifts route; later, the annual export preview counts in `queries/camp-years.ts`; `shiftScopeCondition` and the v1 export route that calls it with neither `eventId` nor `annualOnly`; and, from the round-5 re-read of the reviewed exceptions: tickets and vehicle-pass queries whose year filter is optional, member payment history, member onboarding update, member self profile, the admin dashboard's `duesSummary` read, and legacy shelter social). Today a request reaches those arms only when its year has no event, so they are correct only by how rows are written |
| `.11.101` | nothing: the event views now read the year's event-less rows only for the year's sole camp-year mapping (`soleMappedEventSql` / `eventOrSoleMappedYearRows` in `packages/db`); reusable documents, the main-event carry, the vendors directory and year-wide broadcasts are reviewed exceptions |
| `.11.102` | summer camp RSVPs on the year-keyed `summer_camp_events` table |
| `.11.104` | the feature gates' owned-RV-shelter read, whose annual arm filters `shelters` by year alone with no `event_id IS NULL` |

### Known limits of the scanner

The blockers are line-level regexes, so the inventory cannot see an annual read that never names a year column at the comparison:

- a year passed into a helper that does the filtering (`getFoo(orgId, year)`): the caller is judged by its own text, the helper by its own;
- a year column under another name (`startYear`, `sourceYear`, `cycle_year`), or compared through an expression (`extract(year from …)`, `date_part`);
- a column chosen at runtime (`table[column]`, `sql.raw`, `sql.identifier`), or a predicate built in one file and applied in another;
- a relational-query object filter (`where: { year }`);
- a guard that is not on the same line as the predicate (`event_id IS NULL` one line up does not exempt it, and an `isNull(t.eventId)` beside it is not read as a guard).

A file that hides its annual read this way classifies as `not-annual` or `migrated`. Review is the only check for those.

### `apps/wafflecamp` (legacy backend)

Its rows stay `legacy-backend` (ADR-103). The code is frozen legacy code behind the waffles-admin backend guard, which fails any route, page or action that reaches Supabase without a backend check unless it is on the legacy-only allowlist. [ADR-120](../decisions/120-camp-sites-in-the-workspace.md) forbids reactivating legacy Supabase access or operational jobs. Live camp-site reads go through the `@playaos/*` public contracts, which are event-aware. These rows leave the inventory when that frozen code is deleted. They do not block closure, because none of them is an operational reader.

### Compatibility adapters still in place, and when each goes

| Adapter | What it does | Removal condition |
|---|---|---|
| `writeAnnualMirror` (`packages/portal-data/src/participation/write.ts`) | Copies a main-event participation write into `member_camp_years` for the annual-only readers | ADR-132's annual-fallback retirement criteria hold and the open owners above have closed; then it is deleted with the table |
| Guard triggers `zz_legacy_annual_write_audit` / `zz_legacy_annual_delete_audit` on `camp_years` and `member_camp_years` (`20261111100000`, REJECT mode `20261111200000`) | Reject any write not flagged `playaos.legacy_mirror`, except the profile-delete cascade. The flagged writers are the shared participation writer (`writeAnnualMirror`), the camp-year lifecycle (`camp-year-lifecycle.ts`), the platform migration importer, and account deletion and merge | Dropped with the two tables |
| `legacy_annual_write_audit` | Read-only history of the log-only period, and the target of the REJECT migration's rollback (a). A reject writes no row | Dropped with the triggers and tables |
| `REVIEWED_EXCEPTIONS` rule `annual-scope-branch` | Annual reads that run only when the scope has no event | Each entry is removed when its file stops reading the annual table; the mirror cannot be dropped while any remain |

## Related

- [Event operations intent](../../context/intent/feature-event-operations.md)
- [Decision index](../../context/decisions/065-canonical-event-operations.md)
- [Demo specification](canonical-event-demo-spec.md)
- [Migration preflight and recovery runbook](../runbooks/canonical-event-migration.md)
- [Legacy year/timezone decision](../decisions/050-camp-year-timezone-dashboard-aggregates.md)
- [Headcount function source](../../supabase/migrations/20260712000000_pla_942_headcount_views_event_dates.sql)
- [Rollover function source](../../supabase/migrations/20261002000000_pla1295_org_scope_rollover_year.sql)
- [Member layout](../../apps/portal/src/app/member/layout.tsx)
- [Reminder schema](../../packages/db/src/schema/reminders.ts)
- Beads `playa-0i3qp.1`; delivery remains tracked in Beads, not this document.
