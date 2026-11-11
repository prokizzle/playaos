# Feature: Camp Logistics

## What

The physical side of camp: where people sleep, what they bring, and what the camp owns.

Covers shelter (tents, RVs, and shared structures, including who shares with whom), vehicle passes,
bike registration, camp inventory, vendor relationships, tickets, and collaborative packing lists
where the camp agrees on what is needed and members claim items.

For an explicitly selected event, organizers can read its own shelter capacity and confirmed
occupants, and plan menu quantities against that event's projected attendance. These event reports
remain separate from annual compatibility reports while existing portal routes are migrated.

Through the public API, vehicle passes (SAP allocation, day allocations, assignments and roster) and
shelters (the shelter list and map, member shelters, assignments, payer requests, join requests and
admin operations) are kept per event. A client names the event, or a camp year that has exactly one
event; a year shared by two events is refused with the candidate events, so one event's passes and
shelters never appear under another. Only the event's confirmed, attending participants can hold an
event shelter place; an event vehicle pass needs only a participation in that event. Records saved
before events existed still read by year.

An archived event's vehicle passes are read-only (ADR-132). Every allocation, day allocation and
assignment write checks the event inside its own transaction, through the API and the admin portal
alike, so a write that races an archive waits for it and is then refused.

Kitchen and shopping rows follow the same rule. Menu items, ingredients, daily kitchen notes and
shopping items of an archived event cannot be created, edited, toggled, converted or deleted, and
each check runs inside the write's transaction. One path stays open on purpose: the inventory page
can still turn a purchased, not yet linked shopping item into inventory, because recording stock
that was bought is reconciliation, not an edit of the event.

In-house fleet bikes follow it too. A member cannot reserve a bike for an archived event, and an
administrator cannot check one out or change a rental's status, cancellation included; each check
runs inside the write's transaction, in the portal and on `/api/v1` alike. Marking a rental paid
and taking a bike back stay open, because they settle money and stock. An event reservation also
needs the member to take part in the event: a confirmed participation not answered "not attending".

Members track personal packing status as have / need / nope / packed / camp has (camp provides the
item so they need not bring it). Progress treats “camp has” as ready alongside have and packed.
Personal annotations on an item (member notes) are separate from the item’s own notes.
Packing status is kept per camp year (decision D1, playa-0i3qp.11.64). Every surface that reads or
writes it uses the year of the selected event: the member page, the portal member API and
`/api/v1/packing`. Status is the member's own, keyed by year and slug with no event or camp: every event
that year shares it, and so does every camp the member belongs to. The member page says so. A member
who packs for a second event the same year uses "Unpack everything for the next event" (portal action
and `POST /api/v1/packing/unpack-all`): packed returns to have and every bag placement for that year is
removed, while need, nope, camp has and member notes stay. The year comes from the selected scope,
never the clock. An admin's per-item usage counts only the shared base and that camp's own adds, so a
member of two camps never inflates either camp's numbers.
The camp packing layer (camp categories, camp items, template overrides and camp hides) is
organization-wide: every event in the camp shares one camp list. Only the admin's member usage counts
are kept per camp year, and `/api/v1/packing/camp-items` with no event or year uses the active camp year
(ADR-132, playa-0i3qp.11.42).

The member packing page and admin packing list show the three-layer composed list (shared base,
camp adds, personal adds), not a frozen per-camp copy alone.

Camps can define named services (Kitchen, Bike Fleet, Ice) and attach shift types,
inventory, and tasks to them. Kitchen remains a first-class planning page; a service
is a label and capability bundle, not a new admin section by itself.

A camp can offer bike rentals in two ways, and may use both:

- **In-house fleet:** bikes the camp owns and checks out to members. An admin changes a fleet bike's status (available, rented, maintenance, retired) only along the allowed moves, the same in the portal and on `/api/v1`; retired is final. A bike a member still has checked out can only move to rented or maintenance; it cannot be set to available or retired: recording the return frees it and settles the deposit (playa-0i3qp.11.40). A checked-out bike moved to maintenance can still be returned: the rental and deposit are settled and the bike stays in maintenance until it is repaired.
- **Vendor rentals:** members book from an outside bike-rental company the camp works with.
  - Members browse the vendor's bookable bikes, with price, refundable deposit, delivery fee,
    estimated total, and live availability.
  - Before requesting a bike, a member reads and accepts the vendor's rental agreement and waiver.
  - The vendor then confirms availability and collects payment offline.
  - The vendor stays the record of the booking. PlayaOS passes the request on and reads
    reservations back, and keeps no copy of the request itself (no phone, no billing
    address). PlayaOS does keep a consent-audit row — which waiver version was shown, a
    hash of the text, and the accepted checkboxes — so a member's acceptance can be
    verified later, and so a retried or double-tapped submit for the same bike within a
    short window is not sent to the vendor twice (PLA-1205).
  - Administrators see the camp's vendor reservations, plus the members who want a bike this camp
    year but have not reserved one.
- The admin bike survey (`GET /api/v1/admin/bikes/interest`) reads one event's participation rows
  when given an event. Two events in one camp year never mix in it. A year that matches several
  events asks for an event instead of guessing. An event's camp year is its legacy camp-year
  mapping first, else its start year, the same rule the portal uses.
  - Vendor rentals are off for a camp until someone switches them on for that camp. Wafflecamp shows disabled rentals as unavailable instead of displaying booking controls or an outage message.

## Why

Physical constraints are hard limits. A camp has a fixed footprint, a fixed number of vehicle
passes, and a fixed power budget — exceeding them is not a degraded experience, it is a failure.

Packing is the other half: anything forgotten cannot be bought once you are on the playa. Tracking
who is bringing what, collaboratively and in advance, is the difference between a camp that
functions and one that improvises. Distinguishing “I own it” from “camp provides it” keeps the list
honest when gear is communal.

Many camps do not own bikes. They send members to a rental company that owns the bikes, sets the
prices, and takes the payment. Members should be able to book from inside their camp, without the
camp re-keying requests, and administrators need to know who still has no bike before the event.

The vendor owns the booking, so a second copy in PlayaOS would only be a record that can disagree
with it. The reservation list is also what administrators chase people from. So when the vendor is
down, the list has to say "unavailable". An empty list would look like nobody booked.

## Acceptance Criteria

- [x] Imported undecided packing items retain a visible reminder to review them, without losing the member's existing notes.
- [ ] Members can register their shelter and RV details
- [x] A shelter save that violates a design-by-contract precondition (e.g. a dimensioned shelter with no height) returns a field-level validation error rather than a generic failure — server actions via `withErrorHandling`, API routes via a 400 (PLA-1152)
- [ ] Members can be grouped into shared shelters
- [ ] A pending event shelter join request can be approved only while that event is published; an already confirmed retry does not change placement
- [ ] Administrators can see the camp's total space and power requirements
- [ ] Administrators can scan census, power, and shelter rollups from a sticky index without scrolling through every table
- [ ] Vehicle passes can be tracked against camp allocation
- [x] API reads and writes of vehicle passes and shelters are kept per event, and a camp year that two events share is refused rather than mixed (ADR-132, playa-0i3qp.11.3.9)
- [x] A shelter's RV add-on fee stays in the shelter's event or annual year: admin transfer (portal and `/api/v1`) moves an owner-paid add-on only within that scope, an amperage edit re-tiers the RV payer in that scope, and a missing RV tier aborts both with a message naming the tier (ADR-132, playa-0i3qp.11.3.17)
- [ ] Administrators can distinguish members who need a vehicle pass, have one, or do not need one
- [x] Admin ticket and vehicle-pass tracking (portal pages and `/api/v1`) reads and writes one event at a time; two events in the same year never mix, an edit never creates a participation, and the ticket gap counts confirmed attendees only (ADR-132, playa-0i3qp.11.3.7 / 11.2.9)
- [ ] Camps can maintain a shared packing list with member claims
- [ ] Members can mark packing items as camp-provided (`camp has`) without implying personal ownership
- [ ] Members can keep a personal note on an item without changing the shared item description
- [ ] New camps see the shared packing base on the member packing page, not an empty camp copy
- [ ] Camp-owned inventory can be tracked across years
- [ ] Camps can define named services and link shift types, inventory items, and tasks to them
- [x] Members can cancel their own in-house fleet rental before checkout (PLA-1232)
- [x] A member cannot reserve an in-house fleet bike for a camp year that has become an event through the annual path (portal `/api/member/bikes`, `/api/v1` `/members/me/bikes`): those rentals would show inside the event without its checks. Years with no event still work (playa-0i3qp.11.39)
- [x] Once an event is archived, members can no longer change its shelters or bike rentals: joining, inviting, responding, leaving, editing or deleting a shelter and cancelling a rental are all refused, checked inside the write's transaction so an archive cannot slip in between (ADR-132, playa-0i3qp.11.2.33)
- [x] A member can edit or delete only a shelter in the request's scope (the selected event, or the configured year's event-less rows). A shelter of another event, or a legacy row with no event and no year, is "not found" before ownership is checked, so its existence is not leaked; the portal REST route and the member Server Actions agree (ADR-132, playa-0i3qp.11.29)
- [x] Admins cannot change an archived event's shelters either: approving, removing or assigning members, placing or clearing a shelter on the map, editing it and deleting it are refused inside the write's transaction (ADR-132, playa-0i3qp.11.2.33)
- [x] Kitchen and shopping writes refuse an archived event inside the write's transaction: menu items, ingredients, daily notes and shopping items. The inventory page's conversion of a purchased, unlinked shopping item stays allowed as stock reconciliation (ADR-132, playa-0i3qp.11.2.40)
- [x] When a menu write is refused (for example the event is archived and read-only, or the admin lacks permission), the kitchen menu builder and menu planning forms stay open and show the reason instead of closing as if the item saved; refused item and ingredient changes in the menu builder show it too (playa-0i3qp.11.20)
- [x] In-house fleet reservations, checkouts and rental status changes refuse an archived event inside the write's transaction, in the portal and on `/api/v1`; marking a rental paid and returning a bike stay allowed. An event reservation needs a confirmed, attending participation, and portal and API checkout share one set of preconditions (ADR-132, playa-0i3qp.11.2.49)
- [x] `/api/v1` in-house fleet bikes take an explicit `eventId` (ADR-132, playa-0i3qp.11.3.10). The member status and reserve, the admin rentals list, assign and interest all accept `eventId` or `year`. A year-only request works only when exactly one event matches; several matches return 409 `EVENT_REQUIRED`, and a year that disagrees with the event returns 400. The admin rentals list has no default scope and returns 400 without one. Two events in the same year keep their rentals apart. Assign is admin-only on both the annual and event paths (playa-0i3qp.11.65); a member takes a bike through `POST /members/me/bikes`. An event assign otherwise works like the annual one: it moves the member's reservation in that event to checked out, or creates a checked-out rental on the event when the member takes part. It skips the waiver and deposit checks, and refuses with `BIKE_NOT_AVAILABLE`, `ACTIVE_RENTAL_EXISTS`, `NOT_TAKING_PART` or `EVENT_WINDOW_REQUIRED`. Draft events are admin-only on these member-facing routes: for anyone else a draft is 404 and `EVENT_REQUIRED` lists published events only (ADR-128)
- [x] The `/api/v1` shelter routes refuse an archived event too: shelter edits, member assignments and assignment status changes are checked inside the write's transaction, and every other shelter write route (create, join, leave, invite, respond, own shelter, join requests, payer requests) refuses it up front with `EVENT_READ_ONLY` (ADR-128/132, playa-0i3qp.11.2.34)
- [x] Vendor bike rentals can be switched on for one camp alone. A camp without them is refused, and never sees another camp's bikes or bookings (PLA-1180)
- [x] The vendor's bookable bikes are served with price, deposit, delivery fee, estimated total, and how many are ready (PLA-1180)
- [x] The vendor's rental agreement, waiver checkboxes and waiver version are served word for word, and a request is refused unless the member's acceptance of the agreement is asserted (PLA-1180)
- [ ] Members browse vendor bikes and tick every waiver box in a camp UI before a request is sent (waits on a UI: the Waffles swap, PLA-1189, or the portal)
- [x] Anyone with a profile in the camp, applicants included, can request a vendor bike for themselves. Nobody can request a bike or accept the waiver on someone else's behalf (PLA-1180)
- [x] A sold-out bike, or one no longer offered, is refused before the request reaches the vendor (PLA-1180)
- [x] A vendor bike request records a consent-audit row (waiver version, text hash, checkboxes) after the vendor accepts it, and a repeat request for the same member + bike within a short window is not sent to the vendor twice (PLA-1205)
- [x] Members see only their own vendor reservations. Camp administrators can see the whole camp's (PLA-1180)
- [x] Administrators can list members who want a bike for the active camp year but have no vendor reservation, leaving out members who declined the camp (PLA-1180)
- [x] When the vendor is down, the camp sees an explicit "unavailable" failure, not an empty list (PLA-1180)
- [x] Camp packing-layer writes live in shared domain code; administrators can list and upsert camp packing items over the versioned API by slug, and non-admins are refused (PLA-1204)
- [x] Administrators can read camp packing categories (including empty categories) and member usage counts through the versioned API (PLA-1360)
- [x] A member can read their camp-composed packing list and packing bins through the hosted MCP after picking a camp; a wrong camp is refused (PLA-1209)
- [x] The push queue drain sends Expo notifications for an org's registered device tokens, and members can register tokens without waiting on mobile cutover (PLA-1182)
- [x] A member's bike interest and camp travel details on their profile are saved to the selected event, and left alone when that event has camp logistics turned off; without an event they go to the camp-year row. Build-week and strike date presets come from the year shown, never today's date; the admin editor has no year yet, so it shows plain date pickers (ADR-132, playa-0i3qp.11.2.23)

## Account lifecycle

The auth app offers verified, explicitly confirmed global deletion across camps. Personal data and
login access are removed; financial attribution, signed agreements and historical camp records remain
on anonymized detached profiles. Owners and sole usable administrators must transfer responsibility;
pending cleanup rejects stale sessions and remains retryable outside the camp portal. See
[decision 045](../decisions/045-global-account-deletion.md) and [ADR-104](../../docs/decisions/104-global-self-service-account-deletion.md).

## Waffles packing import and organizer

Account-owned containers and placement reads/writes are exposed through the verified member v1
API. Reads compose the current camp layer; source placement years are retained. The importer uses
durable auth and item maps for canonical camp/personal slugs, includes empty bins across years and
records approved metadata/status conversions. The organizer keeps its existing workflow while
removing transport controls unsupported by containers. See [decision 044](../decisions/044-waffles-cutover-open-decisions.md)
and the [packing/storage import guide](../../docs/guides/waffles-packing-storage-import.md).
Live source reconciliation and application-path storage checks remain cutover gates.

## Related

- [Planned event operations](feature-event-operations.md) — approved target; existing annual behavior remains until migration and cutover
- [Anti-pattern: archive check outside the write transaction](../knowledge/anti-patterns/pre-transaction-archive-check.md)

- [Project Intent](project-intent.md)
- [Feature: Reporting and Audit](feature-reporting-and-audit.md)
- [Feature: Member Groups](feature-member-groups.md)
- [Feature: AI Agent Access](feature-ai-agent-access.md)
- [Feature: Public API and Embeds](feature-public-api-and-embeds.md)
- [Decision: Packing status includes camp_has](../decisions/016-packing-status-camp-has.md)
- [Decision: Packing item placements](../decisions/017-packing-item-placements.md)
- [Decision: Waffles cutover open decisions — bins become containers](../decisions/044-waffles-cutover-open-decisions.md)
- [Decision: Camp services are org-scoped](../decisions/021-camp-services.md)
- [Decision: Member packing notes live on packing_item_status](../decisions/022-packing-status-member-notes.md)
- [Decision: Per-camp integration config without credentials](../decisions/030-per-org-integration-config-without-credentials.md)
- [Decision: Build camp-scoped MCP packing and bins](../decisions/034-camp-scoped-mcp-packing-and-bins.md)
- [Decision: Waffles PlayaOS facade](../decisions/037-waffles-playaos-facade.md)
- [Decision: Expo push worker on the process-queue drain](../decisions/035-expo-push-worker.md)
- [Pattern: Org-Scoped Query](../knowledge/patterns/org-scoped-query.md)
- [Pattern: Org Integration Tenant Flag](../knowledge/patterns/org-integration-tenant-flag.md)
- Developer guide: [`docs/guides/mcp-packing-tools.md`](../../docs/guides/mcp-packing-tools.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-11-10 (playa-0i3qp.11.5.12 packing shelter filter reads the assignment in the request's event, so event-created shelters with no year filter the list); 2026-11-10 (playa-0i3qp.11.40 one fleet bike status writer for the portal and `/api/v1`; a checked-out bike cannot be set available); 2026-11-10 (playa-0i3qp.11.20 menu forms show a refused write's error and stay open); 2026-11-09 (playa-0i3qp.11.29 member shelter edit and delete scoped to the request); 2026-11-09 (playa-0i3qp.11.39 annual bike reservations refused for a year that became an event); 2026-11-09 (playa-0i3qp.11.2.49 bike reserve, checkout and rental status refuse an archived event inside their transaction); 2026-11-09 (playa-0i3qp.11.2.40 kitchen and shopping writes refuse an archived event inside their transaction); 2026-11-08 (playa-0i3qp.11.2.40 vehicle pass writes refuse an archived event inside their transaction); 2026-11-07 (playa-0i3qp.11.3.17 shelter RV add-on billed in the shelter's event or year; portal transfer shares the REST rule); 2026-11-07 (member profile bike interest and travel details per event); 2026-11-05 (tickets and vehicle passes are event-scoped in the admin portal and `/api/v1`); 2026-11-05 (playa-0i3qp.11.3.9 vehicle passes and shelters per event on the API); 2026-09-28 (PLA-1152 shelter contract preconditions surface as validation); 2026-09-16 (PLA-1182 Expo push worker); 2026-09-16 (PLA-1209 camp-scoped MCP packing + bins); 2026-09-16 (PLA-1205 vendor bike-rental consent-audit trail + short-window dedupe); 2026-09-15 (PLA-1232 in-house fleet rental cancel); 2026-09-14 (PLA-1204 camp packing-layer API + portal-data writes); 2026-09-13 (bike rentals: in-house fleet plus a per-camp switched-on vendor request flow); 2026-08-18 (portal packing uses the composed list; member notes on status)
- **Status**: Active (already implemented)
