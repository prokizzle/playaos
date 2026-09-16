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

Public MCP requires an account (ADR-062). The published MCP package was split for SDK v2
(ADR-068) with optional peer types (ADR-066).

## Related

- [Project Intent](../intent/project-intent.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Feature: Camp Logistics](../intent/feature-camp-logistics.md)
- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Decision: Authentication Provider](004-authentication.md)
- [Decision: Burning Man Search and Embeddings](014-bm-search-and-embeddings.md)
- [Decision: Packing status includes camp_has](016-packing-status-camp-has.md)
- [Decision: Packing item placements](017-packing-item-placements.md)
- [Decision: Build camp-scoped MCP packing and bins](034-camp-scoped-mcp-packing-and-bins.md)
- ADRs: [043](../../docs/decisions/043-public-mcp-transport.md), [055](../../docs/decisions/055-mcp-oauth-resource-server.md), [057](../../docs/decisions/057-mcp-oauth-slice2-camp-admin.md), [058](../../docs/decisions/058-mcp-oauth-dcr-client-presence-binding.md), [062](../../docs/decisions/062-account-required-public-mcp.md), [066](../../docs/decisions/066-mcp-optional-sdk-peer-for-published-types.md), [068](../../docs/decisions/068-mcp-sdk-v2-package-split.md), [073](../../docs/decisions/073-packing-status-camp-has.md), [074](../../docs/decisions/074-packing-item-placements.md), [092](../../docs/decisions/092-camp-scoped-mcp-packing-and-bins.md)

- [Anti-Pattern: Trusting Client-Supplied Identity](../knowledge/anti-patterns/trusting-client-supplied-identity.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-11 (link packing placements / ADR-074)
- **Status**: Accepted
- **Note**: Documented from existing implementation.
