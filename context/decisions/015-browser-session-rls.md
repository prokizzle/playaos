# Decision: Browser-Reachable RLS Keys on `sub`

## Context

Postgres Realtime subscriptions from the browser were silently delivering nothing. Policies on
subscribed tables gated SELECT on `current_org_id()`, which reads the `org_id` JWT claim. Session
tokens for direct camp-portal login never carry that claim — org is resolved from the request host
instead (ADR-020, ADR-024) — so those policies were deny-all for the one path where the browser's
own token reaches RLS.

## Decision

RLS policies reachable from the browser must key on claims the session token actually carries —
principally `sub` via `public.current_supabase_user_id()` — not on `current_org_id()` alone
(ADR-061). Application code and `dbRls` continue to pass an explicit `org_id` when constructing
tokens for server-side RLS transactions.

## Rationale

A policy keyed on a missing claim is not "org-wide visibility"; it matches nothing. Server pages
using `dbAdmin` and `dbRls` with injected claims masked the bug until Realtime published the
tables. Keying browser-reachable SELECT on membership via `sub` restores Realtime without putting
a false single-org claim on multi-camp session tokens.

## Alternatives Considered

Injecting `org_id` into every session token was rejected: a Supabase user can hold one profile per
org, so there is no single correct org claim for a shared cookie. Relying only on application
filters without fixing Realtime policies left live updates broken.

## Outcomes

Realtime SELECT policies were corrected (PLA-977/978). Runtime RLS tests (`pnpm test:rls`) and a
pre-push hook guard this class of defect; they are not in CI because runners lack Docker.

## Related

- [Decision: RLS is Audited from a Database Snapshot](./024-rls-snapshot-audit.md)

- [Project Intent](../intent/project-intent.md)
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Decision: SELECT-only write REVOKEs](./019-select-only-write-revokes.md)
- [Decision: Multi-Tenancy Model](003-multi-tenancy-model.md)
- [Pattern: RLS Dual Client](../knowledge/patterns/rls-dual-client.md)
- [Pattern: Realtime Updates](../knowledge/patterns/realtime-updates.md)
- [Anti-Pattern: RLS Keyed on Missing Claim](../knowledge/anti-patterns/rls-keyed-on-missing-claim.md)
- [Decision: Block Privilege Self-Escalation on Profiles](018-block-privilege-self-escalation.md)
- ADR: [061](../../docs/decisions/061-rls-for-browser-sessions-must-key-on-sub.md)
- ADR: [075](../../docs/decisions/075-block-privilege-self-escalation.md)

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation
