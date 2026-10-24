# Feature: BRC member shifts

## What
Members browse the club's published schedule for its active season, see their
own signup or queue status, and request signup or cancellation. The club keeps
its own contribution guidance and appearance.

## Why
Members need a reliable way to commit to club work without losing their place
in a queue or mistaking canceled requests for filled positions.

## Acceptance criteria
- Membership and the operating season are verified before showing club shifts.
- Only published club opportunities appear; missing configuration is unavailable rather than an unscoped schedule.
- Canceled and queued requests do not inflate occupied capacity, and unknown capacity is never described as unlimited.
- Signup and cancellation keep the club's supported waitlist behavior for all member roles.
- API rejections remain visible. Saved requests are reconciled without replaying writes when confirmation reads fail.

## Related
- [Shifts and labor](../../../../context/intent/feature-shifts-and-labor.md)
- [Shared portal decision](../../../../context/decisions/058-shared-camp-portal-components.md)
- [Consumer isolation](../../../../context/knowledge/patterns/camp-consumer-isolation.md)

## Status
- **Created**: 2026-10-24 (Phase: Build)
- **Status**: Active; authenticated rollout acceptance remains separately gated.

The org API exposes `configuredActiveCampYear` separately from its legacy
calendar-fallback `activeCampYear`. BRC shift reads require the explicit configured
value; null or an older API response without it disables the catalog and refresh
instead of selecting a calendar year.

The shift API supplies `selfSignupCapacity` from the same server policy used
by self-service signup and cancellation. BRC uses it for full/waitlist display;
an older response with null stored capacity remains unavailable rather than
guessing a default. A rejected or ambiguous write also locks repeat requests
until a fresh canonical read reconciles state, without claiming a saved receipt.
Unrelated same-member snapshots cannot unlock that retry.

Missing or older camp-year configuration renders an explicit unavailable
schedule on the member page and returns a retryable read result without exception
telemetry. Failed API requests still reach the error boundary rather than
masquerading as an empty published schedule.
