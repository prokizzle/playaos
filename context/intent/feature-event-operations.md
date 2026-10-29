# Feature: Events across an enduring organization

## What

A camp remains one organization when it participates at Burning Man, Love Burn and Burning Flipside. A nonprofit remains one organization when it runs several community events. Each event has its own dates, people, preparation, dues, shifts and logistics; the organization's people and history persist across them.

Organizers select an event explicitly, see its preparation and coverage gaps, and configure the workflows it needs. Members and volunteers register, prepare and contribute to the chosen event without accidentally changing another event. Different events may overlap or span New Year.

## Why

A calendar year does not identify an activity. Making organizers create another organization or rebuild rosters for every activity fragments their team and makes event finances and readiness unreliable. Shared event operations support both camps and nonprofits while preserving festival-specific expertise.

## Acceptance criteria

- One camp can operate at three festivals in the same year with independent participation and operations.
- One nonprofit can run two overlapping events and create a third without database edits.
- A person can participate in multiple events with separate approval, preparation and attendance.
- Event registration never changes organization administrative permissions or another event's state.
- Event-scoped records and reports identify the correct event explicitly; a year-only ambiguous request fails clearly.
- Organization assets and people remain available across events without copying private records into another organization.
- Festival-specific capabilities are optional per event and do not impose playa questions on a general nonprofit.
- Historical financial and signed-document evidence survives the transition without fabricated records.
- A fictional demonstration uses the same working event behavior as camps, with repeatable setup/reset and no external side effects.

## Implementation boundary

The source now includes event/phase records, configuration validation, canonical event participation and optional typed camp logistics. Event management UI, registration writes, historical backfill and consumer cutover remain pending; existing camp workflows are unchanged. This is not a deployed multi-event product yet.

## Related

- [Project intent](project-intent.md)
- [Multi-tenancy](feature-multi-tenancy.md)
- [Membership lifecycle](feature-membership-lifecycle.md)
- [Shifts and labor](feature-shifts-and-labor.md)
- [Dues and payments](feature-dues-and-payments.md)
- [Camp logistics](feature-camp-logistics.md)
- [Decision: canonical event operations](../decisions/065-canonical-event-operations.md)

## Status

- **Created**: 2026-10-28 (Phase: Intent)
- **Status**: Active intent; initial schema expansion implemented in source
- **Note**: This describes the approved target, not currently deployed capabilities. Beads `playa-0i3qp` tracks delivery.
