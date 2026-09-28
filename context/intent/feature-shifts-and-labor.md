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

- [ ] Administrators can define shifts and the coverage each requires
- [ ] Members can browse and sign up for available shifts
- [ ] Members can see the commitments they have made
- [ ] Administrators can see coverage gaps before the event
- [ ] Attendance can be checked in during the event
- [ ] Meetings can be scheduled with member RSVPs
- [ ] Shift types can be linked to a camp-defined service
- [x] Admin tasks list and create use the camp's active year (not the server clock); no active year surfaces an empty state / ValidationError (PLA-1150)
- [x] A task whose stored status is a configurable/custom slug can still change status: the contract treats an unknown source slug as edge-less (allow any already-validated destination) instead of throwing a `TypeError`, and refuses only transitions out of a terminal status (PLA-1151)

## Related

- [Project Intent](project-intent.md)
- [Feature: Membership Lifecycle](feature-membership-lifecycle.md)
- [Pattern: Camp Year Derivation](../knowledge/patterns/camp-year-derivation.md)
- [Anti-Pattern: Server Clock As Camp Year](../knowledge/anti-patterns/server-clock-as-camp-year.md)
- [Pattern: Realtime Updates](../knowledge/patterns/realtime-updates.md)
- [Decision: Camp services are org-scoped](../decisions/021-camp-services.md)

## Status
- **Updated**: 2026-09-28 (configurable task-status source slugs no longer TypeError — PLA-1151); 2026-09-15 (admin tasks use getActiveYear — PLA-1150)
