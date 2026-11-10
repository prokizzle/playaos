# Feature: Shifts and Labor

## What

The work of running a camp — kitchen, build, strike, greeters, and so on — is broken into shifts
that members sign up for and commit to. Administrators schedule shifts, track coverage, run
check-in during the event, and take headcounts.

Camps also run meetings with RSVPs, and track tasks outside the shift structure.

Administrators can attach a shift type to a camp service so labor is grouped the
way the camp actually runs (Kitchen, Ice, Bike Fleet).

## Why

A camp only functions if the labor is actually covered, and coverage gaps discovered on-site are
expensive to fix — there is no one else to call in the desert.

Distributing the work also matters socially. Visible, self-service sign-up makes contribution
legible and reduces the resentment that builds when the same few people carry the camp.

## Acceptance Criteria

- Members see published own assignments, coworkers and history in camp-local date groups, including today's commitments.
- Camp portals can share schedule and signup presentation while retaining their own wording and supported signup rules.
- Canceled and queued signups do not consume occupied capacity. Canceling a queued signup cannot promote another member into an already-full shift.
- Admin removals and capacity increases backfill the existing queue oldest first; bulk deletion and signup mutations lock shift parents before signup rows.
- Shifts and participation writers share one lock order — organizations → profiles → member year → events → participations → shifts → signups — so a signup cannot deadlock with leaving, an organizer decision or a profile edit, or seat someone who has left (playa-0i3qp.5).
- Admins may over-assign past capacity, but never assign a member who is not a confirmed participant of the shift's event; capacity cannot be lowered below the seated signups; event shifts must fall inside the event's dates widened by its phases.
- A signup on the annual path (a camp year with no event) books only that year's event-less shifts. An event's shift reached through the year is refused as a validation error with no write, and the year is the one the caller's scope resolved, never a fresh active-year read. Member self-signup, group-leader signup, the member REST route and the `playaos_signup_shift` MCP tool share this rule (playa-0i3qp.11.27).
- A member who stops participating (cancelled, declined or not attending) loses only that event's shifts that have not started, in the event timezone; each waitlist promotes the next member who still participates.
- Self-service controls require the API-owned Pacific date/start-time window; event shifts use the event's timezone.
- Signup, waitlist and cancellation confirmations come from saved data; a failed confirmation read retries without repeating the mutation.
- Camp schedules follow the configured year and verified camp membership; unavailable configuration never opens an unscoped schedule.

- [x] Repeating a day copy skips shifts already present, reports copied and skipped counts, and preserves immediate member visibility without carrying over signups (PLA-1378).

- [ ] Administrators can define shifts and the coverage each requires
- [ ] Members can browse and sign up for available shifts
- [ ] Members can see the commitments they have made
- [ ] Administrators can see coverage gaps before the event
- [ ] For a selected event, administrators can review attendee-by-attendee shift eligibility and people without an active shift assignment, using dates from that event participation.
- [ ] Attendance can be checked in during the event
- [ ] Meetings can be scheduled with member RSVPs
- [ ] Shift types can be linked to a camp-defined service
- [x] Admin tasks list and create use the camp's active year (not the server clock); no active year surfaces an empty state / ValidationError (PLA-1150)
- [x] Task status is the fixed three-state model (`open`/`completed`/`cancelled`); the half-landed configurable-status plumbing (a `task_statuses`-style table that was never migrated) was retired, and the contract rejects any destination outside the built-in set with a `ContractError` (PLA-1283; supersedes the custom-slug handling of PLA-1151)

Canonical event member shifts are scoped to the selected published event and the authenticated profile's participation. Availability, commitments, signup, cancellation, dates and timezone follow that event; an unselected event never falls back to an active calendar year. Travel dates are optional so general nonprofit events do not require camp-specific onboarding.

Canonical event member shifts are scoped to the selected published event and the authenticated profile's participation. Availability, commitments, signup, cancellation, dates and timezone follow that event; an unselected event never falls back to an active calendar year. Travel dates are optional so general nonprofit events do not require camp-specific onboarding.

Shift reads and writes in `/api/v1` take an event (ADR-132, playa-0i3qp.11.3.5). An event reads and writes only its own shifts; a year with no event reads that year's untagged shifts, so two same-year events never mix. The plain shift lists stay org-wide when sent no scope; the planner, member schedules and publish use the configured camp year, never the clock, and answer 400 when none is configured. On an event-tagged shift, a member without a confirmed, attending participation gets 403 `NOT_PARTICIPANT`, and travel dates come from the participation. A shift never moves between events. A self-signup by shift id (REST, embed, mobile) applies the same event gates as the portal under the shift lock (playa-0i3qp.11.70): the event's shift scheduling must be on (else 403), and the participation's travel dates must exist when the event manages shelter and must cover the shift date (else 400). The embed signup and cancel routes also require an `active` membership (playa-0i3qp.11.71): embed auth admits pending and other non-active profiles, and those get 403 `FORBIDDEN` with no write.

- [x] Shift lists, planner, member view and mobile, date-keyed admin operations and publish accept `eventId` or `year`; ambiguous years return 409 `EVENT_REQUIRED` (playa-0i3qp.11.3.5).
- [ ] Portal batch `clear_day` / `copy_day` are scoped to the selected event (still org-wide).
- [x] The portal member API `GET`/`POST /api/member/shifts` (mobile) takes `?eventId=`, forwarded by portal middleware for Bearer requests too. An event lists only its own shifts and the member's signups on them, and eligibility needs a confirmed participation not answered "not attending", with its travel dates. No `eventId` uses the configured camp year: its single event, else its annual shifts, never the clock. Several published events in that year return 409 `EVENT_REQUIRED` with the candidates; an unknown, foreign or unpublished event returns 404. No configured year keeps `{ shifts: [] }` on GET and 422 "No active camp year" on POST (playa-0i3qp.11.2.25). `DELETE` is unchanged.

## Related

- [Planned event operations](feature-event-operations.md) — approved target; existing annual behavior remains until migration and cutover
- [Canonical event operations](../decisions/065-canonical-event-operations.md) — selected-event member routes and operations
- [Canonical event operations](../decisions/065-canonical-event-operations.md) — selected-event member routes and operations

- [Pattern: Shared UI kit](../knowledge/patterns/ui-kit-three-tier.md)
- [Pattern: Camp consumer isolation](../knowledge/patterns/camp-consumer-isolation.md)

- [Decision: Shared camp portal components](../decisions/058-shared-camp-portal-components.md)
- [Feature: BRC member shifts](../../apps/brc-pickleball-club/context/intent/feature-member-shifts.md)
- [Anti-pattern: Conflating self-signup and administrative assignment](../knowledge/anti-patterns/self-signup-via-admin-assignment.md)
- [Anti-pattern: Counting queued signups as capacity](../knowledge/anti-patterns/queued-signups-as-filled-slots.md)

- [Pattern: Domain logic in portal-data](../knowledge/patterns/domain-logic-in-portal-data.md)

- [Project Intent](project-intent.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)
- [Pattern: Realtime Updates](../knowledge/patterns/realtime-updates.md)
- [Decision: Camp services are org-scoped](../decisions/021-camp-services.md)
- [Decision: Retire the configurable task category/status plumbing](../decisions/039-retire-configurable-task-categories.md)

## Status
- **Status**: Active
- **Updated**: 2026-11-09 (portal member shifts API takes an event — playa-0i3qp.11.2.25)
- **Updated**: 2026-11-05 (shift reads and writes take an event; planner/publish with no configured year return 400, not 409 — playa-0i3qp.11.3.5)
- **Updated**: 2026-10-24 (shared member schedules, self-service controls and occupancy guards)
- **Updated**: 2026-10-13 (safe repeat copies with immediate portal publication)
- **Updated**: 2026-09-29 (configurable task-status plumbing retired; built-in three-state model enforced — PLA-1283); 2026-09-15 (admin tasks use getActiveYear — PLA-1150)

## Waffles cutover adapters (2026-10-07)

The admin API now exposes scoped planner operations, assignment/publish workflows, and eligibility snapshots for the Waffles facade. Assignment notifications run after commit; delivery failure does not cause a duplicate assignment retry. Publishing retains per-member calendar attachments. The member web view returns published assignments and coworker names. The Waffles mobile adapter keeps its existing active-member, attendance, capacity-rejection, and owned-cancellation rules through a separate self route; the embed waitlist contract remains separate. These adapters follow the global legacy-default backend switch; deploying them does not authorize the production database cutover.
