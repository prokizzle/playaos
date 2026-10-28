# ADR 0013: Home briefing hierarchy

## Status
Accepted — 2026-10-11. Local implementation authorized by the Home plan continuation.

## Context
Home repeats an illustrated card for every task and resource, obscuring the next useful action.
Requirement rules remain unsettled; a new universal readiness score would imply unsupported policy.

## Decision
Keep the camp greeting and configured countdown. Promote the first known incomplete preparation
card to one illustrated next action. Keep other preparation cards compact, including unknown states.
Separate personal commitments and camp resources. Collapse completed preparation into an expandable
list with working destinations. Do not infer overall readiness from an empty or partially loaded list.

## Rationale
One visual priority reduces scrolling while keeping recovery and destinations accessible. Existing
camp artwork and stamped surfaces preserve character without repeating large images on every row.

## Alternatives
A new readiness percentage is deferred pending requirement policy. Hiding completed destinations
entirely would make previously submitted information harder to revisit.

## Outcomes
Validation is recorded in the Context Mesh changelog. Device visual verification remains separate.

## Related
- [Home plan](../plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)
- [Decision: Home briefing](../../context/decisions/011-home-briefing-hierarchy.md)
