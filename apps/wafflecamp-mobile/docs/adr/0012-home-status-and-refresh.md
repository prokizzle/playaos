# ADR 0012: Honest Home status and coordinated refresh

Date: 2026-10-11
Status: accepted

## Context
The Home audit found section errors presented as completion, missing balances shown as zero,
profile failures hiding all cards, a nonfunctional shift action and guessed countdown dates.
Home refreshed only one of its four data sources. Readiness shared the false document-success state.

## Decision
Add a shared availability check before presenting dashboard section status in Home/readiness.
Missing data, failed reads and unrecognized persisted failure metadata are unavailable, never
complete. Keep valid sections and static resources accessible independently. Do not change camp
requirements, gates, attendance eligibility or their denominators in this slice.

Refetch dashboard/profile together from the feed and dates/inbox from Home, await all settlements
and always release the refresh indicator. Label the aggregate timestamp as a preparation snapshot;
show date/inbox failures separately instead of implying that one timestamp covers the entire screen.
Use the configured upcoming Burn Week date only; missing dates do not generate a countdown.
Next-shift actions open Plan and the camp-info summary opens its relevant information surface.

## Rationale
Unknown is distinct from complete. Section-level recovery preserves useful information without
inventing success. Existing assets, theme, and navigation remain the visual foundation.

## Alternatives
Silently defaulting failures to zero creates false reassurance. Blocking all content on profile
availability discards valid sections and resources. Inventing a readiness policy while fixing errors
would change camp requirements without evidence. A complete layout/backend redesign follows later.

## Verification
Test independent dependency failures, partial sections, persisted metadata, absent balances,
working destinations, refresh settlement and countdown absence. Verify Home/readiness error UI,
full coverage gates, types, lint and local iOS export. Device acceptance remains separate.

## Related
- [Home plan](../plans/2026-10-11-member-home-purpose-and-dashboard-plan.md)
- [Home status decision](../../context/decisions/010-home-status-and-refresh.md)
