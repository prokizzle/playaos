# Decision: Member Groups and Leader Authority

## Context

Camps join as households, RVs, and crews. One person in each unit already coordinates informally
and holds the information the camp needs. Letting them enter it directly risks creating a privilege
escalation path if scoped carelessly.

## Decision

Group leadership is resolved **relationally** — by querying whether the actor leads a group the
target is an active member of — never from a stored pointer that can go stale (PLA-969).

Leader authority is bounded by a **server-side field allowlist** that *rejects* out-of-allowlist
fields rather than silently dropping them. Identity and authorization fields (`role`, `status`,
`email`, `supabaseUserId`, `orgId`, `id`) are explicitly forbidden.

Leader ingest reuses the existing invite flow: adding a member creates their profile and sends an
invitation to claim the account.

## Rationale

Rejecting unknown fields rather than ignoring them means a caller can never quietly believe it
changed something it did not — the failure is loud and testable. Silent dropping would make a
future bug indistinguishable from correct behaviour.

Resolving leadership relationally closes the window where a cached pointer outlives the
relationship it describes. Excluding identity fields is what keeps the feature from becoming a way
to grant yourself admin.

The allowlist lives in the domain layer, not the form handler, so every surface inherits it.

## Alternatives Considered

Giving leaders general edit rights over their members' profiles was rejected as too broad. A
denylist was rejected in favour of an allowlist: a denylist fails open when new columns are added.

## Outcomes

Two defects found in review and fixed before merge, both instructive: camp-year edits silently
no-oped for members who had no camp-year row yet (fixed by upserting), and an unchecked checkbox
could never clear a flag because browsers omit unchecked boxes entirely.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Member Groups](../intent/feature-member-groups.md)
- [Pattern: Field Allowlist Authorization](../knowledge/patterns/field-allowlist-authorization.md)
- [Anti-Pattern: Silent Partial Write](../knowledge/anti-patterns/silent-partial-write.md)
- ADR: [059](../../docs/decisions/059-camp-member-groups-group-leaders.md)

- [Pattern: Upsert Across Feature Seams](../knowledge/patterns/upsert-across-feature-seams.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
