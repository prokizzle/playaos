# Decision: Legacy Apple notification revocation

## Context
The Apple Developer notification endpoint was blank (owner confirmed 2026-10-21).
Legacy contains 13 Apple identities; PlayaOS contains none at the time of audit.
The importer provisions target accounts by email without copying Apple identities.
The legacy webhook wrote unsupported `deactivated` status and left durable sessions intact.

## Decision
Handle legacy Apple subjects in the legacy project, not by email matching across projects.
Verify Apple's signature, issuer and configured audience before finding an account.
Accept JSON notifications and retain form compatibility. Ban first, invoke a service-only
session deletion RPC requiring that ban, and set the matching legacy `profiles.id` to `inactive`.
Permit `inactive` as an account-level status independently of the current-year application decision;
retain every other application/profile status-pair check and the end-user privilege guard.
Attempt independent cleanup even after an error; return 500 for processing/key-service failures
and 400 for malformed or invalid signed notifications. Repeated cleanup is idempotent.
Do not apply PlayaOS global-account/API-key mutations to the legacy schema.

## Rationale
Apple subjects resolve within the identity store containing them. Auth bans do not themselves
remove durable sessions. Session deletion cascades to refresh tokens. Restricting the RPC to
service_role and requiring a current ban prevents browser callers deleting arbitrary sessions.
Stateless access JWTs can remain valid until expiry; ordinary profile authorization still applies.

## Alternatives
- Point at PlayaOS now: no matching Apple identities.
- Cross-store email matching: not proof of shared Apple authorization.
- Ban alone: leaves stored sessions and invalid profile status.
- Cross-project relay: unnecessary for the current identity inventory; revisit before sharing
  this Apple client across stores, not after enabling it there.

## Outcomes
Regression tests cover JSON/form bodies, status, retries and scoped cleanup. Real local PostgreSQL
checks cover grants, banned-user precondition, repeat delivery and refresh-token cascade.
A separate PostgreSQL regression fails with the original application/profile trigger and passes
with migration 00305, including approved/pending applicants and preserved invalid-transition rejection.
Production migration, Edge deployment, audience verification and an authorized Apple notification
acceptance are separate rollout gates. No real identity is revoked by tests.

## Related
- [Project Intent](../intent/project-intent.md)
- [Decision: Tech stack](001-tech-stack.md)
- [Feature: Auth & Access](../intent/feature-auth-access.md)
- [Decision: Auth & Access](002-auth-access.md)
- [Pattern: Supabase RLS vs Service Client](../knowledge/patterns/supabase-rls-vs-service-client.md)
- [Rollout](../../docs/runbooks/apple-notification-revocation.md)

## Status
- **Created**: 2026-10-21 (Phase: Build)
- **Status**: Accepted
- **Note**: PLA-1384; adapts PlayaOS ADR-114 to the legacy schema.
