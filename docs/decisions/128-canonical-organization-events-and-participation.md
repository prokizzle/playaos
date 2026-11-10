# ADR-128: Canonical organization events and participation

**Status**: Accepted direction; event operations schema is implemented in source in review, not deployed. The owner approved the schema-first plan and instructed work to begin. This record defines the target, not deployed behavior.
**Date**: 2026-10-28
**Context**: An enduring camp can operate at Burning Man, Love Burn and Burning Flipside in one calendar year. A nonprofit can operate several unrelated events. Organization/year cannot identify those operations.

## Decision

Use one canonical organization → event → participation model for camps and general nonprofit event operations. Evolve existing shared workflows and migrate their data and consumers. Do not create a demo-only scheduler, nonprofit backend, fabricated years or permanent dual-write model.

Organization remains the tenant and routing boundary (ADR-024). A private operational event belongs to exactly one organization. A public festival edition or Burning Man reference entry is optional context: two camps attending the same festival never share permissions or private records. Event creation does not require a festival registry, a project entity, or a formal nonprofit legal status.

The initial implementation is event operations with organization administrators and participant self-service. Existing authorization remains authoritative. A new event-lead delegation model, project hierarchy, accounting product and donor CRM are outside this decision.

## Evidence and applicability

The source inventory is pinned to `abf78383c` (`origin/main` when work began). Root's unrelated work is on another branch and is not part of this baseline. Existing SocratiCode search/graph results informed discovery but index the older root checkout; the tracked source scan in the inventory is the reproducible baseline, not the graph's limited caller count.

- `camp_years` has `(year, org_id)` identity and one active row per org; `member_camp_years` uses `(user_id, year, org_id)`.
- `summer_camp_events` has stable UUIDs but unique `(org_id, year)`; it represents a distinct activity from the main camp event.
- `getActiveCampYear()` and the member layout fall back to calendar year. `org_event_bounds()` can fall back to computed Burning Man dates.
- Shared operations, financial constraints, headcount views, onboarding and communication deduplication depend on annual identity, including consumers in imported camp websites and native code.
- Personal packing and public Burning Man datasets are not tenant operations. Provider `event_id` fields identify webhook deliveries, not this event entity.

See the [migration inventory](../plans/canonical-event-migration-inventory.md) and its source manifests for table-by-table classification, consumers, SQL dependencies and non-event exceptions. Accepted annual-date behavior in [ADR-050](050-camp-year-timezone-dashboard-aggregates.md) continues until each consumer cuts over; this decision supersedes it for migrated operational paths only.

## Canonical entities

### Organization and profile

Preserve `organizations.id`, host resolution, existing org-level roles/CASL grants and `profiles.id` / `supabase_user_id`. A profile is the tenant-local person/organization relationship, not an event registration. A profile may exist without an auth account. Email is not an identity or a cross-tenant merge key.

Names, contact preferences, emergency contact, photo, medical/dietary defaults, playa name, account setup, organization roles and organization-level membership remain on the existing person/org side. An event can collect a confirmed event-specific dietary or emergency-contact snapshot without modifying those defaults silently. Do not elevate an org role or cancel org membership on event signup/cancellation. A donor need not join an event; existing payment/profile/provider relationships can remain without attendance.

`profiles.status` remains organization relationship state during this migration. Existing annual approval/readiness logic must be moved to event/application context; a historical profile status is not proof of approval or attendance at every previous event.

### Events (`events`)

Canonical fields:

| Field | Contract |
|---|---|
| `id`, `org_id` | UUID identity and owner; unique `(org_id, id)` for composite tenant references |
| `slug`, `name`, `description`, `location` | Slug unique inside org, display information; event names need not be globally unique |
| `status` | `draft`, `published`, `archived`; multiple published events may coexist |
| `start_date`, `end_date`, `timezone` | Main event local dates, inclusive; IANA timezone; no server-year or automatic Burning Man date fallback |
| `registration_mode` | `open`, `approval`, `invite_only`; independent from publication and org role |
| `registration_opens_at`, `registration_closes_at`, `capacity` | Optional explicit window/positive capacity; timestamps are instants |
| `preset`, `feature_overrides` | Optional operating defaults and validated boolean module overrides; not authorization |
| `source_event_id` | Optional same-org predecessor for configuration-copy provenance; no inheritance of permissions or live data |
| `created_at`, `updated_at`, `published_at`, `archived_at` | Audit/lifecycle instants, no implied attendance |

Dates/timezone may be missing only for incomplete draft/imported archived records, with recorded provenance. Publishing requires valid dates and timezone; dates satisfy `start_date <= end_date`. Unknown active legacy metadata blocks that org's cutover until explicitly resolved, not filled with guessed Labor Day dates. No requirement or FK uses calendar year as event identity. A year can remain an explicit reporting label or derive from event dates for display.

`event_phases` optionally stores same-org event phase key, label and local date range (for example setup, main, teardown). Phases can extend outside the main dates; the operational envelope spans the main event and explicit phases. Shift/travel validation uses that envelope; no hardcoded build-week or strike dates. When no phases exist, shift scheduling uses the main dates. Planning, live operation, publication, archived history and financial corrections are distinct concerns; do not turn an archive flag into permission to erase financial history.

A selected event is a navigation preference, validated against current org/access on each request. It is never an implicit permission or a database-wide active singleton. Explicit event paths take precedence over stored preferences. Legacy active-year preference may seed an org default after mapping, but cannot select one of several same-year events for an API client.

### Participation (`event_participations`)

Preserve `member_camp_years.id` as participation ID where possible. Preserve work-weekend RSVP IDs when they do not collide; otherwise record an explicit old/new ID map. Unique `(org_id, event_id, profile_id)`; composite FKs require the event and profile to belong to the same org.

Participation has `status` (`pending`, `confirmed`, `waitlisted`, `declined`, `cancelled`, `legacy_unknown`), `attendance_response` (`attending`, `not_attending`, `undecided`, or unknown), arrival/departure details and audit timestamps. The first describes registration/approval, the second intent; neither proves actual check-in. Historical unknowns are preserved, not counted as confirmed or ready. New endpoints cannot create `legacy_unknown`; it is migration provenance for incomplete history. Open signup confirms directly; approval signup is pending until the linked event application succeeds; invite-only requires a validated invitation. Approval never mutates unrelated org privilege.

Roles such as volunteer/attendee/performer are multi-valued participation categories, not CASL roles. Existing shift signup roles remain scoped to that signup. Camp-specific participation detail (festival tickets, vehicle access, specialized transport, build/strike preferences and container services) is a typed one-to-one extension with an event/profile-safe participation reference. Put distinct operational domains such as shifts and dues in their shared tables, not inside JSON on participation.

Self registration/cancellation is idempotent. Reactivating a cancelled registration retains its identity/history but revalidates event window and capacity. Cancellation releases active shift seats in the same domain transaction; it does not refund money, revoke historical signatures, or clear other events. Retain signed/financial/audit records; archive/soft-cancel operational roots rather than cascade-delete them.

### Preparation and shared operations

- Reuse checklist category/item definitions as organization templates. `event_requirements` snapshots selected template text/version and completion mode for an event; `member_checklist_progress` and custom items gain canonical event/participation scope as needed. A changed template never silently rewrites acknowledged history. A self-confirmed orientation acknowledgment is not a legal signature.
- Existing applications, shifts/signups, dues collections, fees, pricing, scholarships, documents/signatures, shelters, tasks, meetings, meals, check-ins and access allocations evolve around canonical `event_id`. Do not introduce parallel `event_shifts`/`nonprofit_registrations` tables.
- Child records can inherit scope from a canonical parent. Where `event_id` is denormalized for queries/policy, enforce `(org_id, event_id, parent_id)` consistency, not independent FKs that permit cross-event joins.
- Reusable shift types, camp services, people/groups, templates, locations, owned bikes/equipment and provider credentials remain organization-level. Event assignments, reservations, requirements and snapshots reference those assets. Historically cloned inventory/vendor rows are not automatically deduplicated by name.
- Global personal packing status/placement is keyed to a personal seasonal context today; preserve its current non-tenant semantics. Event preparation and any camp-specific packing progress use event participation context explicitly. Do not re-key personal accounts or public packing templates to an arbitrary organization.
- Organization financial transactions can cover multiple event obligations or an unallocated donation. Keep provider transaction and refund identity org-wide; attribute line items/allocations to events and preserve totals. Never require a donor to register or infer an event from payment timestamp. Keep currencies/provider semantics unchanged in this migration.
- Org-wide membership/fiscal periods, historical `year_joined`, birth years and public reference years remain valid dates/periods, not event FKs.

## Configuration, visibility and authorization

Resolve capabilities as org preset/defaults → stored org overrides → event overrides. Reuse the feature registry; validate override keys/booleans. Preserve existing absent-flag behavior during migration; a nonprofit preset explicitly disables irrelevant modules. Org/security/plan policy is an upper bound: event overrides cannot bypass org policy, access permissions or provider availability. A module off for an event is blocked on direct route/server/domain access, not only hidden in navigation. Branding and terminology can be org defaults with event presentation overrides; do not introduce an exclusive `isBurningMan` org branch.

| Actor | Published event description | Draft/archived administration | Other people's private roster | Own participation/requirements/signup |
|---|---|---|---|---|
| Anonymous | Only public fields where event is intentionally exposed | No | No | No for this initial release |
| Org profile without event participation | Public published description, subject to org access | No | No | Register only under event mode/window/capacity |
| Confirmed participant | Published description | No | No by default; future directory is explicit opt-in | Self-only, within event lifecycle and capability rules |
| Pending/waitlisted/declined/cancelled participant | Public description and own status | No | No | Own allowed transitions; no shift signup until confirmed |
| Org admin/super admin | Within their org | Yes within existing role grants | Their org/event only | Authorized management with audit |
| System job | Explicit privileged operation | Only documented service path | Minimum necessary scope | Explicit org/event target, never public bypass |

Initial archived events are participant read-only. Admin financial reconciliation/corrections use their existing auditable workflows, preserving original documents and transactions. Drafts are admin-only. Org administrators are intentionally org-wide in this release; event-specific delegated leadership needs a separate access-grant design.

Use application guards, CASL and RLS together. Browser policies resolve membership/actor via actual Supabase `sub` (`current_supabase_user_id()`), not an assumed single-org JWT claim. Direct client DML to protected operational tables stays revoked where the existing server-action pattern requires it. Trusted domain writes use verified org/event/profile context; malicious event/profile IDs cannot change the host-derived org. Composite DB references protect privileged paths too. Public embed/application flows need separate validated adapters and must not modify an established profile by email alone.

## Contracts, views, caches and jobs

New operational contracts require event ID. Calendar-year filters remain reporting filters only. First-party adapters, public API, API client/React/embed SDKs, MCP and imported camp web/native consumers must pass event context through the same domain functions.

A legacy `(org_id, year)` mapping is recorded only for the canonical historical main camp event. If multiple operational events match a year, a year-only contract must return an explicit `event_required`/conflict response unless its contract names that legacy-main mapping. It must not choose based on latest date, status, org default, or server clock. Unknown legacy mapping fails before writing. Compatibility is a documented adapter into canonical storage, with a consumer/version removal condition, not a second source of truth. Old single-year resource response fields are retained only for identified compatible consumers until cutover; SDKs publish the event-aware contract before removing them.

Retain org-scoped API key boundaries and member-token validation. An API/MCP key scope alone does not authorize private event participation. Public Burning Man `bm_events` IDs and webhook `event_id` strings stay distinct from operational UUIDs in schemas/types/tool arguments. An SDK may use an `eventId` argument; a branded/reference-specific name is required wherever both meanings appear together.

Cache identifiers and invalidation include org/event where records are event-scoped. SQL reports group by both, and every JOIN scopes event as well as tenant. Cross-event organization summaries are explicit aggregations. Replace active-year parameterless singleton views with explicit event-aware queries or event-keyed rows, not a function that still chooses a default internally.

Queue/reminder payloads carry version, org, event and actor/resource IDs appropriate to the operation. Existing queued work is translated through explicit provenance or quarantined for resolution; do not guess after the write. Financial provider dedup keys remain untouched. Reminder delivery uniqueness gains event scope so two events in the same ISO week neither suppress each other nor send twice on retry. Global scheduled-job leases stay global when a worker fans out events deliberately; they are not automatically per-event tables. Device registration and org provider credentials stay organization/account scoped.

## Migration and source-of-truth sequence

1. **Inventory/preflight.** Verify source manifests against the execution revision; inspect real DB schema/policy drift on the intended environment before migration. Resolve missing org/year/event associations, capture counts/checksums/financial totals and backup/recovery point. Live data is not available in this design audit.
2. **Expand.** Add canonical event/participation entities and event links/constraints as an explicit migration stage. Legacy writers remain authoritative before cutover; new production/demo UI must not publish writes into canonical state while an unsynchronized legacy writer can still alter its source. Composite unique targets precede FK enforcement. New DDL is not a parallel product.
3. **Backfill.** Ledger deterministic source-to-target mappings; fill canonical events, participation, typed detail and operational associations. Preserve existing domain IDs where possible. Capture migration runs and unresolved source IDs. Never infer main event association solely from an unrelated work-weekend year or a payment date. Rehearse on populated synthetic legacy fixtures.
4. **Quiesce and reconcile.** For the affected tenant/operational domains, stop legacy mutations and dispatch, drain/version jobs, apply final delta and reconcile. Use an explicit schema-capability/cutover marker. Old deployments must fail writes after the marker changes. No indefinite dual writes. Stage the compatible application artifacts before switching the marker; scripts enforce expected writer/schema revision.
5. **Cut over.** Deploy event-aware DB views/functions, portal/API/client contracts and job adapters together with the selected tenant cutover. Canonical state becomes the only writer; compatibility delegates to it. Enable fictional sales tenants using this same model. Validate same-year separation, access, financial/signature identity and current camp UX.
6. **Contract.** Remove obsolete annual operational writers/constraints only after inventory closure and client/job evidence. Retain explicit historical mapping/audit and legitimate reporting periods. Obsolete tables have a defined export/retention and removal migration, not a permanent fallback used by new code.

Before canonical writes, rollback can restore the legacy application only after checking no new canonical writes exist. After canonical writes, an older annual-only binary cannot express multi-event state: use forward recovery or a tested reverse export under maintenance with reconciled data, not a destructive downgrade or silent return to a stale legacy snapshot. Taking a backup does not authorize dropping newer signatures or financial records.

### Backfill rules

- Each `(org_id, camp_years.year)` produces one mapped main operational event; provenance retains original year/status/lessons/rollover linkage. `planning → draft`, `active → published` only with complete valid metadata, `finalized → archived`; store original status separately for audit. Missing active metadata is a cutover blocker.
- Each summer-camp UUID produces its own event, retaining its dates, capacity, content and work-weekend details; `is_active` alone is not proof of publication/archive history. Map active published access only after its legacy registration window/date rules are inspected; preserve unknown lifecycle evidence. Legacy RSVPs remain distinct participation with nights/lodging/payment evidence in typed detail/financial links.
- Existing member-camp-year UUIDs become participation IDs, preserving attendance intent. Applications linked to that exact org/year event provide event decision evidence. Current profile state can inform current legacy event eligibility only with recorded source and existing gate semantics; do not stamp its status onto historical events. Preserve unknown historical eligibility explicitly.
- `payments`/`refund_events` stay provider identity roots; use existing dues collection/line-item/application associations for allocation. Payments lacking an event remain org-unallocated until resolved; never fabricate a registration. A single payment may cover several obligations.
- Signature IDs, original signed content, PDFs, IP/user-agent evidence and application/document links are retained. An org/year document maps through its document identity to an event. Do not generate replacement signatures or claim an old signature covered a new event/version.
- Preserve unknown or conflicting legacy records in the migration ledger with blocking reason. Counts must be reconciled by source domain, event and org, not just grand totals. Existing archived artifacts are never discarded to make a new constraint pass.
- Operational backfill runners stream source records in bounded batches and validate event, participation and legacy references in batches. They use relation locks compatible with ordinary row writes; the quiesce-and-reconcile stage above remains mandatory so a legacy writer cannot add or change source rows during the final pass.

## Demo contract

The [demo specification](../plans/canonical-event-demo-spec.md) defines deterministic counts, pages, roles and state transitions. It uses two synthetic nonprofit events and one synthetic camp at three festivals through the canonical domain. It requires no existing-customer pilot. Fixture reset has strict demo environment ownership, disables external delivery/live financial writes and touches no unrelated tenant or reviewer account.

## Alternatives rejected

- **Only rename camp/year labels:** leaves uniqueness, authorization, reports and jobs unable to distinguish same-year events.
- **Separate nonprofit/demo tables:** duplicates operational rules and creates the migration we already know we need later.
- **One org per festival attendance:** fragments an enduring camp's people/assets/history and misuses a tenant boundary as event selection.
- **A shared public festival as private operational parent:** confuses shared reference metadata with tenant ownership and access.
- **Universal project/series/workflow graph now:** adds hierarchy before it is needed for the agreed camp and nonprofit cases. Optional projects can be added to stable event identity later.
- **All custom JSON or all years replaced:** loses relational constraints or damages valid personal/public/fiscal periods.
- **Dual write indefinitely:** allows drift in paid status, capacity, signatures and ownership. Use a staged authoritative cutover.

## Consequences

Good: one camp supports multiple festivals, nonprofits reuse actual operational logic, personal identity/assets persist, and yearly reporting is no longer operational identity.

Cost: this is a coordinated database/consumer migration, not a small demo skin. API compatibility, imported apps, hardcoded event dates, reminders, provider association and data reconciliation are release work. Missing historical data requires explicit resolution rather than a convenient default. New event delegation and projects are intentionally deferred.

## Initial implementation outcome

The first schema expansion (`playa-0i3qp.2.1`) adds events/phases, validated dates/timezone/configuration and lifecycle contracts. The participation schema slice (`playa-0i3qp.2.2`) adds independent profile/event participation, optional typed camp logistics and event-scoped role labels without changing organization authority. PostgreSQL validates timezone identifiers against its catalog; input contracts normalize aliases/casing and reject fixed UTC offsets. Nullable event metadata is limited to draft/imported archived records. Registration actions/UI, historical backfill, consumer cutover and event capability resolution remain dependent work.

The finance backfill slice (`playa-0i3qp.10.2.2`) maps financial obligations from ledger-backed year provenance or explicit event links, and resolves child dues lines through their exact event-scoped fee tier when available. Same-year events are never disambiguated by year alone when a more specific parent exists. Org-wide payment/refund roots remain unchanged; event-attributable dues lines gain event links, while donations without explicit event allocation remain unallocated. Dry-run is the default, application requires explicit operator opt-in, and unresolved financial obligations block cutover. This is rehearsal tooling; no production data was changed and legacy consumers remain authoritative.

Event preparation requirements are event-owned snapshots of reusable organization checklist items. Each snapshot retains its title, description, required flag, completion mode, sort order and template version. A completion row binds the requirement and version to a same-event participant and records the completing profile and timestamp. Template edits do not silently rewrite the event snapshot or its prior completion evidence. Participants may read these snapshots only for published or archived events; draft snapshots remain admin-only. The lifecycle check uses a narrow RLS-safe boolean lookup because participant sessions cannot read the admin-only events table. Browser roles cannot write directly; writes belong to authorized server-domain operations. Deleting an acting profile clears only the nullable actor column through a column-scoped `ON DELETE SET NULL`, preserving organization scope and completion evidence across every profile-deletion path. Existing annual checklist progress remains unchanged until consumer cutover.

The applications/documents schema slice retains year provenance while adding nullable event references and org/event-safe composite keys. Document signatures inherit an event from their application or document when writers omit `event_id`, and reject mismatched canonical parent events. Signature writes lock their parent rows, while parent changes write a serialization version to linked signatures so competing updates also conflict under `REPEATABLE READ`. A definer-owned guard keeps that check effective when authenticated RLS hides signature rows. Existing null-event signatures remain legacy until explicit provenance backfill. The legacy annual application upsert targets only the null-event partial unique index.

The first operational slice (`playa-0i3qp.2.3.2.1`) adds nullable event identity to existing shifts and meetings, with same-tenant event constraints and child event identity inherited from the parent. Shift signups and meeting RSVPs are constrained to profiles participating in the same event; legacy rows remain null-scoped until backfill. Existing consumers are unchanged until their coordinated cutover.

The second operational slice (`playa-0i3qp.2.3.2.2`) adds nullable event identity to shelter placements and payer requests, SAP allocations/assignments/day allocations, bike rentals and shopping records. Reusable shelter, bike inventory and inventory catalog rows remain organization-scoped. Event-only rows may leave `year` null; year remains required on legacy rows until provenance is mapped. Composite constraints bind event children and participants to the same organization/event, and event-aware partial unique indexes allow multiple operations in one calendar year without weakening legacy uniqueness. Active bike rentals must fit a non-overlapping operational window spanning the main event and explicit phases; a write-based asset version serializes reservation checks under concurrent transactions, and date/phase edits revalidate existing assignments. Payment, waiver and check-in columns remain on their original rental rows. This remains a staged schema change; current consumers, backfill and cutover are separate work.

Review hardening adds organization-only composite references alongside nullable event references, so PostgreSQL still checks tenant ownership when `event_id` is NULL. Shelter assignment triggers derive scope from the shelter before participant constraints run. Reusable documents can be signed by the same profile for separate event applications, and legacy SAP uniqueness/lookups are organization-scoped. Event-phase writes lock the parent event before window revalidation, serializing edits with rental inserts even when that event has no existing rentals. These changes have regression coverage against isolated PostgreSQL, including concurrent bike transactions.

Early RLS exposes event metadata to existing org admins and participation to its participant or org admins. These browser policies resolve tenant-local profiles from session `sub` through `current_profile_ids_in_org`; they do not assume a single-org JWT claim. Browser writes stay revoked. The CASL registry has a client-safe `abilities` subpath so shared validation does not import the root barrel's database provisioning code. Drizzle representations remain in the domain module: introspection reversed a composite FK target order, so runtime catalog comparison verifies column pairings instead of trusting generated output. Legacy tables, data and consumers are untouched by these schema expansions.

## Backfill implementation outcome

The `playa-0i3qp.10.1` source slice adds a server-only mapping ledger with event and participation targets, source fingerprints, and blocking reasons. Annual camp events use deterministic tenant/year IDs; work-weekend events retain their source UUIDs and remain separate from same-year camp events. Participation IDs are retained where possible. Typed detail tables preserve annual camp history/logistics and work-weekend content, nights, dietary notes and payment evidence without creating payment transactions. The runner locks legacy source tables, runs atomically, supports rollback-only dry runs, rejects unexpected drift from mapped rows, re-evaluates corrected source rows while their mappings remain unresolved, allows a tombstone-driven exclusion after an intentional privacy scrub, links rollover events after all targets exist, and reports unresolved mappings as cutover blockers. Unresolved event mappings may retain a tenant-scoped candidate event reference for lifecycle reconciliation; excluded mappings retain no target references. Self-referencing rollovers are recorded as unresolved instead of aborting the batch. Deleted-account source rows receive an explicit excluded disposition that does not block cutover; account deletion scrubs legacy RSVP logistics while retaining RSVP payment evidence, and reruns do not restore excluded personal details. It applies annual application decisions only to annual or matching-event applications, preserves vehicle-pass evidence, and compares date-only values chronologically. Account deletion also scrubs canonical attendance logistics and personal camp/work-weekend detail while retaining participation history. Missing lifecycle evidence remains unresolved; it is not inferred from the legacy active flag. Populated synthetic and deletion-sequence fixtures verify distinct same-year events, rollover provenance, preserved IDs/details, dry-run rollback, retries, date bounds, source-drift protection, blocker correction, tombstone exclusions, and account deletion followed by rerun on isolated Supabase databases. Production preflight, data-specific blocker resolution, consumer cutover and legacy table retirement remain separate.

The `playa-0i3qp.10.2.1` follow-on maps annual applications, public submission receipts, required documents, signatures, admin teams and event-owned dates through exact camp-year provenance, while preserving explicit event links for regional applications. Applications and parent records retain identity; receipts keep replay keys and payload hashes; signatures retain signed content, PDF paths and provider IDs. Reusable/resource documents and dues dates stay organization-scoped. Ambiguous date categories and missing camp-year targets remain explicit unresolved mappings. A populated isolated Supabase integration fixture verifies same-year Burning Man/regional separation, receipt/signature parent identity, immutable signature evidence, global scope, dry-run rollback and idempotent retries. The financial and logistics backfills were subsequently merged through PRs #2207 and #2208; local preflight/recovery is described below. Production-data preflight, consumer cutover and demo remain open.

The logistics runner keyset-pages source rows and checklist completions to avoid holding a database cursor open across nested queries and to bound memory use. Completion timestamps are compared in PostgreSQL at full precision. Actor references on payer requests, shelter RV payers, shelter invitations, kitchen notes, add-on attestations and bike rentals must resolve to profiles in the source organization; bike waiver documents must also belong to that organization while remaining event-reusable. A root row only derives event identity from a mapped camp-year record, and incomplete source checklist rows remain unresolved while matching completion evidence exists. Invalid candidate event IDs are cleared before unresolved ledger records are written so a bad target cannot abort reconciliation.

## Preflight and recovery rehearsal outcome (2026-10-31)

The `.10.3` rollback-only local preflight runs the canonical-event, applications/documents, finance and logistics runners inside one outer transaction. It returns stage reports and up to 100 unresolved source mappings, then rolls the entire rehearsal back. Its CLI requires an explicit isolated-stack acknowledgement and rejects non-loopback database URLs and `--apply`. The isolated integration fixture confirms that missing camp-year provenance blocks readiness without persisting partial mappings, that adding explicit provenance allows a staged migration to recover forward, and that repeated preflight preserves the already-applied subset. The five backfill/rehearsal integration fixtures pass together (6 tests). This proves only synthetic local behavior; no production data, schema drift, counts or blockers were inspected. Production execution still requires a separately approved maintenance window, restored snapshot rehearsal, backup verification, writer/job quiescence and domain-by-domain reconciliation as described above.

## Query foundation outcome

Shared database queries now list events and event participation with organization and event identity in every predicate. The legacy camp-year bridge resolves only the exact `legacy_camp_year_details` main-event mapping and explicitly reports missing or ambiguous provenance. It does not infer from date, status or the server clock. Annual query/view/report consumers still require coordinated cutover; this foundation does not claim that legacy operational authority has been retired.

## Event participation report projection outcome (2026-10-31)

The first `.11.1` report projection is `event_participation_summary`, keyed by `(org_id, event_id)`. It returns zero-count events and separates confirmed, attending, awaiting attendance response, not attending, waitlisted, pending, legacy-unknown, build and strike counts. It uses PostgreSQL `security_invoker`; the underlying event RLS keeps the report admin-only, and the query helper filters both organization and event. Same-year camp/regional fixtures and member-versus-admin RLS checks pass on an isolated local database. Existing annual report and operational views are not retired by this slice.

The event daily attendance projection is keyed by `(org_id, event_id, date_value)`. Its window spans the event dates and any configured phases, without adding fixed camp-specific days to general events. Confirmed attendees with known arrival/departure dates drive presence and dietary counts; unknown-date attendees are exposed separately and distributed using the known attendance ratio for projected headcount. If no attendees have known dates, unknown attendees are distributed evenly across the event window, with any remainder assigned to the earliest dates. The view is security-invoker and includes empty event days. The annual `daily_headcount` remains until its consumers cut over.

The `playa-0i3qp.11.1.4` query exposes event dues payment lines with separate recipient and payor names plus payment status/date/method metadata, requiring both organization and canonical event IDs. Because one org-wide payment can contain line items for several events, it returns each line's amount and deliberately omits the payment root amount. The `dbAdmin` helper is privileged; its caller must authorize an organizer for the same event. Same-year, yearless-line, distinct-payer/recipient and cross-organization fixtures verify separation without changing payment/refund identity or the annual helper.

Event kitchen ingredient needs join the selected event's menu rows to event daily attendance by tenant, event and service date. Event shelter occupancy joins assignments by tenant, event and shelter and counts confirmed placements only. Both are security-invoker views restricted to `service_role`; typed query helpers require callers to authorize an organizer before using the privileged client. Annual kitchen and shelter projections remain unchanged until their consumers cut over. Same-year main/regional fixtures verify quantities, occupants, tenant isolation and denied browser-role grants on an isolated local Supabase project.

## Related

- [Composite FK pull ordering](../../context/knowledge/anti-patterns/trusting-pulled-composite-fk-order.md)

- [Event operations intent](../../context/intent/feature-event-operations.md)
- [Decision index](../../context/decisions/065-canonical-event-operations.md)
- [ADR-132: Event scope on published contracts](132-event-scope-on-published-contracts.md)
- [ADR-071: Packing list composition](071-packing-list-composition.md) — 2026-11-09 amendment keeps personal packing per year
- [Migration inventory](../plans/canonical-event-migration-inventory.md)
- [Migration preflight and recovery runbook](../runbooks/canonical-event-migration.md)
- [Demo specification](../plans/canonical-event-demo-spec.md)
- [Multi-tenancy](../../context/decisions/003-multi-tenancy-model.md)
- [Browser-session RLS](../../context/decisions/015-browser-session-rls.md)
- [Domain logic pattern](../../context/knowledge/patterns/domain-logic-in-portal-data.md)
- [Legacy camp-year derivation](../../context/knowledge/patterns/camp-year-derivation.md)
- [Transaction-aware migration rehearsal](../../context/knowledge/patterns/transaction-aware-migration-rehearsal.md)
- [Glossary](../glossary.md)
- Beads initiative: `playa-0i3qp`; design issue: `playa-0i3qp.1`.

## Navigation context implementation outcome

The `playa-0i3qp.11.2.1` portal slice accepts an explicit `eventId` URL parameter or a host-only HttpOnly navigation preference. Middleware strips inbound event-context headers and forwards the selected ID only as untrusted request context; layouts validate the initial request against organization ownership and lifecycle visibility. Event-aware pages and actions must revalidate the selection at their own entry points because shared layouts do not rerender for client-side query changes. Middleware forwards only UUID-shaped header values; malformed explicit IDs become a safe miss that resolves as not found, while malformed or inaccessible remembered preferences are ignored. The cookie records navigation preference only and grants no access. No schema table was added because this preference is navigation state rather than domain identity; event and operational records remain relational canonical data.

The `playa-0i3qp.11.2.2` admin workspace lists canonical events only for the authenticated organization and requires an explicit event selection when no accessible preference exists. Its selected-event page revalidates context on each page render and reads only the selected event's participation and finance rollups. Scoped finance administrators can view published events; full administrators can view events in any lifecycle state. Switching and clearing the preference are available only beside these event-specific reads; legacy annual pages remain unchanged.

## Amendment (2026-11-09): carry stamp for participation fields

**Context.** The single-main-event mirror carries an annual `member_camp_years` answer onto the event when the annual value is newer. For `attendance_response`, `arrival_date` and `departure_date`, "newer" compared `member_camp_years.updated_at` with `event_participations.updated_at`. The `handle_updated_at` moddatetime trigger moves `updated_at` on every UPDATE, including a status-only one: an organizer decision, a registration status change, an approval confirming a pending row. Each made the event's values look newer than an annual answer the mirror had not carried yet, so that answer was lost (playa-0i3qp.11.60).

**Decision.** `event_participations.fields_updated_at` records when one of those three fields last changed. A BEFORE UPDATE trigger (`event_participations_fields_updated_at`) moves it only when one of them is DISTINCT, and keeps the previous value on any other update, including an explicit write of the column. The carry rule compares `fields_updated_at`; `updated_at` keeps meaning "any change to the row". The camp-details fields already compare `camp_participation_details.updated_at`, which status changes never touch. The migration adds the column `NOT NULL DEFAULT now()` (a stored default on PostgreSQL 17, no table rewrite), then backfills it from `updated_at` with `handle_updated_at` disabled in the same transaction.

**Rejected.** Running the writer's reconcile before each status UPDATE, as approval does (`reconcile: true`, #2351). Decide and registration hold the participation FOR NO KEY UPDATE so a shift signup's FK KEY SHARE can proceed; the reconcile re-selects it FOR UPDATE. On a decline that upgrade waits on a signup holding a shift, while the seat release waits on that shift: a deadlock. The approval reconcile stays; it is now redundant for the stamp but harmless.

**Consequences.** Any status-only writer, current or future, leaves the carry rule's comparison unchanged with no lock changes. Drizzle reads `fieldsUpdatedAt` as the participation carry stamp (`participation/mirror.ts`, `participation/member-profile-read.ts`).

## Amendment (2026-11-09): profile lifecycle follows any paid active-year ledger

**Context.** `profiles.status` is the org relationship (see "Organization and profile"), but the dues writers promoted and demoted it from one ledger: the year's single "current" event (playa-0i3qp.11.3.16). A year with two events had no current event (`ambiguous_current_event`), so no payment promoted and no refund demoted. Refunding one of two paid events also read only that event and demoted a member still paid for the other.

**Decision.** Membership is driven by any paid ledger of the org's active camp year (playa-0i3qp.11.28). The active-year ledgers are every event the year-only resolver places in that year, plus the year's annual ledger (`activeYearLedgers`). One gate, `applyProfileLifecycle` in `packages/portal-data/src/payments/dues-scope.ts`, serves manual payment, refund and Givebutter ticket activation:

- A ledger outside that set (another year, or an event outside the active year) records the payment and changes no status (`not_current_ledger`). `ambiguous_current_event` is gone.
- Promotion (approved to active) needs a confirmed participation in the payment's event, and any paid active-year ledger.
- Demotion (active to approved, on refund) happens only when no active-year ledger is paid any more. Paid means `payment_status = 'paid'` (an event with a confirmed participation) or `get_payment_status(...) = 'paid'` (annual). Both net refunds; `has_paid_base_dues` does not, so it is not used.
- The gate takes the member's profile FOR NO KEY UPDATE before reading the ledgers. That lock serializes two gates. It does not conflict with the KEY SHARE that a ledger line insert takes on the profile, so writers that insert lines before reaching the gate (the Givebutter processors) cannot deadlock upgrading it. A refund writer (`lockMemberRefund`) locks the organization (KEY SHARE), then its ledger's payment and dues rows, then the profile. The org comes first, as in an admin member edit. The payment rows come before the profile, as in a Givebutter replay, which locks its payment row and then reaches the gate; a refund that held the profile while it waited for that payment row deadlocked with the replay. Two refunds for one member still serialize on the profile, the second reads the first's committed lines, and the member is demoted exactly once. Manual payment locks the organization, then the profiles, then inserts its lines; it locks no existing payment row. The rows for manual payment, refund and the gate are in `context/knowledge/patterns/event-row-lock-order.md`.

`promoteToActive` stays an ungated admin override, and bookkeeping writes stay out of scope.

**Consequences.** A Givebutter payment toward a year that is not active now promotes no one (`not_current_ledger`); before, an approved attendee paid for any year's event was activated. Archived events of the active year still count: archive is read-only, not out of the year (ADR-132).

