# ADR-129: Event-scoped dues selection and provider attribution

**Status**: Accepted
**Date**: 2026-11-02
**Context**: An organization may run multiple events in one year, and members may owe different dues for each. A provider transaction can contain purchases for more than one event, including a third party buying for a member.

## Decision

Persist each member's selected fee tier in a normalized `event_dues_preferences` row keyed by organization, event, and profile. Composite foreign keys must prove that the profile participates in that event and that the fee tier belongs to the same organization and event. A preference is not stored on the organization-wide profile.

Keep provider payments organization-wide because one provider transaction may span events. Persist its provider campaign identity and resolve each dues/ticket line through explicit organization-scoped mappings. Never infer event identity from transaction year, member profile, or a single presumed event. Ambiguous or unmapped provider activity remains unattributed for reconciliation. A `ticket.created` webhook carries no campaign id. When it arrives before `transaction.succeeded`, the payment is still pending with no campaign identity, so the ticket line stays unresolved: no tier, no year, no auto-activation. `transaction.succeeded` re-attributes it once settled, including a ticket line the settlement payload does not list, and then re-checks auto-activation for every ticket-linked attendee whose line is in the settled scope. A ticket purchase never creates an event participation; a paid event ticket whose attendee does not participate is not activated and is recorded in `transaction_reconciliation_skipped` (`event_ticket_no_participation`, key `ticket-activation:<paymentId>`) with a warning and Sentry event, for an admin to resolve through participation management (playa-0i3qp.17), including when the payer is not a member, so both delivery orders end in the same state. A settled payment without a campaign is a genuine no-campaign transaction and keeps the legacy annual path.

Member commitment and add-on selections for an event may reference the event's own definition or a reusable organization definition (`event_id IS NULL AND year IS NULL`), never another event's or another organization's. A composite foreign key cannot express that OR, so `BEFORE INSERT OR UPDATE` triggers (`enforce_member_commitment_definition_scope`, `enforce_member_add_on_definition_scope`) enforce the parent rule and raise SQLSTATE 23503. The existing `(definition_id, org_id)` foreign keys still prove the definition exists in the same organization. Annual selections (`event_id IS NULL`) keep the legacy contract. Application queries use the matching `definitionScope` predicate from `@playa-os/portal-data/dues/definition-scope`.

A definition's scope is immutable while selections reference it. `BEFORE UPDATE OF event_id, year` triggers on `commitments` and `add_ons` (`enforce_{commitment,add_on}_scope_while_referenced`) reject a scope change while any member row references the definition (SQLSTATE 23503). Otherwise re-scoping a reusable definition would strand existing event selections. The child-side checks lock the definition `FOR SHARE`, so a selection write and a concurrent re-scope serialize instead of both passing.

On the event path, an event-owned definition and a reusable one may share a `name`. Eligibility keys values by name, so the event-owned definition wins: `effectiveDefinitionsByName` collapses the rows once, and the pay-dues page, `saveDuesTier`, and `saveMemberCommitments` all use it. A shadowed reusable id is rejected on save.

Saves never read the event preference cookie at submit time. The page binds the scope it rendered (an event id or `"annual"`) into the Server Action. The action re-authorizes exactly that scope with `authorizeSubmittedDuesScope` (`@playa-os/portal-data/dues/submitted-scope`), which applies the same tenant, lifecycle and participation check as the event context. Otherwise switching events in another tab could redirect an open form's write.

> **Update (2026-11-09, playa-0i3qp.11.45 / .11.48):** the member pay-dues and commitments pages now bind `eventScopeToken(scope)` (an event id or `annual:<year>`), and both saves re-authorize it with `resolveRenderedEventScope` through `apps/portal/src/lib/submitted-dues-scope.ts`. The annual token carries the rendered year, so a camp-year change mid-form is refused as stale. `authorizeSubmittedDuesScope` and `@playa-os/portal-data/dues/submitted-scope` were removed. The decision is unchanged: saves never read the event preference at submit time.

Annual dues remain a distinct legacy contract. Event checkout reads and writes event-owned tiers, widgets, selections, payments, and status only for the authorized selected event. Refund status continues to follow Givebutter's ledger of record.

> **Update (2026-11-10, playa-0i3qp.11.11):** a discount code's event is the `discount_code_events` link, not a column on `discount_codes`. The link already backed `discounts_applied_event_eligibility_fkey` and `scholarships_event_discount_eligibility_fkey`, so a second source of truth was not added. Admin settings/discounts on an event lists, creates and toggles only the codes linked to that event; an event-created code carries `year` NULL plus its link row. The annual path keeps its year filter. Uniqueness moved from a global `discount_codes_code_key` on `code` to the unique index `discount_codes_org_id_code_key` on `(org_id, upper(code))`, so two camps can offer the same code. Dues are unchanged: `calculateMemberFees` still refuses a code on an event scope (`EVENT_DISCOUNT_REFUSED`), and event discounts are applied by the payments admin flow against the link.

## Rationale

A separate preference row avoids making event-specific state look like a global profile preference. Composite foreign keys prevent cross-event or cross-tenant tier selection even if application validation is missed. Keeping the root provider transaction organization-wide preserves Givebutter idempotency and supports mixed-event purchases, while event identity belongs on individual dues lines.

Campaign and item mappings are the provider attribution source because the campaign is supplied by the verified provider payload and administrators configure mappings. Transaction dates are reporting metadata and cannot distinguish two events in the same year.

## Consequences

### Good
- Members can choose different fee tiers for multiple events in one year.
- Database constraints enforce preference and fee-tier event identity.
- Reconciliation and third-party ticket purchases can resolve through the same trusted provider mapping.
- Legacy annual dues remain explicit and do not leak into event status.

### Bad
- Adds a table, migration, RLS policies, and consumer cutover work.
- Provider activity without a unique configured mapping needs operator reconciliation.

## What we considered and rejected

- **Keep `profiles.selected_dues_tier`** — it is organization-wide and cannot represent separate event choices.
- **Infer event from calendar year or member attendance** — both are ambiguous, especially when a camp attends regional events in the same year or a third party pays.
- **Make the root payment event-owned** — one provider transaction may contain lines for multiple events.
- **Same-event composite foreign keys from member selections to commitment/add-on definitions** — they reject reusable organization definitions, which events must be able to share (see `events.integration.test.ts`).

## Related

- [ADR-128: Canonical organization events and participation](128-canonical-organization-events-and-participation.md)
- [Event-scoped dues selection index](../../context/decisions/066-event-scoped-dues-selection.md)
- [Dues and payments intent](../../context/intent/feature-dues-and-payments.md)
