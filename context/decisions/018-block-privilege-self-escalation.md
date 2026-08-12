# Decision: Block Privilege Self-Escalation on Profiles

## Context

RLS on `profiles` limits which row a member may update, not which columns. With
publishable-key PostgREST access, a member could set `role` / `admin_roles` /
`is_developer` / `status` on their own row and become an admin immediately.

## Decision

A `BEFORE UPDATE` trigger rejects privilege-column changes for `authenticated`
and `anon` sessions; column-level `REVOKE` is a second, non-durable layer.
Legitimate privilege writes go through `dbAdmin` / `service_role` (ADR-075).

## Rationale

`WITH CHECK` cannot see `OLD`. Column grants alone are undone by blanket
`GRANT UPDATE`. The trigger cannot be granted around.

## Alternatives Considered

RLS-only predicates, REVOKE-only, and app-layer checks were rejected — none close
the PostgREST path durably.

## Outcomes

Migration `20260811200000_pla1058_block_privilege_self_escalation.sql` + runtime
RLS suite `rls-privilege-escalation.integration.test.ts`.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: Authentication and Access Control](../intent/feature-authentication.md)
- [Feature: Multi-Tenancy and Org Context](../intent/feature-multi-tenancy.md)
- [Decision: Browser-Reachable RLS Keys on `sub`](015-browser-session-rls.md)
- ADR: [docs/decisions/075-block-privilege-self-escalation.md](../../docs/decisions/075-block-privilege-self-escalation.md)
- Linear: [PLA-1058](https://linear.app/feelingmindful/issue/PLA-1058)
