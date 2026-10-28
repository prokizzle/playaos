# ADR 0014: Upcoming camp dates on Home

## Status
Accepted — 2026-10-11. Authorized continuation of the member Home plan.

## Context
Home shows a configured Burn countdown but omits other relevant camp dates. The dates API provides
visible date-only events; it does not provide authoritative camp phase boundaries or event end dates.

## Decision
Use the existing important-dates query to show at most two visible events on or after the member's
local calendar day. Validate calendar dates, order chronologically with stable title/id tie breakers,
and format at local noon to avoid UTC date shifts. Keep the personal shift first in Coming up. Each
camp-date row opens Plan through the member shell, with the existing route fallback outside the shell.
Keep cached dates visible with the existing refresh-error notice. Do not infer at-camp/off-season
phases, invent dates, or treat an empty list as overall readiness.

## Rationale
A bounded briefing covers real milestones without duplicating the full calendar. Calendar-day
comparison includes today's events and avoids changing the server-selected camp year.

## Alternatives Considered
Showing all dates duplicates Plan. Inferring a phase from event names or a single Burn start date
would require unsupported end boundaries and camp policy.

## Outcomes
Local verification is recorded in the Context Mesh changelog. Device layout verification remains separate.

## Related
- [Home plan](../plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)
- [Decision: Upcoming camp dates](../../context/decisions/012-home-upcoming-camp-dates.md)
