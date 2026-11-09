# Feature: Marketplace and Directory

## What

Member-to-member exchange and connection within a camp. Members can browse a directory of
campmates, and post and search listings — rides, gear, tickets, and goods.

Listings can be scoped to the camp's own members or opened more broadly, depending on the camp's
configuration.

Public browsing stays available through brief database-connection-pool saturation: a transient
pool rejection on a browse read is waited out rather than shown as a page error.

## Why

Camps already run these exchanges informally in group chats, where posts scroll away and the
person with a spare ticket never finds the person who needs one.

The directory serves the same connective purpose: a camp of several hundred contains people who
have never met, and putting names to faces before arrival makes the camp cohere faster.

## Acceptance Criteria

- Members can find campmates by names despite missing accents or small spelling mistakes, while short literal searches keep working. Search never reveals private contact information.

- [x] Members can choose their confirmed current shelter or camp shift category as directory filters.

- [x] Filtering campmates by shelter includes only confirmed shelter members.


- [x] Camp members can search real/playa names, filter attendance or location, and open shared
  campmate details without accessing private contact or administrative information.

- [x] The portal member API `GET /api/member/directory` (mobile) reads attendance for the request's
  event (`?eventId=`, forwarded by portal middleware for Bearer requests too): attending means a
  confirmed participation answered "attending". No `eventId` uses the configured camp year's single
  event, else that year's `member_camp_years` rows, never the server clock. Admin team labels use the
  scope's camp year; years attended stay the annual history. Several published events in the year
  return 409 `EVENT_REQUIRED`; an unknown or foreign event returns 404. With no configured year,
  members are still listed and nobody is marked attending (playa-0i3qp.11.2.25).

- [ ] Members can browse a directory of their campmates
- [ ] Members can post listings visible to their camp
- [ ] Members can search and filter listings
- [ ] Listing visibility respects camp boundaries
- [ ] Members control what appears in their own directory entry
- [x] Public browsing survives a brief database pool rejection instead of erroring (PLAYA-OS-15)

## Related

- [Decision: Consistent member-name search](../decisions/063-consistent-member-name-search.md)
- [Pattern: Member-name search](../knowledge/patterns/member-name-search.md)

- [Decision: Member-safe mobile directory](../decisions/047-mobile-directory.md)

- [Project Intent](project-intent.md)
- [Decision: Marketplace Scope and Visibility](../decisions/009-marketplace-scope.md)
- [Feature: Multi-Tenancy and Org Context](feature-multi-tenancy.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Anti-pattern: Retry guard tested against an error shape production never raises](../knowledge/anti-patterns/synthetic-error-fixture-hides-broken-retry.md)

## Club directory privacy

BRC campmate browsing shows only directory-safe identity and consented social
information. A missing entry differs from a denied or unavailable read; browsing
never requires another member's private profile or financial records. See
[BRC member intent](../../apps/brc-pickleball-club/context/intent/feature-member-portal.md)
and [BRC identity decision](../decisions/047-brc-api-identity.md).

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-11-09 (member directory API reads the request's event — playa-0i3qp.11.2.25)
- **Updated**: 2026-09-25 (PLAYA-OS-15 — pool-rejection resilience on public browse)
- **Status**: Active (already implemented)
