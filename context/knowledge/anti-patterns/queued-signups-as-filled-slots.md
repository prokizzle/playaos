# Anti-pattern: Counting queued or canceled signups as occupied slots

## Problem
A raw signup array includes history and queue entries. Counting its length can
reject valid requests or misstate availability. Unconditionally promoting a
waitlisted member after cancellation is worse: canceling a queue entry did not
release a slot and must not put another member into an already-full shift.

## Use instead
Canonical occupancy excludes both canceled and waitlisted timestamps. Public
signup projections retain those fields; adapters may normalize legacy status
labels for presentation but cannot grant eligibility. Serialize cancellation and
signup on the camp-scoped shift row, recheck ownership, and promote the oldest
queue entry only after an occupying row was removed and capacity is available.
All reads and updates remain scoped to the camp and shift. Preserve the chosen
protocol's time and waitlist rules instead of inferring them in the browser.

## Related
- [Shifts and labor](../../intent/feature-shifts-and-labor.md)
- [Shared portal decision](../../decisions/058-shared-camp-portal-components.md)
- [UI-kit pattern](../patterns/ui-kit-three-tier.md)

## Status
- **Created**: 2026-10-24 (Phase: Learn)
- **Status**: Active
