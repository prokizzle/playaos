# Decision: Marketplace Scope and Visibility

## Context

Member-to-member exchange spans two audiences: campmates trading within a camp, and a broader
public gift layer. These have different privacy expectations.

## Decision

Listings carry an explicit **scope**. Camp-scoped, members-only listings are gated by a plan
feature and written under the member's RLS token so database policies bind the row to
`(user_id, org_id)` (ADR-047). Public listings key off the user claim only, with no org.
Cross-camp moderation is handled by a dedicated platform-staff role (ADR-048).

## Rationale

Writing under the member's own RLS token means the database enforces ownership rather than trusting
the application to set it correctly — the row cannot be attributed to someone else even if the
calling code is wrong.

Scope as an explicit column keeps the two audiences in one table with one query path, rather than
parallel implementations that drift.

## Alternatives Considered

A separate table per scope was not adopted. Application-enforced ownership without RLS was
rejected for the reason above.

## Outcomes

Moderation across camps required a role that deliberately crosses the tenant boundary, which is
otherwise forbidden — hence its own ADR.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Marketplace and Directory](../intent/feature-marketplace-and-directory.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- ADRs: [044](../../docs/decisions/044-marketplace-schema-and-fts.md), [047](../../docs/decisions/047-camp-scoped-marketplace.md), [048](../../docs/decisions/048-platform-staff-role.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
