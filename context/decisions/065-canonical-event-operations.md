# Decision: Canonical organization events and participation

## Decision

[ADR-128](../../docs/decisions/128-canonical-organization-events-and-participation.md) defines the approved target: an enduring tenant owns multiple events and tenant-local people; participation connects a person to an event. Existing shared workflows migrate to canonical event identity. A public festival edition is optional reference context and never an authorization parent. Camps at regionals and nonprofit events use the same model.

The source expansion adds org-owned event/phase tables and per-event participation, validated lifecycle/configuration contracts, optional typed camp logistics, participant/admin SELECT policies keyed to the session `sub`, and revoked browser writes. Operational slices add event identity to shifts, meetings, shelter placements and payer requests, SAP allocations, bike rentals, shopping, member checklist progress/custom items, commitment/add-on selections, tasks/comments, menu items and kitchen daily notes. Event-specific requirement snapshots and completion evidence now bind to event identity, requirement version, same-event participation, actor and completion time; organization checklist items remain reusable templates. Participants can read requirement snapshots only for published or archived events; a narrow security-definer boolean lookup enforces lifecycle visibility without granting access to the admin-only event table. Deleting a completion actor nulls only the actor column and retains the completion. The finance/procurement slice adds event identity to fees, dues, discounts, scholarships, budgets, quotes, payables and widgets, plus explicit discount-code eligibility; provider transaction/refund identities remain organization-wide and payment lines can span events. Event-native payment lines, budget items and Givebutter widgets omit legacy year; annual writers supply year explicitly, and annual widget readers exclude event-owned widgets. Event scholarship codes remain locally eligible only until provider campaign resolution is event-aware. Composite UNIQUE targets for tenant/event foreign keys use the repository's documented ADR-128 transactional migration exception: Supabase wraps migration files in transactions, so concurrent index builds are unavailable. Nullable event children also have organization-only composite references; shelter assignment scope is derived in the database; reusable document signatures and legacy SAP allocation uniqueness are event/org-aware; and phase edits serialize with bike rental writes. Reusable shelter, bike, inventory, checklist, commitment and add-on definitions remain organization-scoped; active bike assignments are checked against event/phase windows. Task and meal children stay attached to their exact parent event. Registration and scheduling UI/writes, historical backfill, explicit ambiguous-contract handling and coordinated consumer cutover remain. These schema changes do not claim deployed user-facing behavior.

The `playa-0i3qp.10.1` source slice adds deterministic legacy event/participation mapping, typed source provenance, rollover linking, unresolved blockers and an isolated synthetic rehearsal. The hosted demo foundation adds a project allowlist and exact fixture manifest, deterministic synthetic seed/reset CLI, and demo-mode external-send suppression. The logistics runner maps event-owned shifts, requirements and completion evidence, shelters and payer requests, SAP, bikes, shopping, commitments/add-ons, tasks, meals and kitchen notes. It requires explicit event/participation integrity, preserves only the checklist completion timestamps needed for source evidence, and checks legacy same-organization references before mapping. Year-only meetings and child tasks without mapped year provenance remain unresolved until corrected or explicitly excluded where applicable. The synthetic rehearsal and isolated runtime RLS suites pass. No backfills have been applied to production data. Production data preflight and blocker resolution, broad consumer cutover, event UI and hosted demo deployment remain outstanding.
The backfill preserves completion source IDs, original timestamps and first-timer applicability in versioned requirement snapshots. Invalid legacy values and cross-year conflicts remain explicit blockers that operators can correct before rerunning.

The shared query layer now has org-scoped canonical event and participation reads. A temporary year adapter uses only `legacy_camp_year_details`; it never selects by event dates, status or the server clock and returns an explicit missing/ambiguous result. Existing annual reports and operational consumers remain on the legacy path until their staged cutover.

The `playa-0i3qp.10.2.2` finance backfill slice adds deterministic event attribution for annual financial obligations, including same-year event resolution through exact fee-tier provenance. Payment and refund roots stay org-wide; unallocated donations remain unallocated, and unresolved obligations block cutover. The runner is dry-run by default and is rehearsal tooling only; production preflight, consumer cutover and demo remain outstanding.

The first `.11.1` event-keyed report, `event_participation_summary`, includes zero-count events and separates confirmed, attending, response, waitlist, pending, unknown, build and strike counts. It runs as the invoker so event RLS limits it to administrators. Existing active-year headcount and operational views remain pending consumer cutover.

The next `.11.1` report, `event_daily_headcount`, separates counts by `(org_id, event_id, date_value)`, spans event and configured phase bounds without adding fixed camp-specific days, projects unknown dates from known attendance, and preserves zero-attendance days. It is security-invoker and retains the legacy annual view until portal consumers select an event.

Event budget reports now group estimates, actuals and variance by `(org_id, event_id, category)` and provide event totals including events without budget items. Annual budget rows without event attribution remain in the legacy annual views; event-native rows are omitted from annual views and remain separate across same-year festivals. Event vendor-payment summaries also group liabilities by `(org_id, event_id, vendor_id)`, so a shared vendor is reported separately for each festival. Both reports are server-only and their `dbAdmin` helpers require the caller to authorize an org admin and supply explicit organization/event context.

Event kitchen ingredient needs join menu rows to `event_daily_headcount` by organization, event and service date. Event shelter occupancy joins shelter assignments by organization, event and shelter, counting only confirmed placements. Both projections are security-invoker and service-role-only because their query helpers bypass RLS; callers must authorize the selected event's organizer. Annual kitchen and shelter views remain unchanged during consumer cutover.

Event shift coverage is summarized by `(org_id, event_id)` and includes events with no shifts. Only non-canceled, non-waitlisted signups fill capacity; unlimited shifts remain identifiable. Direct authenticated view reads rely on same-org admin policies on events and shifts, so member sessions cannot read organizer coverage totals. The typed `dbAdmin` query helper bypasses RLS; its server-side caller must authorize an org admin and pass the selected org/event context.

Member-level event finance reads use a separate `event_member_dues_status` projection and require both `org_id` and the selected `event_id`. Payment `year` remains reporting metadata and does not select event receipts. The legacy `member_dues_status` remains an annual compatibility view until its portal consumers cut over. The event finance projection is server-only; browser roles receive no SELECT grant.

## Related

- [Composite FK pull ordering](../knowledge/anti-patterns/trusting-pulled-composite-fk-order.md)

- [Event operations intent](../intent/feature-event-operations.md)
- [Dues and payments intent](../intent/feature-dues-and-payments.md)
- [Participant lifecycle RLS anti-pattern](../knowledge/anti-patterns/participant-rls-skips-parent-lifecycle.md)
- [Membership lifecycle](../intent/feature-membership-lifecycle.md)
- [Multi-tenancy model](003-multi-tenancy-model.md)
- [Browser-session RLS](015-browser-session-rls.md)
- [Legacy camp-year pattern](../knowledge/patterns/camp-year-derivation.md)
- [Domain logic pattern](../knowledge/patterns/domain-logic-in-portal-data.md)
- [Transaction-aware migration rehearsal](../knowledge/patterns/transaction-aware-migration-rehearsal.md)
- [Migration inventory](../../docs/plans/canonical-event-migration-inventory.md)
- [Demo specification](../../docs/plans/canonical-event-demo-spec.md)

## Status

- **Created**: 2026-10-28 (Phase: Intent)
- **Status**: Accepted direction; event requirement snapshots and completion evidence are implemented in source alongside the merged schema. Runtime preset/override resolution, a reusable portal-auth lifecycle/visibility guard and event scholarship capability/lifecycle enforcement are implemented. Backfill runners and the rollback-only local preflight/recovery rehearsal are implemented; unresolved mappings remain explicit blockers. Production-data preflight, coordinated consumer cutover, event UI and demo remain.
- **Note**: Owner approved schema-first delivery in Beads `playa-0i3qp`. Existing runtime behavior remains until migration/cutover.
