# Feature: AI Agent Access

## What

Members and administrators can reach camp data through an AI assistant — asking about their
shifts, dues, packing list, or the camp directory in conversation rather than by navigating the
portal.

Access is account-scoped: an assistant acting for a person sees exactly what that person could see.

## Why

People increasingly start tasks in an assistant rather than a web app, and camp questions are
overwhelmingly small lookups — when is my shift, what do I still owe, what am I bringing — that
are tedious to navigate to.

The hard constraint is that delegating to an assistant must not widen access. An assistant acting
for a member must not become a way to read the whole camp.

## Acceptance Criteria

- [ ] A member can query their own camp data through an assistant
- [ ] An assistant sees only what the authorising person could see
- [ ] Access is explicitly granted and can be revoked
- [ ] Administrative capability is not available through member-scoped access

## Related

- [Project Intent](project-intent.md)
- [Decision: MCP and Agent Access](../decisions/011-mcp-agent-access.md)
- [Decision: Authentication Provider](../decisions/004-authentication.md)
- [Decision: Burning Man Search and Embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Feature: Authentication and Access Control](feature-authentication.md)
- [Feature: Playa Reference Data](feature-playa-reference-data.md)
- Developer guide: [`docs/guides/mcp-packing-tools.md`](../../docs/guides/mcp-packing-tools.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-08-10 (MCP packing tools guide link)
- **Status**: Active (already implemented)
