# ADR-132: Event scope on published contracts

**Status**: Accepted
**Date**: 2026-11-03
**Context**: [ADR-128](128-canonical-organization-events-and-participation.md) lets one organization run several events in one year and forbids inferring an event from a year or the clock. The published surfaces (`/api/v1`, `/api/embed/v1`, `@playaos/api-client`, `@playaos/react`, `@playaos/embed-sdk`, `@playaos/mcp`) still take a `year` on about 115 operations. Existing clients send only a year. A contract is needed that keeps those clients working, lets new clients name an event, and never silently picks one of two same-year events.

Package scope follows the repo namespace rule: publishable packages are `@playaos/*` (no hyphen) — the client packages listed above. The shared resolver itself lives in the internal, unpublished `@playa-os/portal-data` (hyphenated, `private: true`); it is not a published package, and the `@playa-os/*` imports in the implementation are server-side only.

## Decision

Event-scoped operations accept an explicit event and keep accepting the legacy year:

- `/api/v1`: `eventId` (query or JSON body), shared via `eventScopeQuery` / `eventScopeBody` in `services/api/src/lib/event-scope.ts`.
- `/api/embed/v1`: `event_id`; custom elements take an `event-id` attribute.
- MCP tools: `eventId`.

One rule, `resolveEventScope` in `@playa-os/portal-data/org/event-scope`, decides the scope for every surface. REST and embed map its outcome to HTTP through `resolveRequestEventScope`; MCP tools call it directly.

1. **`eventId` sent.** The event must belong to the organization, otherwise 404. When `year` is also sent it must agree with the event, otherwise 400. An event with no start date and no legacy mapping has no year of its own, so it accepts any explicit `year`; an undated event that is mapped stays pinned to its mapped year (amended 2026-11-04, Beads `playa-0i3qp.22`). A route that needs a year and gets an undated event with no `year` answers 400 asking for `year`. Member participation and lifecycle access stay with the route, as today.
2. **Only `year` sent.** The candidate events for that year are the union, one row per event id, of:
   - the explicit legacy provenance mapping (`legacy_camp_year_details.source_year`), and
   - every organization event whose `start_date` falls in that calendar year.

   Event status is not filtered: a draft or archived event in the year still counts. An event with neither a start date nor a mapping is never a candidate, since it would make every year ambiguous.
   - **0 candidates (`missing`)**: the annual path. The operation reads and writes the year-scoped (`event_id IS NULL`) rows exactly as before. This is not an error.
   - **1 candidate (`matched`)**: that event, even when it was found only by start date. Compatible legacy call.
   - **More than 1 candidate (`ambiguous`)**: 409 with code `EVENT_REQUIRED` and `details: { year, candidates: [{ id, name, slug, startDate, endDate }] }`. The candidate list is complete (no truncation limit), so a client can retry with any candidate's `eventId` without another lookup. Never aggregate, never choose.
3. **Neither sent.** 400, unless the operation is documented as organization-wide.

A `year` must be an integer from 2000 to 2100, otherwise 400, checked before any query.

Annual-only surfaces stay year-based and do not take an event: the bookkeeping years list, close-year and rollover lifecycle, inventory, photo exports, the Burning Man reference catalog, personal packing, and directory `yearsAttended`.

The camp packing layer is organization-wide: camp categories, camp items, template overrides and camp hides (`packing_template_hides_org`) have no event or year, so every event in the organization shares one camp list (ADR-071; amended 2026-11-09, Beads `playa-0i3qp.11.42`). Only its member usage counts are year-keyed, labelled by camp year. This is the organization-wide case of rule 3: `GET /api/v1/packing/camp-items` with neither `eventId` nor `year` returns the list with the camp's active year's counts, not 400. A per-event camp list would add a nullable `event_id` (NULL meaning every event), which needs no backfill, so it is deferred.

A caller decides which candidates it may disclose. `/api/v1` keys are organization-scoped, so the 409 lists every candidate. Public embed responses list only published events (implemented in the embed slice).

### Production state at decision time

A read-only check of production (project `exampleprojectrefaaa`, 2026-11-03) found 0 `events` rows, 0 `legacy_camp_year_details` rows, and 3 `camp_years` rows across 2 of 3 organizations with no duplicate organization-year. No organization has more than one event in a year. Because no events exist yet, every production year-only request resolves to `missing` and keeps the annual path, so deploying this contract changes no production response. Running the event backfill in production is tracked in Beads `playa-0i3qp.19`.

### Retirement of the annual fallback

The `missing` -> annual path is a compatibility bridge. Remove it, making a year without a candidate event an error, only when all of these hold:

1. The canonical event backfill (ADR-128, Beads `playa-0i3qp.19`) has run in production and every `camp_years` row has a `legacy_camp_year_details` mapping.
2. A dual-read check over the published year-scoped operations returns the same results through the annual path and through the mapped event for every mapped year.
3. Year-only calls appear in API logs only for annual-only surfaces, or a deprecation window announced in the release notes has passed.

### Production cutover 2026-11-04

The canonical event backfill (Beads `playa-0i3qp.19`) ran in production on 2026-11-04. Retirement criterion 1 is met for `wafflecamp` and `brc-pickleball-club`. The exception is `demo-camp-ember`, which has no `camp_years`.

- Every production `camp_years` row maps to exactly 1 event. `wafflecamp` 2022–2025 are archived and 2026 is published; `brc-pickleball-club` 2026 is published. Both 2026 events run 2026-08-30 to 2026-09-07 in America/Los_Angeles, taken from each organization's `important_dates`.
- `event_participations` equals `member_camp_years`: 227 rows. No organization-year is ambiguous.
- Dues: all 204 lines, donations included, are attributed to the 2026 event. Totals are 146,304.84 for `wafflecamp` and 11,677.55 for `brc-pickleball-club`, matching the source.
- The event and annual 2026 member dues views agree on paid, donation and base-dues counts. This is the dual-read evidence for criterion 2 on the dues views. Criterion 3 (year-only calls in API logs, or a deprecation window) is not assessed here.
- Source corrections made during the cutover:
  - Added the finalized `wafflecamp` years 2022–2024.
  - Cleared one inverted arrival/departure pair.
  - Linked `wafflecamp` 2026's Gate Opens and Exodus dates and its 5 prep meetings to the 2026 event.
  - Cleared one dangling `shelter_assignments.invited_by`.
- Still unresolved: `demo-camp-ember` only (1 application, 5 shifts). That organization has no `camp_years`, so there is no event to attribute them to.

### Annual ledger excludes event rows (playa-0i3qp.29, 2026-11-05)

The 2026-11-04 cutover moved every dues line onto its event but kept `year` on the backfilled `fee_assignments`, `fee_tiers` and `dues_payments` rows. We keep it: `year` stays as provenance, and the backfilled rows are not rewritten to `year = NULL` (no data write). New event lines written by the portal and webhooks carry `year = NULL`.

Because those rows keep a year, a year-keyed sum counts an event's dues twice: once on the event ledger and again on the annual one. So the annual ledger now keys on `event_id IS NULL`: `get_amount_owed` (assignment and tier), `get_amount_paid` and therefore `get_payment_status` and `user_payment_status` (migration `20261105120000`).

The annual ledger is then empty for an event year, so every reader that takes a year resolves it first (`resolveDuesScope` in `@playa-os/portal-data/payments/dues-scope`): one event reads `event_user_payment_status`, no event reads the annual functions, and several events fail with `EVENT_REQUIRED`. This applies to:

- `GET /api/v1/dues` with neither param, `GET /api/embed/v1/dues/me` and the mobile dashboard. They now resolve the configured active camp year: 400 when none is configured, 409 when it matches several events. The organization-wide no-param read on `GET /dues` is gone.
- The portal member dashboard and payments routes, and the email audience payment-status filter.
- Manual payments and refunds. The approved-to-active promotion and the active-to-approved demotion read the ledger the payment was written to.
- The MCP stdio dues tools and the `playaos://dues` resource.

The sibling annual views, queries and admin pages (bead playa-0i3qp.30) and the Givebutter replay demotion (bead playa-0i3qp.31) are out of scope here.

### Finance writes (playa-0i3qp.11.3.4)

The finance writes and the ADR-129 configuration surfaces resolve scope through the same rule. With neither param, they use the configured active camp year (400 when none is configured), never the clock.

- `POST /admin/payments/operations`: `manual_payment` and `nudge` require a resolved scope. An event manual payment writes a dues line carrying `event_id` and accepts only a recipient who participates in the event. An event nudge reads `event_user_payment_status`. `assign_fee` takes its scope from the fee tier. An event tier writes an event assignment (`event_id` set, conflict target `(org_id, event_id, user_id, fee_type)`) for a participant only. A sent `eventId`/`year` must agree with the tier (400). Refunds act on the org-wide payment root and take no scope.
- Camp-settings fee tiers, Givebutter widgets and the Base Dues catalog mapping read and write in the resolved scope: an event's own rows, or a year's annual rows with no event. Event widgets are stored with no year. Slot limits, reminders, contract, widget toggle/delete and catalog sync stay organization-wide.
- `POST /dues` (and `POST /api/embed/v1/admin/dues`) creates a pending org-wide payment root with no dues line. `eventId`/`year` are accepted only to check that `duesCollectionId` belongs to that event, or to that year with no event (400 otherwise); a collection outside the organization is 404. `PATCH /dues/{id}` acts on the root and takes no scope.
- On the event path `year` is only a label. A write that names an event by `eventId` alone resolves it without a year: the label is the event's start year, else the configured active camp year, and the request is 400 only when neither exists. An event dues line and an event fee assignment store `year` NULL, so year-keyed annual totals (`get_amount_owed`, `get_amount_paid`, `user_payment_status`) never count them.
- Manual payments take the scope the route already resolved instead of calling `resolveDuesScope` a second time. A year with one event resolves to that event on both paths, so the payment line and the promotion check read the same ledger.

### Application reads (playa-0i3qp.11.3.7)

The application list (member and admin) and the admin capacity read take `eventId` / `year`. An event scope filters on `applications.event_id` alone, with no year fallback: production `applications.event_id` is backfilled for both live organizations, so an OR on `year` would only resurrect rows the backfill deliberately left unresolved. A year with no event keeps the `year` filter. Unscoped lists stay organization-wide; unscoped capacity uses the configured active camp year. The approve-time cap check counts within the application's own event.

Application writers persist the event so new rows land where event-scoped reads look. The embed submit, the portal `/api/member/application` route (GET, POST, PATCH) and `promoteToActive` all resolve through `resolveApplicationScope` (`@playa-os/portal-data/applications/application-scope`). It takes the org's configured active camp year, never the server clock, and then applies the shared rule:
- A year with one event sets `event_id`.
- A year with no event keeps `event_id` NULL, which is the annual path.
- A year with several events needs an explicit `eventId` (embed `event_id`), otherwise 409 `EVENT_REQUIRED`.
- A foreign or other-year event returns 404.

With no active camp year, both submit routes return 503. `promoteToActive` approves an existing application in place, so it keeps its own `event_id`. It creates a missing one only in a resolved scope and refuses to pick an event in an ambiguous year. The portal admin applications page reads its list and capacity through the same resolver.

Admin capacity accepts `eventId` alone, so an undated event still reports a count.

A `year` with no event lists only rows with no event (`annualOnly`, `event_id IS NULL`), as on the annual dues ledger, so a backfilled event row that keeps its year is never listed as annual.

### Admin member operations (playa-0i3qp.11.3.7)

The admin member edit (`attendance`, `profile`, `bike_interest`), detail and export take `eventId` / `year`, defaulting to the configured active camp year only when neither is sent. The edit and the export resolve a sent `eventId` by identity, so an undated event needs no `year`. Detail labels its participation with a camp year (`campYear.year` is a required number in the published response), so it takes the requested `year`, else the event's start year; an undated event without `year` is 400 asking for one. Labelling it with the active year would attach an unrelated year to the event, and a nullable `year` would break the published type. Edits go through the shared participation writer with `create: false`: an event edit for a member with no participation answers 404 `PARTICIPATION_NOT_FOUND`, a code distinct from the foreign-event 404 so a client can tell "wrong event" from "member not in this event". A patch field with no event column is rejected with 400 rather than dropped. The annual export reads only rows with `event_id IS NULL`, so a same-year event's dues lines, shelters and participations never mix into it.

### Tickets and vehicle passes (playa-0i3qp.11.3.7, playa-0i3qp.11.2.9)

New `PUT /api/v1/members/{memberId}/events/{eventId}/tickets` and `.../vehicle-passes` write one event's `camp_participation_details` through the shared participation writer with `create: false`; a member with no participation in the event is 404 `PARTICIPATION_NOT_FOUND`. An event with no start date takes an optional `year` query label, resolved like any yeared scope: without one the PUT is 400, and a `year` that disagrees with a dated event is 400. The legacy `{year}` PUTs are adapters: a year with no event upserts `member_camp_years` as before (including creating the row), a year with exactly one event writes that event, an ambiguous year is 409 `EVENT_REQUIRED`. `GET /tickets`, `/tickets/admin` and `/vehicle-passes` take `eventId` / `year`; event rows carry `eventId` and use the participation id as `id`, so `GET`/`PATCH /tickets/{id}` and `/vehicle-passes/{id}` stay annual-only.

The portal admin tickets and vehicle-passes pages resolve the request scope, bind its token into each edit form (keying the editor by it, so switching events remounts the form), and the actions re-authorize that token rather than rereading the event cookie. The event ticket-gap banner is the `event_ticket_gaps` projection (confirmed participants not answering `not_attending`), labelled "confirmed attendees without tickets"; the table lists every participation with its status and attendance, so a pending or not-attending row can need a ticket without counting toward the gap. An event that is its year's legacy main event still mirrors into the annual row through the writer (playa-0i3qp.11.5.2).

`GET /tickets` and `GET /vehicle-passes` are member-facing (a non-admin is pinned to their own rows), so a non-admin caller resolves scope like the embed routes (ADR-128): a draft event is 404 as if foreign, an archived event stays readable, and a 409 `EVENT_REQUIRED` lists only published candidates. `GET /tickets/admin` and the admin PUTs stay unrestricted.

### Archived events are read-only on published writes (playa-0i3qp.11.2.34)

An archived event can still be read on every surface. A write to it is refused.

- **Wire contract.** `/api/v1` answers 403 with code `EVENT_READ_ONLY`, body `{ error, code, details?: { eventId } }`. The embed surface (`/api/embed/v1`) spells the same refusal `event_read_only`, matching its existing route-built bodies; every other code, including `EVENT_REQUIRED`, keeps its spelling there. MCP tools answer the same refusal with a tool error whose JSON body is `{ error, code: "EVENT_READ_ONLY", details?: { eventId } }`, the envelope they already use for `EVENT_REQUIRED`; write tools resolve with `access: "write"` and match domain read-only errors by code, not `instanceof`, because the hosted server's portal-data and portal-infra are a different module copy from the bundle. The status stays 403, so a client that branches only on status keeps working; `@playaos/api-client` 0.59.0 adds `isEventReadOnlyError`, which matches both spellings. The three v1 shift refusals that answered `FORBIDDEN` for an archived event now answer `EVENT_READ_ONLY` with the same message.
- **Where the check lives.** `resolveEventScope` still decides scope only. A write adapter passes `{ access: "write" }` to its scope helper, which applies `assertEventScopeWritable` (`@playa-os/portal-data/org/event-scope-write`): an archived event is refused with its id, an ambiguous year drops archived candidates, and when every candidate is archived the request is refused rather than answered with an empty 409. The default stays `"read"`, so existing callers are unchanged until they opt in. This is a fast-fail without a lock; a writer that must not race an archive also calls `assertEventWritable` inside its transaction, which stays authoritative. An id-keyed v1 route uses `assertRowEventWritable` (`services/api/src/lib/event-writable.ts`).
- **Reconciliation stays writable.** Reconciliation dues updates (see below), `manual_payment` / `refund` / `link_refund`, bookkeeping and sheets sync resolve through `resolvePaymentScope` / `resolvePaymentWriteScope` in read mode, which never apply the write rule. New charges, reminders and finance configuration are not reconciliation and check the event themselves.
- **A dues create is a new charge (playa-0i3qp.11.2.46).** This bullet used to list "Dues" and embed admin dues as reconciliation. That contradicted the sentence above for `createDuesRecord`, which inserts a new pending charge. The contradiction is resolved for the charge:
  - `POST /api/v1/dues` and `POST /api/embed/v1/admin/dues` resolve a sent scope with `{ access: "write" }`, so a named archived event is 403 `EVENT_READ_ONLY` (`event_read_only` on embed), even without a collection.
  - `createDuesRecord` then locks the org (KEY SHARE), the member's profile, the collection (KEY SHARE) and the collection's event (SHARE), and refuses an archived event inside its transaction.
  - Admins unarchive the event to bill late.
  - `manual_payment`, `refund` and `link_refund` are unchanged.
- **A dues update is split by what it changes (playa-0i3qp.11.2.47).** `PATCH /api/v1/dues/{id}` and `PATCH /api/embed/v1/admin/dues/{id}` take no scope; `updateDuesRecord` decides under its locks.
  - New billing is refused on an archived event: a new `amount`, or `paymentStatus` back to `pending`, which reopens the charge.
  - Reconciliation stays writable: marking a record `succeeded` or `failed` records what happened to the money, and `paymentMethod` is a bookkeeping label. Marking it `refunded` is not a dues edit (playa-0i3qp.11.2.53): it is refused with 400 validation, and the `refund` / `link_refund` action records the refund, which stays reconciliation.
  - A field sent with its current value is not an edit, so retries pass.
  - The events are those the record reaches through its collection and through its `dues_payments` lines; Givebutter and Crowded records often have lines and no collection. If any is archived, a billing edit is refused.
  - Lock order: the payment FOR NO KEY UPDATE, its collection FOR KEY SHARE, then the events FOR SHARE in id order (`assertEventsWritable`), only for a billing edit.
  - Status transitions are not enforced here (playa-0i3qp.11.2.52), and `refunded` through PATCH does not mark the lines refunded (playa-0i3qp.11.2.53).
- **Interview bookings (playa-0i3qp.11.2.39).** Booking an interview is a new write, so it is refused on an archived event on every surface: the admin manual schedule, the public `/schedule/{token}` page, `POST /api/v1/public/booking/{token}/book`, and the embed `/schedule/{token}` book and reschedule.
  - The check runs inside the booking's transaction, after the interviewer's slot advisory lock and the profile and application locks.
  - A reschedule cancels the old booking in the same transaction, after every check, so a refused reschedule keeps it.
  - Creating a booking token (`POST /api/v1/booking-tokens`, `POST /api/embed/v1/admin/booking-tokens`) is refused too.
  - The invitation's booking link (`getInvitationBookingUrl`) stays exempt, because it records a link that was already delivered.
  - **Cancels stay allowed.** Interviewer time is an org-wide resource shared across events, so freeing a slot does not wait on the event that booked it. This covers the public cancel, the embed cancel and the cancel inside a reschedule.



### Update 2026-11-09: member signatures on event-less documents (playa-0i3qp.11.49)

On an event page, an event-less (legacy or reusable) document counts as signed only through a signature for that event. This matches event readiness, which reads `document_signatures.event_id`. Before, the member documents list and dashboard matched signatures by document id alone. So a member who signed a legacy waiver before the event existed saw it as signed while the gate blocked, and a re-sign was refused as a duplicate.

- **List and dashboard.** A legacy or other-event signature on an event-less document no longer marks it signed on event A. The row shows when it was signed and offers "Re-sign for this event". Event documents and the annual path still match any signature on the document.
- **Signing.** The portal `signDocument` action takes the token its page bound (`eventScopeToken`) and re-authorizes it with `resolveRenderedEventScope` (ADR-129). On event A, an event-less document's signature carries the member's application to A, so `sync_document_signature_event_id` sets event A. The duplicate check considers only signatures for A. The archived-event check applies to A.
- **No application to A.** The trigger rejects an explicit event that has no parent document or application, so no signature on an event-less document can count for A. The row shows "Your camp needs to publish a waiver for this event" with no sign action, and the action refuses with the same message. Other readiness steps are not blocked.
- The helper is `packages/portal-data/src/documents/event-signature.ts`. The v1 `POST /members/documents/{id}/sign` route (`eventId`/`year` in the body; neither is the annual path) and the portal `POST /api/member/documents/sign` route (`?eventId=`, else the configured camp year) now resolve the request's event scope and sign through the same `signMemberDocument` rules; an ambiguous year is 409 `EVENT_REQUIRED` (playa-0i3qp.11.55). The embed signing route does not take a rendered event yet and keeps its behaviour. Event visibility for member document list, get and sign stays a separate decision (playa-0i3qp.38).

### Update 2026-11-10: camp-year lifecycle keeps the main event in step (playa-0i3qp.11.5.6)

One module, `packages/portal-data/src/settings/camp-year-lifecycle.ts`, writes `camp_years`. Each transition (start, activate, finalize, rollover, lessons) runs in one transaction and updates the year's main event, its `legacy_camp_year_details` row and its `event_migration_mappings` row. The lifecycle stays year-based.

- **Which event a year uses.**
  - A year with a mapping keeps its mapped event.
  - Otherwise, a year with exactly one event (`eventInYear`: start year or legacy provenance, any status) adopts it.
  - A year with no event mints one with the backfill's deterministic id (`camp_years:{orgId}:{year}`), slug `camp-year-{year}` and name `{org} {year}`, as an undated draft.
  - A year several events claim mints nothing. Its mapping is unresolved with `camp_year_event_ambiguous`, and the result says `ambiguous`.
  - A single candidate that is archived (`camp_year_event_archived`) or whose legacy provenance names another year (`camp_year_event_mapped_to_other_year`) is `blocked`: it is not adopted, nothing is minted beside it, and its mapping stays unresolved with that blocker. A deterministic-id or slug collision on a mint is `blocked` the same way (`deterministic_event_id_collision`, `canonical_event_slug_collision`).
  - The lifecycle never mints beside another event.
- **Status.** Planning leaves the event as it is; a minted event is a draft. Finalized archives it, and an archived event is read-only (`EVENT_READ_ONLY`). Active publishes the event only when it already has `start_date`, `end_date` and `timezone`. No dates are invented. Otherwise the event stays a draft, its mapping stays unresolved with the backfill's blocker `active_camp_year_requires_validated_event_dates_and_timezone`, and the transition returns `publication: "needs_dates"` so the admin is told the event needs dates and a timezone before it is public.
- **Rollover** mints or adopts the next year's event, then clones through `rollover_year_into_event` with that event, so the cloned important dates link to it, and sets its `source_event_id` to the prior year's mapped event. When the lifecycle refuses the next year's event (blocked or ambiguous), it passes no event and the clones stay annual; the 3-arg `rollover_year` keeps its own year-only selection and delegates to the same function (20261110250000). When the next year already exists, a finalize with rollover keeps the pre-lifecycle behaviour: it creates and clones nothing, and links and syncs that year's event if the year is planning (no `source_event_id`, since the year was not rolled over). A standalone rollover refuses it (409).
- **Admin notices** for an action's event outcome ride in the `campYearEvent` query parameter, parsed strictly, so they survive the action's revalidation and navigation; Dismiss drops the parameter, and no URL text is rendered.
- **Provenance and mapping** take the camp_years values and the row's fingerprint (`sha256(to_jsonb(row)::text)`), so a backfill rerun sees an unchanged source and keeps every id.
- **Lessons** update the provenance of a year that has a mapped event and never mint one or change its status. They never replace the fingerprint of a mapping marked `camp_year_source_changed_after_lifecycle_mapping`.
- **The lifecycle owns a camp year's mapping once it has written it.** Every mapping the lifecycle writes carries `event_migration_mappings.owner = 'lifecycle'` (migration 20261110260000; every other row is `'backfill'`). `scripts/backfill-canonical-events.ts` reads the owned years after its org locks and never writes an owned year's event, provenance or mapping: no mint, no reconcile, no rollover link. It reports each one under `skipped.camp_years.lifecycleOwned`, in total and per org. Years the lifecycle has not touched keep the backfill's deterministic path. An earlier draft of this amendment made the backfill re-derive owned years case by case (reuse, keep, mismatch); each rerun rule left a lifecycle state it could still undo, so ownership replaced them.
- **No backfill writes a lifecycle-owned target.** An event that is the target of a lifecycle-owned mapping is never written by any backfill. The backfill collects the owned target ids once after its org locks and skips any event write whose id is among them, whatever the source: a `camp_years` row whose deterministic id is owned, or a `summer_camp_events` row whose event the lifecycle adopted. A skipped summer row is reported under `skipped.summer_camp_events.lifecycleOwned`. The backfill still writes participations (RSVPs, member camp years) on such an event; those are not event rows.
- **Event writes on a lifecycle target refresh its year.** `transitionOrgEvent` (publish, archive) is the single refresh point. An event no lifecycle-owned mapping targets keeps the one-row path: it locks only that event (playa-0i3qp.11.2.33). A target takes the lifecycle's order instead (`transitionLifecycleYearEvent`: org, camp_years row, the year's event set), transitions the event, and recomputes the year's mapping in the same transaction. Publishing an active year's dated event maps the year; archiving an open year's event records `camp_year_event_archived`. Archived is terminal, so there is no unarchive to refresh. The "is this a target" read happens before any lock. After taking the event lock, the one-row path reads it again. If the event became a target in between, the one-row path aborts and reruns once on the lifecycle path. A second change answers `ConflictError`, and the write never continues on the stale path.
- **Resync is the explicit way back for an unresolved owned year.** Nothing reconciles an owned year when a candidate event changes: the backfill skips owned years, and an event write refreshes a year only through a mapping that already targets the event. So a year left ambiguous stays unresolved after an admin re-dates or archives the extra events. `resyncCampYear` re-runs the year's link and sync in the lifecycle lock order without changing its status. It accepts open years only, planning and active. A finalized year's sync archives its event, archiving is terminal, and a re-check must never make an event read-only as a side effect, so a finalized year is refused (409). The preflight reports a finalized year's unresolved mapping, and an operator fixes it deliberately. It is offered as a "Re-check event link" button on an open year card whose mapping is unresolved and on the warning notices of open years, and as the bookkeeping REST operation `resync`. Hooking every event writer to reconcile automatically was rejected: there are too many writers, and an explicit admin action is clearer.
- **Locks.** Every transition takes the org year-ownership lock, then the camp_years row, then every event it may touch FOR UPDATE in uuid order (`lockYearEventSet`): each year's mapped event or in-year events, and the rollover predecessor. A rollover link's foreign-key check takes KEY SHARE on the predecessor, so locking the target first could deadlock with an event edit that locks the pair predecessor-first.

### Update 2027-01-01: starting the next year makes it active

Amends "camp-year lifecycle keeps the main event in step" above. A rollover used to leave the next year in planning. The finance pages need an active year, the REST operation had no way to activate one, and the portal blocked activation until the new year had a fee tier, which a rollover never copies. A camp that closed its year had no active year and could be stuck.

- **A rollover activates.** `finalizeCampYear(..., { rollover: true })` and `rolloverCampYear` start the next year and make it active in the same transaction. A close with rollover therefore leaves no gap. A separate close then rollover ends the same way, so clients that send the two REST actions need no change.
- **An existing next year in planning is activated as it is,** with nothing cloned. This replaces "A standalone rollover refuses it (409)" for a planning year, so a camp already stuck recovers by rolling over. A next year that is active or finalized still answers 409 to a standalone rollover, and a close with rollover still leaves a finalized one alone.
- **Event rules are unchanged.** Activation publishes the event only when it already has dates and a timezone. Otherwise the event stays a draft (`needs_dates`).
- **Some years wait for an explicit activation.** The rollover leaves the year in planning and returns `activationBlocker`: `another_year_active`, `later_year_finalized` (the year fills a gap before one the camp already finished, so activating it would move the camp into the past), `import_unverified` (an import intent with no verified record), `event_archived`, or `event_unresolved` (ambiguous or blocked link). The close is kept, because undoing it would not fix the cause. A standalone rollover into a year that already existed changes nothing in that case and answers 409 with the reason.
- **`activateCampYear` keeps its own rules.** It refuses a second active year. It accepts a gap year, an unverified import and an unresolved event link, because an admin asked for that year by name.
- **`activateCampYear` no longer refuses an archived event.** This reverses the earlier refusal (playa-0i3qp.11.2.65). Archiving is terminal and the year keeps its event, and a planning year can be neither finalized nor rolled over, so the refusal left the camp without an active year for good. The year becomes active and its event is reported as `blocked`, the same state as an active year whose event is archived.
- **Ways to activate.** The portal Bookkeeping banner, the year setup page and the Camp Years cards, and the new REST action `activate`. REST `close` takes an optional `startNext: true` for the one-transaction form and returns the year as `next`.
- **Fee tiers never block.** Bookkeeping shows a reminder while the active year has none.
- **Gate.** The portal's "Begin" action now needs the finance role, as activation does, because it can publish an event. The REST gate is unchanged (`dues:write` and an admin member).
- **Locks.** The next year's `camp_years` row is locked after the closing year's and before any event.

### Update 2026-11-12: in the portal, a year is a selection (playa-0i3qp.11.124)

The portal's member selection is now one of: none, an event, a camp year, or invalid. Each comes from the link or from the remembered cookie `playaos-event-context`, which holds an event UUID or `year:<Y>`.

- **A year resolves like the API's member year-only rule.** A year Y that is the configured camp year C goes through the no-selection path: no visible event is annual C, one visible event is that event, and several are `event_required`. A link year Y that is not C is `year_not_current` in the member layout (`getMemberRequestEventScope`). The layout then shows "This link is for {Y}. Your camp is on {C}." with a link to `?year=C`, in the gate shell, with no page content. Nothing is read under Y, and the selection is not remembered. A remembered `year:Y` that is no longer C reads as none, so a rollover never leaves a stuck notice. `resolveRenderedEventScope` is unchanged: `annual:<Y>` is still accepted only for the configured year. Other callers of `getRequestEventScope` read a link year that is not C as no selection. They never render without the member layout, which shows the notice instead.
- **How it travels.** On /member/* only, middleware forwards a bare `?year=` as `x-playaos-selected-year` and a remembered `year:<Y>` the same way, with `x-playaos-event-context-source` (`url` or `preference`). A client-sent copy is stripped. `?year=` must appear once as four digits within 2000-2100. A repeated or malformed one is forwarded as the not-found sentinel, so the page is a 404, the same rule as a malformed `?eventId=`. A repeated `?eventId=` is rejected the same way on every path, even when its first value is empty: the count is checked before precedence, so `?eventId=A&eventId=B` never selects A. One parser (`parseUrlEventSelection`) serves middleware, the admin cookie write, the signed-out return path and the /member root redirect. Outside /member/*, `?year=` is not a selection, because admin pages use it as their own filter.
- **Precedence.** A non-empty `?eventId=` beats a bare `?year=`, which beats the cookie, which beats the configured year. An explicit empty `?eventId=` or `?year=` is a clear: the request reads as none.
- **Remember after ready, on /member/* only.** Middleware no longer writes the cookie on /member/*. The member layout renders `RememberEventSelection` once it rendered ready (an event or annual scope, readiness loaded) under a URL selection, in the gate shell and in the portal shell alike. It calls the `rememberEventSelection` server action, which writes the event ID or `year:<Y>`, expires the cookie for a clear, and does nothing when the cookie already holds the value. A selection the scope rejected (an unknown or hidden event, a malformed year, another camp year, a year with several events) is therefore never kept, and the next paramless request still uses the old preference. An explicit clear names nothing to reject, so it is remembered in any branch, including the event picker of a year with several events.
- **Admin keeps the middleware write.** /admin/* has no year selection and no member shell to wait for, and its event selection is the shared admin picker. Middleware cannot tell an unknown well-formed UUID from a real event without a database lookup, which it must not do. So an admin `?eventId=` with an unknown UUID is still written. The admin page 404s it, and a later paramless request ignores an unusable preference. Middleware now writes only on /admin/*, only for a signed-in request, and never for a prefetch (`Next-Router-Prefetch`, `Purpose: prefetch`, `Sec-Purpose: prefetch`). The logged-out redirect and the RSC 401 no longer carry a cookie write.
- **/api/* no longer writes.** An API call reads a selection and never chooses one. Bearer clients send `?eventId=` on every call. The portal's same-origin fetches (`member/onboarding/join-shelter-form.tsx`, `member/onboarding/member-search-input.tsx`) send no `eventId` and only read the cookie. No flow relied on an /api request writing it.
- **Member API writes do not read the cookie (playa-0i3qp.11.136).** Middleware drops the cookie fallback for any `/api/member/*` request that is not GET or HEAD. The cookie names the event another tab last selected, not the event the form that sent the write rendered, so a write takes an explicit `?eventId=`, else the configured camp year (or 409), as a cookie-less Bearer client already did. No portal browser code sends such a write (member writes are server actions bound to the rendered scope), and wafflecamp-mobile never holds the cookie. GET reads keep the fallback.
- **One resolved scope on every member read.** The member layout, its nav features, `requireEventFeature(…, "member")`, `/member/shifts` and `/api/member/shelters` all resolve the member request scope, never the raw selection. A raw year selection names no event, so a reader of the raw selection would show the org's features, or "Select an event", while the layout had already opened the year's single event. The admin shell has no year selection and keeps the raw selection.
- **The /member root carries the selection.** `/member` redirects to `/member/dashboard` with the parsed selection (one event, one year, or a clear), because the member shell remembers only after it rendered and a redirect would otherwise drop the link's selection.
- **Soft navigation.** The layout refresh key keeps each parameter's presence and every value, so moving from no `year` to an empty one (a clear), or to a repeated one, re-renders the layout.
- **An empty choice links to events.** When the year asks for a choice and the member takes part in none of its events, the picker is empty, so the card links to `/member/events`.
- **Sign-in keeps the selection.** A signed-out request returns, after sign-in, to its path plus one well-formed `eventId`, or on /member/* one valid `year`. Every other parameter is dropped.
- **Known race.** The member-side write lands after hydration. If the member clicks on fast, before the server action finishes, the next request still sends the old cookie. A link selection is in the URL, so the page itself is right. Only a paramless page opened in that window uses the previous selection.
- **Shared cookie.** Admin and member use the same cookie. For a person who is both, an admin write and a member write can still overwrite each other. This was already the case and is unchanged.
- **Behaviour change.** With no selection, a member whose configured year has exactly one visible event now lands in that event. The layout used to ask "Choose an event" whenever the member had any event, while the pages already used that event. The layout and pages now agree. The gates still apply: an event runs its attendance, document, profile, questionnaire, requirement and shelter gates, and the annual path still asks for shirt size and dietary restrictions.
- **Bike interest.** `/member/bike-interest` routes by the member scope: an event to `/member/profile?eventId=…#bike-rental`, annual C to `/member/profile?year=C#bike-rental` (so an event-less year lands on the form), several events to the picker, another year to the notice. The nudge email already links `?year=<Y>` for an annual nudge and `?eventId=…&year=<Y>` for an event nudge.

## Rationale

Counting start dates as well as the legacy mapping is what makes ambiguity detectable for new events. A regional event created after the backfill has no provenance row; with the mapping alone, its year would still resolve to the old main event and its data would be invisible to year-only clients without any signal.

Treating `missing` as the annual path keeps every existing client's behavior until data exists to resolve it, which matters because production has no event rows yet. An error there would break all year-only clients on deploy.

409 marks a request that is valid but conflicts with the organization's current state. It names the candidates so a client can retry without another lookup. `EVENT_REQUIRED` follows the API's existing upper-case `ErrorCode` convention.

Putting the rule in `portal-data` keeps REST, embed and MCP identical. MCP tools query the database directly, so a rule in the HTTP layer alone would not reach them.

## Consequences

### Good
- Existing year-only clients keep working whenever their year is unambiguous, including all production traffic today.
- New clients can address two same-year events separately on every surface.
- Adding a second event to a year turns silent mixing into an explicit, actionable error.

### Bad
- An organization that adds a second event to a year makes year-only calls for that year fail until clients send `eventId`. This is the intended behavior and is called out in release notes.
- Year-only requests cost one extra indexed query.
- The annual fallback must be retired deliberately; it does not expire by itself.

## What we considered and rejected

- **Legacy provenance mapping only** — misses events created after the backfill, so a second event in a year would never make the year ambiguous.
- **`missing` is an error** — breaks every production year-only client until the backfill runs.
- **Choose the main or earliest event when ambiguous** — silent selection is what ADR-128 forbids.
- **Make `year` and `eventId` mutually exclusive** — a client migrating gradually may send both; requiring agreement is safer than rejecting the pair.

## Related

- [ADR-128: Canonical organization events and participation](128-canonical-organization-events-and-participation.md)
- [ADR-129: Event-scoped dues selection and provider attribution](129-event-scoped-dues-selection-and-provider-attribution.md)
- [ADR-071: Packing list composition](071-packing-list-composition.md) — 2026-11-09 amendment: personal packing status stays per year
- [ADR-054: REST /api/v1 is canonical](054-api-paradigm-rest-canonical-trpc-frozen.md)
- [Event scope on published contracts index](../../context/decisions/067-event-scope-on-published-contracts.md)
- [Public API and embeds intent](../../context/intent/feature-public-api-and-embeds.md)
