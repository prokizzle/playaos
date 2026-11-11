# Feature: Readiness and member home

## What
The member home summarizes camp participation, dues, shelter, shifts, and required actions. Onboarding asks for attendance, required signatures, and missing profile information; readiness shows remaining work.

## Why
Reduce missed preparation tasks and give members a useful starting point for camp planning.

## Acceptance Criteria
- [x] Attendance asks about the camp’s selected year; unavailable camp information prevents guessing a response target.
- [x] Home surfaces useful next actions and preparation progress.
- [x] Onboarding identifies attendance, unsigned required documents, and missing profile information.
- [x] In a year with several events and none picked, onboarding has no attendance step and does not ask for travel. It gates on required documents and org-level profile fields only, because attendance is answered per event under the picker. Profile-only edits save online and replay offline with no year or event. A travel or attendance save without an event is refused with a message to pick an event (playa-0i3qp.11.4.19).
- [x] Data-loading failures have a visible recovery or degraded-state treatment.

- [x] Failed preparation statuses are shown as unavailable rather than complete or a zero balance.
- [x] Useful resources remain accessible when personal information cannot load.
- [x] Home refresh updates its displayed information and provides recovery on failure.
- [x] Upcoming commitments open their relevant planning surface; unconfirmed dates are not invented.

- [x] Home emphasizes one next action, keeps resources compact, and lets members revisit completed tasks.

- [x] Home previews the next two upcoming camp dates, including today, and opens the full plan.

- [x] Member identity remains available independently of preparation information.

## Related
- [Decision: Dashboard API boundary](../decisions/013-dashboard-api-boundary.md)
- [Decision: Upcoming camp dates](../decisions/012-home-upcoming-camp-dates.md)
- [Pattern: Upcoming calendar dates](../knowledge/patterns/upcoming-calendar-dates.md)
- [Decision: Home briefing hierarchy](../decisions/011-home-briefing-hierarchy.md)
- [Decision: Home status and refresh](../decisions/010-home-status-and-refresh.md)
- [Proposed Home audit and plan](../../docs/plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)
- [Project Intent](project-intent.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Pattern: Query options and targeted invalidation](../knowledge/patterns/query-options-and-invalidation.md)
- [Pattern: Normalize server rows at the data boundary](../knowledge/patterns/row-mapping.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.
