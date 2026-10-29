# Canonical event operations demonstration

**Date**: 2026-10-28
**State**: Implementation specification; not shipped.
**Source of work tracking**: Beads `playa-0i3qp`; this is a behavioral specification, not a task checklist.

## Scenario and data

Use fictional Harbor Community Collective (nonprofit operations) and fictional Camp Ember (camp operations). Festival names reflect owner-provided use cases, not affiliations. All dates and people are synthetic. An anchor date supplied to the seed selects a future scenario year; it never identifies records or substitutes for event UUIDs. Nonprofit events use `America/New_York`, camp events use an explicitly configured timezone for each fixture.

Harbor has Community Arts Weekend (event A) and Neighborhood Volunteer Day (event B) in the same year. A runs on anchor +30 through +32 local days, B on +31 through +31. Planning overlaps and their dates overlap. A separate boundary fixture spans December 31–January 2 and verifies event identity across New Year; it need not appear in the pitch.

Camp Ember has distinct Burning Man, Love Burn and Burning Flipside events in that scenario year. Dates are fixture values, not representations of actual festival schedules. One org profile belongs to all three, with different attendance, dues obligations and preparation records. Templates/people remain org-owned. Event module overrides demonstrate a camp tailoring operations per festival.

## Personas

Presenter organizer is an authenticated org administrator. Presenter volunteer is an authenticated tenant-local profile, with no admin grant and initially no participation in A. Use separate browser profiles/sessions; switching persona is real sign-in/session isolation, never an unguarded impersonation button. Credentials are private and not stored in source, documentation or logs. A public self-guided sandbox is not required.

## Deterministic nonprofit baseline

| Measure | Event A | Event B |
|---|---|---|
| Confirmed participants | 10 | 6 |
| Required orientation complete | 7 of 10 | 4 of 6 |
| Required orientation missing | 3 | 2 |
| Published shift seats | 4 | 3 |
| Occupied seats | 3 | 2 |
| Open seats | 1 | 1 |

Event A has a required self-confirmed orientation acknowledgment and an optional informational item. Three confirmed participants lack orientation. The presenter volunteer already participates in B and has completed B orientation; their B completion is included in its four. Both events use open registration; separate negative fixtures cover approval/invite-only modes. A's last shift seat occurs in its operational envelope, is in the future, and has no conflicting presenter booking.

Readiness means all required preparation items are complete. Shift coverage is a separate metric unless a shift requirement is explicitly configured. Orientation is not described as a legal waiver. Counters are live queries, not seeded UI constants.

## Routes and five-minute presenter path

1. `/admin/events`: show both nonprofit events and explicitly selected dates. Open `/admin/events/{eventId}` for A; explain its missing preparation and single open shift seat. Switch to B and back; the URL and counts retain distinct event context.
2. In the volunteer session, `/member/events/{eventId}` for A shows public description, dates/timezone and a Register action. Register through a validated server/domain action. A becomes 11 confirmed, 7 ready, 4 missing orientation. B stays unchanged.
3. `/member/events/{eventId}/prepare`: read and acknowledge orientation. Persist actor/time and requirement version. A becomes 11 confirmed, 8 ready, 3 missing. Reload proves persistence.
4. `/member/events/{eventId}/shifts`: take the final seat. A becomes 4 of 4 occupied, 0 open. Repeat submission does not add another seat. B stays unchanged.
5. Back in organizer A overview, navigation/revalidation or explicit refresh shows those exact values and matching roster/coverage drilldowns. No realtime socket is required.
6. Optionally switch org to Camp Ember and show its three festivals. The same person has independent event details; public festival context never merges the camp's roster with another camp.

Organizer event forms at `/admin/events/new` and `/admin/events/{eventId}/edit` create/configure/publish a third event, a preparation requirement and a shift without SQL. New empty-event screens explain the next action. Context is explicit on exports, forms and destructive confirmations. Use existing portal layouts/components with event-aware onboarding rather than a separate demo app.

## Required transitions and negative behavior

- Draft is admin-only; published events expose only allowed fields, archived events refuse participant mutations.
- A registration's cancellation releases that person's active shift seats transactionally and leaves B intact. Re-registration reuses participation identity but rechecks open window/capacity; readiness follows stored requirement/version evidence, not assumptions.
- Only confirmed participants can sign up for shifts. Concurrent attempts for the final seat yield one success; repeated requests are idempotent. Capacity cannot be reduced below active occupancy.
- Cross-org event/profile references and other-person participation edits fail in application and runtime RLS paths. Volunteer role never gains org administration through registration.
- Direct URLs to disabled modules are guarded. General nonprofit forms do not require camp tickets, shelters, shirt size or travel unless an explicit event requirement asks for them.
- Historical signed documents/refunds are not created/deleted by demo actions. Synthetic obligation records may illustrate event finance attribution; live payment collection is unavailable.
- Desktop, narrow mobile, keyboard navigation, accessible validation, loading states and failures are part of the working paths.

## Reset and hosted environment

Use dedicated demo database/auth and deployments configured to the same demo Supabase project. Validate cookie domain, base/app URLs, callback allowlist, deep links and org routing. Live outbound email/SMS/payment dispatch is disabled at server/worker boundary, including queued jobs.

Seed/reset manifests own exact synthetic org/event/profile IDs. Repeated setup repairs interrupted fixture creation without adopting unrelated identities. Reset requires an environment marker and exact owned tenant identity, serializes against demo writes, restores the baseline counts, and preserves presenter auth identities. Never reset the whole DB, delete unrelated users, reuse the reviewer demo account, or modify actual camp records.

Release evidence is the five-minute deployed story completed twice after reset, with persisted counts and independent camp/regional events. Run authenticated E2E explicitly (nightly CI is not a PR gate), affected unit/type/lint/build checks and isolated runtime RLS. Historical backfill reconciliation and affected public consumer cutover are required even though the pitch focuses on registrations/preparation/staffing.

## Related

- [ADR-128](../decisions/128-canonical-organization-events-and-participation.md)
- [Migration inventory](canonical-event-migration-inventory.md)
- [Event operations intent](../../context/intent/feature-event-operations.md)
- [Decision index](../../context/decisions/065-canonical-event-operations.md)
