# Feature: Dues and Payments

## What

Members see what they owe the camp and pay it through the camp's configured payment provider.
Camps configure dues amounts, tiers, discounts, and additional fees, and can grant scholarships
or reduced rates.

Administrators track who has paid, who has not, and what the camp has collected, alongside budget
and bookkeeping records. Vendor payments and outstanding balances are tracked separately for each selected event.

## Why

Dues fund the camp — infrastructure, food, fuel, art. Collecting them is the least popular job in
any camp and is traditionally done by one person chasing individuals for months.

Camps also need to avoid excluding people who cannot pay full price, which means the system has to
support quiet, dignified variation in what different members owe.

## Acceptance Criteria

- [x] Members can see what they owe and what they have paid
- [x] Members can pay through the portal using the camp's configured provider
- [x] Camps can configure dues amounts, tiers, discounts, and fees
- [x] Camps can grant scholarships or reduced rates to individuals
- [x] An administrator can reactivate an expired scholarship, and its discount code applies again only once the scholarship reads as assigned
- [x] Administrators can see collection status across the roster (tabbed dues page, attendance segments, type detail modal)
- [x] Closing a camp year and starting the next one makes the next year active at once, so the finance pages always have a year to work on
- [x] A camp year still in planning can be made active from Bookkeeping or Camp Years; missing fee tiers are a reminder on Bookkeeping and never a block
- [x] Payment records are retained for reconciliation
- [x] A Givebutter-originated payment cannot be recorded as refunded locally unless Givebutter shows that refund
- [x] A Givebutter webhook delivered twice — concurrently or as a replay — records one payment and one set of dues lines (PLA-1186)
- [x] A Gmail payer matches their member whatever dots the address carries, while `+tag` addresses stay distinct; an address matching several people is recorded unattributed and never used to create a member (PLA-1186, WAFW-462)
- [x] A refund that arrives before its payment waits for the payment instead of dead-lettering (PLA-1186)
- [x] Delayed (ACH) Givebutter settlements that never get a webhook are promoted by the hourly reconciliation job; unmatched transactions and false refunds alert once and never invent payment rows (PLA-1212)
- [x] Failed Givebutter webhook deliveries are imported from a stored cursor into `webhook_logs` for replay, and the live receiver writes those logs on every verified delivery (PLA-1213)
- [x] A Givebutter webhook-activity import that hits a temporary database outage aborts the run with one error instead of one Sentry event per activity (PLA-1234)
- [x] A scholarship imported from Waffles keeps its Givebutter promo code. The import synthesizes the linked `discount_codes` row, so used, expire, refresh and delete still reach the provider code.
- [x] A scholarship status change or delete calls Givebutter before taking the row lock, and returns a conflict if the row changed in between. A delete removes the provider code only after the local delete commits; if that removal fails, it is queued for cleanup.
- [x] Imported Waffles refunds arrive once. They are deduplicated by Givebutter refund id and skipped when the webhook has already recorded them. A refund whose payment cannot be resolved stays unlinked in the admin inbox.
- [x] A deleted payment returns its refund to the unmatched inbox (`refund_events.payment_id` is ON DELETE SET NULL).
- [x] A refund resets only the scholarship of the ledger it paid: each dues line's event scholarship, or the annual scholarship of its year. A same-year sibling event's scholarship and the payer's own stay used (playa-0i3qp.11.4.6).
- [x] A Crowded payment whose collection maps to no add-on, to several, to a reusable add-on with no event and no year, or to an event the payer is not in is recorded with no add-on, returns 200 listing it under `unattributed` in the batch body and leaves a `crowded_unattributed` log line and a reconciliation marker; it is never retried or credited to a guessed year (playa-0i3qp.11.4.6).
- [x] A payment attribution marker (`event-attribution:`, `ticket-activation:` or `crowded-attribution:` plus the payment id) closes itself as `auto_resolved` when a later delivery attributes the payment: the Givebutter campaign is mapped, every ticket attendee participates, or the Crowded collection is claimed. A later unattributed delivery reopens it. A marker an admin dismissed stays closed while the reason matches the dismissed one; a new reason reopens it (playa-0i3qp.11.69).
- [x] A finance admin works open payment attribution markers at `/admin/payments/unattributed`, org-wide and not tied to an event scope. Each row shows the payment, payer, source and reason. Re-run calls the processor again on the payment's stored webhook data after the mapping is fixed; it refuses a closed marker, a refunded payment, or missing or incomplete stored data. Dismiss closes the marker with the admin and an optional note. A per-payment manual override is tracked in playa-0i3qp.11.85 (playa-0i3qp.11.69).
- [x] A Crowded success completes the checkout's pending intent payment in place, so it stays on its dues collection and its member: one payment per intent (`payments_crowded_intent_id_key`), even under concurrent replays. A second payment on a completed intent is acked, credits nothing and logs `crowded_intent_already_paid` (playa-0i3qp.11.68).
- [x] The canonical base-dues tier name is `base_dues`, and the Waffles import renames `base` to it. The base-dues Givebutter selection resolves to the imported tier for an operator-entered camp year, and the import refuses to overwrite an existing mapping.
- [x] Every PlayaOS dues reader uses `base_dues`. Existing `base` tiers are renamed and `dues_summary` reads `base_dues` (migration `20261007130009`); `resolveTierDues` and `selectFeeTierName` look it up. The member-facing tier key stays `base` (`profiles.selected_dues_tier`, `DUES_TIER_KEYS`) and maps to the `base_dues` tier.
- [ ] Before the Waffles flip: the target Givebutter integration is connected, any existing base_dues tier mapping is reconciled, the catalog jobs are armed (or the catalog synced by hand), and colliding promo codes are resolved ([runbook](../../docs/plans/waffles-phase-3-migration-plan.md#cutover-operator-steps-api-pr)).
- [x] Jobs exist to refresh each camp's Givebutter catalog and to alert on base-dues tier drift (no tier, inactive campaign or item, catalog older than 48h).
- [ ] Those Givebutter jobs run on a schedule. The registry entries exist, but no pg_cron migration schedules them yet.
- [x] A dues line keeps its member attribution: `dues_payments.user_id` is ON DELETE RESTRICT, so removing a profile cannot silently null who the row belongs to; the duplicate-profile merge moves the attribution to the surviving profile first (PLA-1153)
- [x] An admin dues edit can only move a payment status along the ledger: pending to succeeded or failed, failed back to pending. Refunded is final. The check runs under the payment row lock, and any other move is refused (400 on the REST API and embed). Correcting a bounced check or a mistaken entry needs an audited void or reversal, not a status rewrite (playa-0i3qp.11.78) (playa-0i3qp.11.2.52)
- [x] A dues edit never marks a payment refunded. `paymentStatus: refunded` on `PATCH /api/v1/dues/{id}` or the embed dues PATCH is 400 validation, and the message names the refund / link_refund action, because only that path records `refunded_at`, marks the `dues_payments` lines refunded and takes the refund's locks. Resending `refunded` for a record already refunded is no edit (playa-0i3qp.11.2.53)
- [x] An admin can void a manual payment recorded by mistake. The void appends a negative payment and dues line for the remaining balance, keeps the original `succeeded`, and is capped by the same ledger as a refund, so a voided payment cannot be refunded or voided again. It demotes an active member by the refund's rule: only when the admin confirms it and no paid active-year ledger remains. Provider payments are refused. Like recording or refunding a payment, it is allowed on an archived event (ADR-132 reconciliation carve-out). Portal only; a REST `/api/v1` void is a follow-up (playa-0i3qp.11.78)
- [x] A manual refund or void mirrors the payment it reverses. Its payment row is the original payer's, and its dues lines are the member's, with `paid_by_user_id` set when someone else paid. It writes one line per dues type of the original, net of earlier reversals: a full reversal gives back each type's remaining, a partial one splits pro-rata in cents with the rounding cents on the largest line, and no type goes past what is left of it. A base+RV payment voided or fully refunded nets both types to zero (playa-0i3qp.11.87)
- [ ] A member can choose dues independently for each event, and event checkout, widgets, and payment reconciliation all retain the authorized event identity (playa-0i3qp.11.6)
- [ ] Dues summaries and member obligations are scoped to the selected canonical event; same-year event fees and donations remain separate, while existing annual summaries retain their current projection during the cutover.

Members can review their own dues and payment history from a connected camp website without leaving its member portal. Unavailable balances, missing camp-year configuration and unknown payment statuses remain distinct from zero owed or paid. Opening or closing checkout does not confirm payment. Tier availability and assistance remain camp-controlled; shared presentation does not activate payment collection.

## Related

- [Planned event operations](feature-event-operations.md) — approved target; existing annual behavior remains until migration and cutover

- [Anti-pattern: Filtering mapped browser stacks](../knowledge/anti-patterns/filtering-source-mapped-browser-stacks.md)
- [BRC administration](../../apps/brc-pickleball-club/context/intent/feature-admin-portal.md)
- [Canonical manual payment](../knowledge/anti-patterns/manual-payment-via-pending-record.md)
- [BRC member dues](../../apps/brc-pickleball-club/context/intent/feature-member-dues.md)
- [Unavailable payments are not zero](../knowledge/anti-patterns/payment-unavailability-as-zero.md)
- [Shared camp portal workflows](../decisions/058-shared-camp-portal-components.md)
- [Decision: Self-only mobile member dashboard](../decisions/049-mobile-member-dashboard.md)

- [Project Intent](project-intent.md)
- [Events across an enduring organization](feature-event-operations.md)
- [Decision: Payments and Dues Approach](../decisions/006-payments-and-dues.md)
- [Decision: Givebutter is the ledger of record for refunds](../decisions/023-givebutter-refund-ledger.md)
- [Decision: Protect dues attribution with a RESTRICT foreign key](../decisions/038-dues-attribution-restrict-fk.md)
- [Crowded integration developer guide](../../docs/guides/crowded-integration.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Decision: Scheduled Jobs That Need Node Run on services/api](../decisions/031-node-scheduled-jobs-via-api.md) — Givebutter reconciliation and webhook-activity import run on this path (PLA-1212, PLA-1213)
- [Anti-Pattern: Per-row Sentry on a database outage](../knowledge/anti-patterns/per-row-sentry-on-db-outage.md)
- [Decision: Waffles cutover compatibility](../decisions/042-waffles-cutover-compatibility.md) — base_dues naming, scholarship code links, refund import (2026-10-07)

## Club member obligations

BRC members can review their configured-year obligations together with actual
payment history. Failed balance or history reads remain unavailable, and payment
launch uses the acting member's configured destination without activation. See
[BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md).

## Canonical event finance reads

`event_member_dues_status` and `listEventMemberDuesStatus(orgId, eventId)` provide
member-level paid status, event participation, attendance intent, RV shelter
details, and donation totals for one explicitly selected event. Payment `year`
is reporting metadata only; receipts belong to the event on the payment line.
`listEventDuesPayments(orgId, eventId)` provides event-specific dues-line and
payor detail; a shared org-wide payment transaction is never counted as an
event-owned amount.
This follows the [canonical event operations decision](../decisions/065-canonical-event-operations.md).
The legacy `member_dues_status` projection and `listMemberDuesStatus` remain
annual compatibility surfaces until their consumers are cut over. The event
view is a server-side finance read and grants no `anon` or `authenticated`
SELECT access.

Both views net reversal lines (playa-0i3qp.11.86). A void or manual refund
writes a negative dues line with the original `dues_type`, so
`has_paid_base_dues` is true only when the base lines sum above zero, or when a
$0 line (a comp) exists and no reversal does. `rv_type` is the RV type the
member still holds by that rule, per type, `rv_50amp` before `rv_30amp`, and
NULL after a full void or refund; `has_paid_rv_dues` is `rv_type IS NOT NULL`,
so the paid flag and the amp badge cannot disagree. 50amp wins whenever it
qualifies, paid or an unreversed comp, over any 30amp line.
`getAnnualMemberDuesStatus` applies the same rules for any year through the
shared `duesPaidFlagColumns` fragment (`packages/db/src/queries/dues-paid-flags.ts`).

The admin dues, payments and scholarships pages read the request's event scope
(ADR-132, playa-0i3qp.11.2.19): the selected event, the year's single event, or the
annual path, never the active year directly. A selected event shows only its own
members, totals, dues lines and scholarship awards, so two same-year events never
mix. A year with several events and no selection asks for an event. DuesPayments is
checked against the scope's event (or the org on the annual path), so an implicitly
resolved event with dues off returns 404. Creating a scholarship re-authorizes the
scope token the page rendered and offers only the event's active participants.

The admin dues API reads accept `eventId` or `year` (ADR-132):
`GET /admin/dues/status`, `/admin/dues/summary` and `/admin/dues/payors`. With
neither, they use the configured active camp year and fail with 400 when none is
configured, never the server clock. On the event path:

- Status rows keep the annual `MemberDuesStatus` contract. `year` is the event's
  start year (or the requested year), and `hasLoggedIn` uses the same
  `has_user_logged_in` helper as the annual view. Rows add `eventId` and
  `participationStatus`.
- Payors come from `listEventDuesPayments`, filtered with the annual rule: only
  non-refunded lines on succeeded, non-refunded payments, sorted by name.
- An undated event (no start date) needs an explicit `year`: `eventId` alone
  returns 400 asking for `year`. An unmapped undated event accepts any year; a
  mapped one only its mapped year (playa-0i3qp.22). `hasLoggedIn` passes the profile id, as the
  annual view does; the fix for both paths is tracked in bead playa-0i3qp.23.

`GET /dues`, the admin payments summary, Monarch export and page, and the member
payment overview also accept `eventId` or `year` (playa-0i3qp.11.3.15). An
unknown event is 404 and an ambiguous year is 409 `EVENT_REQUIRED`. On the event
path:

- `GET /dues` reads the event's participants from `event_user_payment_status`;
  rows add `eventId`. With neither param it resolves the configured active camp
  year (400 when none is configured, 409 when the year has several events); a
  year with no event reads `user_payment_status` for that year.
- The payments summary totals `event_user_payment_status` for the event.
- The Monarch export lists the event's dues lines on succeeded payments at the
  line total, since a payment can pay for several events. The merchant is the
  payer, and the category comes from fee assignments for the event. `from`/`to`
  bound it only when sent.
- The payments page lists the event's dues lines and `event_dues_summary` totals,
  and offers only the event's participants for a manual payment. Unmatched
  refunds stay organization-wide.
- The member overview reads the member's `event_member_dues_status` row, the
  payments with a dues line for the event, and the event's donation widget. A
  member who does not participate gets 503 `PAYMENT_UNAVAILABLE`.

With neither param, the admin payment reads use the configured active camp year
and fail with 400 when none is configured. The member overview fails with 503
instead. Neither ever falls back to the server clock. The annual paths read the
same views as before.

Scholarship stats, the scholarship admin page, the scholarship list and
scholarship creation also accept `eventId` or `year` (playa-0i3qp.11.4.11). A
year with one event uses that event, a year with none uses the annual rows, a
year with several is 409 `EVENT_REQUIRED`, a foreign event is 404, and a year
that disagrees with `eventId` is 400. A year-only create on a single-event year
creates an event scholarship (event set, no year). Stats, page and create with
neither param use the configured active camp year (400 when none); the list
stays organization-wide. Provider-managed (Givebutter) scholarships use the
same scope: on an event the code maps to the event's Base Dues tier, the event
must be published and the member a participant. The annual path reads only
rows with no event, so a backfilled row that keeps its year is never mixed in.
Nothing in the scholarship reads or writes falls back to the active year or the
clock.

Scholarship discount codes sync to the Givebutter campaign of their own scope
(playa-0i3qp.11.4.12): an event code to the campaign mapped to that event's
Base Dues tier, an annual code to the one mapped to that year's annual Base
Dues tier. A scope with no mapping keeps its code local-only; there is no
org-wide "first mapping" fallback, so a code never lands in another scope's
campaign. Event codes now sync on create (rolled back on a Givebutter failure,
as annual ones are) and are re-created in their event's campaign when an
expired scholarship is reassigned. The admin Givebutter refresh reconciles
every scope that has an active code against its own campaign, listing a
campaign shared by two scopes once without miscounting either scope's codes as
orphans. A provider code cleanup job carries the event's id when it has one,
for logs only; a job without one is processed the same way.

The annual ledger functions (`get_amount_owed`, `get_amount_paid`,
`get_payment_status`) and `user_payment_status` count only `event_id IS NULL`
rows (playa-0i3qp.29). Backfilled event rows keep `year` as provenance, so a
year-keyed read would otherwise count event dues twice. Every reader that takes a
year resolves it to its event first. Embed `/dues/me`, the mobile and portal
member dashboards, the portal payments route, manual payment promotion, refund
demotion and the MCP dues tools use `resolveDuesScope`. The email payment-status
filter uses the audience scope the API resolves for it. New event dues lines
carry `year = NULL`.

Profile status follows any paid active-year ledger (playa-0i3qp.11.28, ADR-128
amendment). Manual payment, refund and Givebutter ticket activation share one gate,
`applyProfileLifecycle`. It locks the profile, then promotes an approved member
whose event participation is confirmed once any active-year ledger is paid. A refund
demotes only when no active-year ledger is paid any more. A ledger of another year
records the payment and skips the status change as `not_current_ledger`.

The finance writes resolve scope the same way (playa-0i3qp.11.3.4, ADR-132):

- `manual_payment` and `nudge` on `POST /admin/payments/operations` require a
  resolved event or year. An event manual payment writes a dues line with the
  event and refuses a recipient with no visible participation. An event nudge
  reads `event_user_payment_status`.
- `assign_fee` follows its fee tier. An event tier writes an event assignment
  that the event status views count; before this change it wrote an annual row
  that every event projection ignored. A sent scope must agree with the tier.
- Camp-settings fee tiers, Givebutter widgets and the Base Dues catalog mapping
  read and write the resolved event's rows, or the year's annual rows.
- The portal admin settings for fees, add-ons and commitments, and the member
  add-ons panel, read and write the rendered event's rows (plus reusable add-on
  and commitment definitions) or the year's annual rows. Discount codes stay
  year-scoped until playa-0i3qp.11.11 adds `event_id`.
- `POST /dues` creates an org-wide payment root with no line; a sent scope only
  checks the dues collection. `PATCH /dues/{id}` takes no scope.
- Manual payments use the scope the route resolved rather than calling
  `resolveDuesScope` again; for a year with one event both give that event.
- The portal admin payments page (`/admin/payments`) uses the request's event
  scope (playa-0i3qp.11.3.16). Transactions, the dues summary and the refund
  ledger show the event's lines or the year's annual lines; a year with several
  events and no selection shows the event picker. Recording a manual payment
  or a refund re-authorizes the scope the page rendered and stays open on an
  archived event (reconciliation); the manual payment goes through the
  portal-data `manual_payment` writer, so it refuses a recipient outside the
  event. Fee tier assignment and discounts refuse an archived event; an event
  discount carries the event and no year, and needs a code enabled for that
  event and a member taking part in it.
- Finance configuration writes refuse an archived event (playa-0i3qp.11.2.42).
  The REST fee tier edit, Givebutter widget writes, catalog `set_active_tier`
  and payment nudges resolve their scope in write mode: an archived event gives
  403 `EVENT_READ_ONLY`, and a year whose events are all archived gives 403.
  A year with several events lists only writable events in its 409. The fee
  tier edit, tier mapping and widget writes also check the event inside their
  transaction, so an archive committed mid-request still refuses the write.
  Nudges send email and write nothing event-scoped, so the scope check is
  their only check. Reconciliation (manual payments, refunds) stays open.
- The admin budget and vendors pages use the request's event scope
  (playa-0i3qp.11.2.14). Budget totals and the vendor payment summary for an
  event exclude other events. Quotes and payments saved from a form carry the
  event it was rendered for. The vendor roster has no `event_id`, so it stays
  scoped to the scope's year, and `createVendor` always writes that year. A
  vendor can be deleted only when all of its quotes, payments and budget items
  belong to the rendered scope, because deleting the shared row cascades into
  every event.

Fee writes and tier lookups name their scope (playa-0i3qp.11.3.17, ADR-132):

- `applyUserFeeAssignment`, `updateUserFees`/`updateMemberFees` and
  `calculateMemberFees` take a `FeeScope { year; eventId? }` and require
  `orgId`; there is no default-org fallback and no server-clock year. An event
  scope matches the tier by `event_id`, writes the row with `event_id` set and
  `year` NULL, and refuses a discount code (event discounts are applied
  separately). An annual scope matches a tier with `event_id IS NULL` for the
  scope year and writes that year.
- A missing tier is an error (`FeeTierNotFoundError`, checked with
  `isFeeTierNotFoundError`), and the message names the tier and the event or
  year to add it to.
- No caller bills the clock year any more: `api/member/shelter` POST, the
  last one, passes the request's event scope since playa-0i3qp.11.2.25. The
  fee functions take `scope` as a required argument, so the type checker
  refuses a call without one.

Event dues selection belongs to the `(org, event, profile)` participation, not
the organization-wide `profiles.selected_dues_tier` field. Event checkout,
widgets, payment lines, and status use the explicitly authorized event. A
Givebutter transaction remains organization-wide and may contain lines for
multiple events; campaign/item mappings attribute those lines. Missing or
ambiguous mappings are reconciled without guessing from year or attendance.
See [event-scoped dues decision](../decisions/066-event-scoped-dues-selection.md).

The member dues API reads and writes in the request's event scope
(playa-0i3qp.11.2.25, ADR-132): `?eventId=` (forwarded by portal middleware,
Bearer requests included), else the configured active camp year, never the
server clock. Only published events count for members.

- The `/member/pay-dues` page and its `saveDuesTier` action use the same
  request scope (`getRequestEventScope`, published events only) and choose
  through `selectMemberDuesTier` (playa-0i3qp.11.45). The annual year is the
  configured camp year; with none configured the page shows the camp-setup
  notice and the save writes nothing. A non-participant's event choice is a
  form error, not a 500.
- `/member/commitments` and `saveMemberCommitments` resolve the same request
  scope. Both member pages bind `eventScopeToken(scope)` (an event id or
  `annual:<year>`), and both saves re-authorize it through the shared
  `resolveSubmittedDuesScope` (`apps/portal/src/lib/submitted-dues-scope.ts`,
  playa-0i3qp.11.48). That gives the event's comparison year, or the rendered
  annual year while it is still the configured camp year; never the server
  clock. A stale token (the year changed, an event appeared, the event is no
  longer usable) writes nothing. With no camp year configured the page shows
  the camp-setup notice.
- `saveMemberCommitments` writes through `saveMemberCommitmentValues`
  (`packages/portal-data/src/commitments/save-member-commitments.ts`,
  playa-0i3qp.11.50). On an event only a member who takes part (a confirmed
  participation, not `not_attending`) may save, and an archived event is
  refused as read-only; both are form errors and nothing is written.
- `/member/payments` resolves the same request scope and reads through
  `getMemberPaymentsPage`, the loader `GET /api/v1/members/me/payments` uses
  (playa-0i3qp.11.2.21). On an event, dues status comes from
  `event_member_dues_status` and the history lists only payments with a dues
  line for that event; on the annual path, the year's dues and every payment.
  No dues row in the scope still sends the member to `/apply`.
- `POST /api/member/dues` selects through `selectMemberDuesTier`
  (`packages/portal-data/src/dues/select-member-tier.ts`). On an event it
  matches the tier by `event_id`, checks eligibility against that event's
  commitments, add-ons and transport, and upserts `event_dues_preferences`.
  On the annual path it matches `event_id IS NULL` tiers of the scope year and
  writes `profiles.selected_dues_tier`. Lock order: org KEY SHARE, the profile
  (FOR UPDATE annual, KEY SHARE event), the event SHARE, then (event) the
  member's active participation SHARE: a member who is not a confirmed
  participant, or answered `not_attending`, gets 400 "You are not taking part
  in this event". An archived event is 403; scope errors use `apiEventScopeError` (409 `details.candidates`, 400 with
  no configured year, 404 for a foreign or unpublished event).
- `GET /api/member/payments` reads `getMemberDuesBalance` in the scope. With no
  configured camp year the status is null and the history still answers. A
  year with several events keeps the `/api/v1/dues` 409 shape
  (`details: { year, candidateEventIds }`). The history stays org-wide.
- The pay-dues page action (`saveDuesTier`) still takes its annual year from
  the clock. Follow-up: playa-0i3qp.11.45.


Application, payment configuration, webhook and database failures remain visible to operators. Third-party issue triage preserves escalation detection and does not weaken application error reporting.

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-11-09 (profile lifecycle follows any paid active-year ledger through one gate — playa-0i3qp.11.28)
- **Updated**: 2026-08-31 (provider-neutral payment language; Crowded guide linked)
- **Updated**: 2026-09-12 (Givebutter webhooks idempotent under concurrent delivery; Gmail-canonical payer matching; refunds defer until their payment lands)
- **Updated**: 2026-09-16 (hourly Givebutter reconciliation settles delayed payments; unmatched alert once — PLA-1212)
- **Updated**: 2026-09-16 (failed Givebutter deliveries imported for replay; live receiver writes webhook_logs — PLA-1213)
- **Updated**: 2026-09-17 (webhook-activity import aborts on transient DB outages — PLA-1234)
- **Updated**: 2026-09-28 (dues attribution protected by RESTRICT FK; merge reassigns it — PLA-1153)
- **Updated**: 2026-10-07 (Waffles cutover: base_dues naming, scholarship code links, refund import, Givebutter catalog/drift jobs)
- **Updated**: 2026-11-04 (event-scoped dues and payment reads: GET /dues, payments summary/export/page, member overview — playa-0i3qp.11.3.15)
- **Updated**: 2026-11-07 (fee writer and calculator take an explicit event or annual scope; missing tier is an error — playa-0i3qp.11.3.17)
- **Updated**: 2026-11-05 (scholarship stats, page, list and create resolve event scope through ADR-132 — playa-0i3qp.11.4.11)
- **Updated**: 2026-11-06 (admin budget and vendors follow the rendered event scope; scoped vendor delete — playa-0i3qp.11.2.14)
- **Updated**: 2026-11-06 (admin payments page and its actions follow the rendered event scope; reconciliation stays open on archived events — playa-0i3qp.11.3.16)
- **Updated**: 2026-11-08 (finance configuration writes resolve scope in write mode and check the event in-transaction — playa-0i3qp.11.2.42)
- **Updated**: 2026-11-10 (scholarship codes sync to their own scope's Givebutter campaign; event codes sync and reconcile — playa-0i3qp.11.4.12)
- **Updated**: 2026-11-10 (admin dues edits enforce the payment status transition table under the row lock — playa-0i3qp.11.2.52)
- **Updated**: 2027-01-01 (starting the next camp year makes it active; fee tiers are a reminder — [ADR-132](../../docs/decisions/132-event-scope-on-published-contracts.md))
- **Status**: Active (already implemented)
