# Anti-pattern: Fabricated application answers

## Problem

A narrower camp form fills supposedly required shared fields with placeholder
birthdays, affirmative consent or negative availability that it never collected.
This turns missing information into false personal or agreement evidence.

## Correction

Check the public API schema rather than assuming the shared wizard's requirements
apply to every consumer. Omit uncollected values and explicitly persist unknown
consent as null. Preserve the original collected answers in typed structured
custom fields, with truthful native projections only. Keep strict acknowledgement
validation on interfaces that actually ask the questions.

Receipt replays must compare validated answers and never infer ownership merely
from an email conflict. See [ADR-123](../../../docs/decisions/123-brc-application-receipts-and-reconciliation.md).

## Related
- [Consumer isolation](../patterns/camp-consumer-isolation.md)
- [Receipt decision](../../decisions/059-public-application-receipts.md)
- [Membership lifecycle](../../intent/feature-membership-lifecycle.md)
- [BRC public applications](../../../apps/brc-pickleball-club/context/intent/feature-public-applications.md)

## Status
- **Created**: 2026-10-25
- **Status**: Active
