# Feature: Events across an enduring organization

## What

A camp remains one organization when it participates at Burning Man, Love Burn and Burning Flipside. A nonprofit remains one organization when it runs several community events. Each event has its own dates, people, preparation, dues, shifts and logistics; the organization's people and history persist across them.

Organizers select an event explicitly, see its preparation and coverage gaps, and configure the workflows it needs. Members and volunteers register, prepare and contribute to the chosen event without accidentally changing another event. Different events may overlap or span New Year.

## Why

A calendar year does not identify an activity. Making organizers create another organization or rebuild rosters for every activity fragments their team and makes event finances and readiness unreliable. Shared event operations support both camps and nonprofits while preserving festival-specific expertise.

## Acceptance criteria

- One camp can operate at three festivals in the same year with independent participation and operations.
- One nonprofit can run two overlapping events and create a third without database edits.
- A person can participate in multiple events with separate approval, preparation and attendance.
- Participants see event requirement snapshots only after an event is published; draft event details remain admin-only.
- Event registration never changes organization administrative permissions or another event's state.
- Event-scoped records and reports identify the correct event explicitly; a year-only ambiguous request fails clearly.
- Organization assets and people remain available across events without copying private records into another organization.
- Festival-specific capabilities are optional per event and do not impose playa questions on a general nonprofit.
- A new nonprofit can start from a nonprofit setup that turns on applications, shifts, dues, documents, content, budget, tasks, vendors and admin teams, and leaves the camp-only modules off: shelters, kitchen, summer camp, camp check-in, bike rentals, vehicle registration, crew and inventory.
- Historical financial, signed-document and event-preparation completion evidence survives profile deletion without fabricated records; deleted audit actors may be cleared while the completion remains.
- A fictional demonstration uses the same working event behavior as camps, with repeatable setup/reset and no external side effects.
- Organizers can explicitly choose an organization's event in an event workspace and see that event's participation and finance without mixing same-year festivals.
- Member photo exports are requested for one event and include only that event's attending participants; a client without an event selector uses the camp's single published event and otherwise asks for one.
- Organizers confirm, waitlist or decline undecided participants (pending, imported with unknown status, or waitlisted) from the selected event's roster. Each decision is audit-logged against the member, and a confirmed participant gains the confirmed-only writes (shelters, shift signup); an undecided one keeps exactly the rights it had.
- Members can choose only published events where their profile has a participation; a remembered choice is revalidated on every request and does not grant access by itself.
- Member onboarding reads and writes the selected event's participation, versioned requirement completions, camp details, event documents and event shelter assignments. It does not use year-derived identity or operational fallbacks.

## Implementation boundary

The source query layer now provides organization-scoped canonical event listing/lookup, event-specific participation reads, a participation-backed list of each member's published events, and a legacy camp-year adapter that resolves only explicit main-event provenance and surfaces missing or ambiguous mappings. Event reporting includes participation, daily attendance, shift capacity, menu quantity, shelter occupancy and task operations projections keyed by explicit event identity. Event task boards, overdue work, hierarchies and counters use canonical task event IDs; legacy task views exclude event-owned tasks even when an imported row retains a year. Existing annual reports and other operational query consumers are still being cut over.

The source now includes event/phase records, configuration validation, canonical event participation and optional typed camp logistics. Follow-on schema migrations add nullable canonical event identity and tenant/event-safe parent constraints to applications, documents and signatures, admin teams, important dates, event-specific broadcasts, shifts, meetings, shelter placements, SAP allocations, bike rentals, shopping, member checklist progress/custom items, commitment/add-on selections, tasks/comments, menu items and kitchen daily notes while retaining legacy year provenance. Signature writes inherit event identity from canonical parents and reject conflicting parent events; the legacy annual application upsert explicitly targets the null-event partial index. Shift signups and meeting RSVPs inherit scope through their parent and require participation in the same event. Member preparation records require matching participation, task/menu children retain their parent's event and meal notes are keyed to event/date. Nullable event child references also enforce organization ownership when event scope is absent. Shelter assignments inherit their event from the placement, reusable documents support signatures for separate event applications, and legacy SAP allocations are organization-scoped. Reusable checklist, commitment and add-on definitions remain organization-owned. Event-specific requirement snapshots and versioned participant completion evidence are represented in the canonical schema; registration and organizer editing consumers remain pending. Bike reservations respect overlapping event/phase operational windows, with phase edits serialized against rental writes. Financial/procurement rows now carry nullable event identity, with same-event uniqueness and foreign keys, event-aware budget/scholarship reads, reusable discount-code eligibility mappings and organization-wide provider payment identity preserved. Their runtime migration has passed the isolated database RLS suites. Runtime capability resolution now combines organization preset defaults, explicit organization feature limits and event preset/overrides; organization disables remain authoritative and organizations without preset data retain legacy allow defaults. Portal auth now exposes an event lifecycle/visibility guard for same-org actors, participant self access and org-admin access. Event scholarship creation checks same-organization event ownership, published lifecycle and the event's DuesPayments capability before writing. The source now also includes a deterministic legacy backfill runner, source-to-target mappings, typed camp and work-weekend history, and a synthetic isolated-database rehearsal. The hosted demo foundation adds a project-ref allowlist, exact fixture manifest, deterministic synthetic nonprofit and multi-festival camp seed/reset CLI, and demo-mode external-send suppression, which covers every queued external delivery (email, push, outbound webhooks, Givebutter API cleanup) and skips scheduled jobs not marked demo-safe; the dedicated hosted database and user-facing walkthrough remain pending. Its first operational slice preserves receipt replay and signed evidence; keeps shared/reusable documents unscoped; requires complete parent provenance before assigning a document event; and records duplicate applications, signature uniqueness conflicts, target drift and pending account deletions as unresolved mapping rows. Production data preflight and resolution, broader consumer cutover, event management/registration/scheduling UI and the repeatable hosted demo remain pending; current camp workflows retain their legacy annual path. This is not a deployed multi-event product yet.

The first event reports now expose per-event registration totals and daily attendance. Daily attendance uses each event's dates and configured phases, separates confirmed presence from unknown-date estimates, and retains separate totals when the same person attends two festivals in one year. Unknown-date attendees are estimated proportionally against known attendance; when no attendees have known dates, their estimate is distributed evenly over the event window, with any remainder assigned to the earliest dates. Existing annual headcount views remain until their portal consumers switch to explicit event selection.

Logistics reconciliation keyset-pages source rows and checklist completions in bounded batches, validates event, participation and same-organization profile/document references per batch, and compares completion timestamps in PostgreSQL at full timestamp precision. Unresolved camp-year candidates do not establish event identity, and unchecked source rows remain blocked while matching completion evidence exists. Invalid candidate event IDs are cleared before writing unresolved ledger rows. Final reconciliation still requires legacy writers to be quiesced. No production backfill has been run.

One shared participation writer now serves both scopes: an event-scoped write changes only that event's participation (and, when the event is the year's single main event, sets the annual record to the event's resulting values), and a year-scoped write updates the annual record and mirrors it onto the year's main event, mirroring nothing when the year has no main event or several. Callers still move to it in later slices.

The first event participation report presents each event's own registration, attendance, response and camp crew counts. Events in the same year remain separate; admins select a specific event to read its totals.

Event kitchen quantities use only the selected event's projected attendance for each menu date. Event shelter occupancy lists only confirmed placements for that event. Annual logistics views remain available for legacy consumers until their routes cut over.

Additional organizer reports keep RV power demand, shelter type and capacity, dietary and EpiPen alerts, shirt-size totals, and arrival liability alerts tied to an explicitly selected event. Health alerts are restricted to confirmed attendees with arrival dates and are server-only; liability alerts use the selected event's timezone and include confirmed attending participants arriving within two event-local days who lack a signature on an active, published required document or waiver assigned to that event. Signed-document evidence from another event does not satisfy the selected event's requirement; anonymous signatures linked to an application count only when that application belongs to the same organization, event and participant. Shirt sizes remain reusable profile attributes, while each count includes only confirmed attendees for the selected event. Existing annual projections remain available until their consumers cut over.

Organizer shift schedules also have an event-keyed read path. It keeps same-year festival shifts separate and leaves annual compatibility views scoped to shifts without an event. The portal still needs to select the event before using this report path.

For a selected event and shift, organizers can see which confirmed attendees are eligible; a per-user view shows that attendee's shifts and build-crew setup shifts. A separate gap report lists attendees without an active assignment. Eligibility follows each event participation's dates, so one person can have different dates and shift assignments at each festival. Confirmed attending participation remains the source even if the person's organization role or account status later changes; reported attendance duration includes both arrival and departure dates. Gap matching uses the event-scoped parent shift to include older signups whose event ID is still null.

Organizers can also see, for one selected event, who still needs a ticket, each participant's dues owed, paid and outstanding, vehicle-pass capacity and assignees, and how many confirmed attendees are in the build and strike windows. The build and strike windows follow that event's own dates, so a regional festival earlier in the year never inflates the main festival's crew counts. Organization-owned inventory stays shared across events until event packing needs are modeled.

Event organizers can read a single finance rollup for one selected event, combining its dues, budget, vendor liabilities and confirmed participation. Same-year events remain financially separate, and the annual finance summary remains available for legacy year-based callers during cutover.

Camp documents, meetings, important dates, vendors, email audiences, broadcast history and the interview calendar feed can each be read for one selected event through the public API. An event's view also includes its year's shared records that belong to no event, such as legacy documents, system dates and camp-wide broadcasts, so a year with one event, or none, keeps its annual behaviour; a year shared by several events asks for the event, and one event's own records never appear under another. Vendors stay camp-owned and appear for an event when they have a quote or payment for it, or when the year's vendor has no event-specific work yet. Provider email segments stay camp-wide. A member reads an event's document page only when taking part in it; a default request from a member not yet taking part keeps the year's documents. Only an event's participants can respond to its meetings.

Organization creation offers a Nonprofit preset alongside the camp presets. It decides every module explicitly, so a nonprofit never inherits a camp-only module by omission, and it leaves the existing camp presets unchanged. The fictional demonstration's nonprofit organization and its events use it.

## Related

- [Project intent](project-intent.md)
- [Multi-tenancy](feature-multi-tenancy.md)
- [Membership lifecycle](feature-membership-lifecycle.md)
- [Shifts and labor](feature-shifts-and-labor.md)
- [Dues and payments](feature-dues-and-payments.md)
- [Camp logistics](feature-camp-logistics.md)
- [Decision: canonical event operations](../decisions/065-canonical-event-operations.md)
- [Anti-pattern: participant RLS skips parent lifecycle](../knowledge/anti-patterns/participant-rls-skips-parent-lifecycle.md)
- [ADR-128: canonical organization events](../../docs/decisions/128-canonical-organization-events-and-participation.md)
- [Pattern: transaction-aware migration rehearsal](../knowledge/patterns/transaction-aware-migration-rehearsal.md)

Scheduled member reminders and the kitchen prep briefing run per published event rather than per camp year. Reminders go to events whose dates and phases have not ended in the event's timezone. Briefings go to events whose dates include that event's local day. Their delivery ledgers are keyed by event, so two festivals in the same week or on the same date never suppress each other or send twice on retry.

## Status

- **Created**: 2026-10-28 (Phase: Intent)
- **Status**: Active intent; schema expansion, deterministic backfill runners, event requirement snapshots and a rollback-only local preflight/recovery rehearsal are implemented in source. Finance and logistics reconciliations keep collisions unresolved until corrected, preserve deterministic source provenance, and process logistics rows in bounded keyset pages with organization-validated actors. Production-data preflight, consumer cutover, event UI and repeatable hosted demo remain pending.
- **Note**: This describes the approved target and staged delivery. Initial admin event context and an event-specific participation/finance workspace are implemented in current event slices; legacy annual workflows, broad consumer cutover and the repeatable hosted demo remain pending. Beads `playa-0i3qp` tracks delivery.

Event budget reports keep estimates, actuals and remaining balances separate for each selected event, including two festivals in the same year. Existing annual budgets without an event remain available through annual reports, and an event with no budget entries reports zero totals. Vendor liabilities are also summarized per event, so payments to the same shared vendor do not combine across regional and annual festivals.
