# Feature: Marketplace and Directory

## What

Member-to-member exchange and connection within a camp. Members can browse a directory of
campmates, and post and search listings — rides, gear, tickets, and goods.

Listings can be scoped to the camp's own members or opened more broadly, depending on the camp's
configuration.

## Why

Camps already run these exchanges informally in group chats, where posts scroll away and the
person with a spare ticket never finds the person who needs one.

The directory serves the same connective purpose: a camp of several hundred contains people who
have never met, and putting names to faces before arrival makes the camp cohere faster.

## Acceptance Criteria

- [ ] Members can browse a directory of their campmates
- [ ] Members can post listings visible to their camp
- [ ] Members can search and filter listings
- [ ] Listing visibility respects camp boundaries
- [ ] Members control what appears in their own directory entry

## Related

- [Project Intent](project-intent.md)
- [Decision: Marketplace Scope and Visibility](../decisions/009-marketplace-scope.md)
- [Feature: Multi-Tenancy and Org Context](feature-multi-tenancy.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Active (already implemented)
