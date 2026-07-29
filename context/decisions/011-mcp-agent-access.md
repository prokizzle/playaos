# Decision: MCP and Agent Access

## Context

AI assistants should reach camp data on a person's behalf without becoming a way to widen access
beyond what that person can already see.

## Decision

An MCP server exposes account-scoped tools, authorised as an OAuth resource server (ADR-055) with
Dynamic Client Registration and client-presence binding (ADR-058). Camp-admin tools are separately
org-scoped (ADR-057). Every request carries the authorising person's identity, and a token issued
for one camp is rejected against another.

## Rationale

An assistant is a delegate, not a new principal — so it inherits exactly the authorising person's
permissions and nothing more.

Client-presence binding exists to close a confused-deputy gap: without binding the token to the
client that obtained it, a token could be replayed by a different client. The org check is applied
on every path that can carry a token, including internally forwarded headers.

## Alternatives Considered

Anonymous or camp-wide agent access was rejected — it would let an assistant read data its user
could not.

## Outcomes

A live bypass was found and closed (PLA-964): a forwarded-header path reached the org context
without the confused-deputy guard that the bearer-token path applied.

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Decision: Authentication Provider](004-authentication.md)
- ADRs: [043](../../docs/decisions/043-public-mcp-transport.md), [055](../../docs/decisions/055-mcp-oauth-resource-server.md), [057](../../docs/decisions/057-mcp-oauth-slice2-camp-admin.md), [058](../../docs/decisions/058-mcp-oauth-dcr-client-presence-binding.md)

- [Anti-Pattern: Trusting Client-Supplied Identity](../knowledge/anti-patterns/trusting-client-supplied-identity.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
