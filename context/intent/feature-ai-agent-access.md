# Feature: AI Agent Access

## What

Members and administrators can reach camp data through an AI assistant — asking about their
shifts, dues, packing list, or the camp directory in conversation rather than by navigating the
portal.

Access is account-scoped: an assistant acting for a person sees exactly what that person could see.

Packing tools let the assistant read the composed list and set item status, including **camp has**
(camp provides the item) alongside have / need / nope / packed. Assistants can also manage
**containers** (bags/totes), place or move items into them, and list packed vs unpacked items.
For a specific camp, assistants can read the camp-composed packing list and packing bins after
the member picks a camp (`orgSlug` from `playaos_my_camps`).

When a camp runs more than one event in a year, assistants name the event they mean. A camp year
still works when it has a single event; when it has several, the assistant is told which events
exist and asked to choose one.

Official Burning Man camp, art and event discovery remains available to assistants, with explicit data age and source failures. Semantic similarity recommendations are retired.

Assistants can explore all four official Burning Man resource types, retrieve individual records, and page through filtered results without losing access to their camp directory or marketplace.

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
- [ ] An assistant can set packing item status including camp-provided (`camp has`)
- [ ] An assistant can CRUD packing containers and place/unpack items by list slug
- [x] An assistant can read a camp-composed packing list and packing bins for a camp the person belongs to; a wrong camp is refused (PLA-1209)
- [x] A brief database pool rejection does not read as a failed authorization (PLAYA-OS-15)
- [x] An assistant can name one event when a camp runs several in a year; a year that matches several events is refused with the candidate events rather than mixed or guessed, and no tool picks an event from today's date (playa-0i3qp.11.3.13, ADR-132)

- [x] Assistant onboarding distinguishes personal account access from camp integrations and provides consistent hosted-connector instructions and freshly generated personal-key prompts (PLA-1323).

## Related

- [Decision: On-demand Burning Man MCP cache](../decisions/044-burning-man-mcp-cache.md)

- [Decision: Generated Developer Documentation](../decisions/039-generated-developer-documentation.md)
- [Decision: First-party Developer Documentation](../decisions/041-first-party-developer-documentation.md)

- [Project Intent](project-intent.md)
- [Decision: Complete Burning Man API coverage](../decisions/045-burning-man-api-coverage.md)
- [Decision: MCP and Agent Access](../decisions/011-mcp-agent-access.md)
- [Decision: Event scope on published contracts](../decisions/067-event-scope-on-published-contracts.md)
- [Decision: Packing status includes camp_has](../decisions/016-packing-status-camp-has.md)
- [Decision: Packing item placements](../decisions/017-packing-item-placements.md)
- [Decision: Build camp-scoped MCP packing and bins](../decisions/034-camp-scoped-mcp-packing-and-bins.md)
- [Decision: Authentication Provider](../decisions/004-authentication.md)
- [Decision: Burning Man Search and Embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Feature: Authentication and Access Control](feature-authentication.md)
- [Feature: Camp Logistics](feature-camp-logistics.md)
- [Feature: Playa Reference Data](feature-playa-reference-data.md)
- [Anti-pattern: Retry guard tested against an error shape production never raises](../knowledge/anti-patterns/synthetic-error-fixture-hides-broken-retry.md)
- Developer guide: [`docs/guides/mcp-packing-tools.md`](../../docs/guides/mcp-packing-tools.md)

## Status
- **Created**: 2026-07-29 (Phase: Intent)
- **Updated**: 2026-11-05 (playa-0i3qp.11.3.13 — event-aware MCP tools); 2026-09-25 (PLAYA-OS-15 — pool-rejection resilience on the assistant auth path); 2026-09-16 (PLA-1209 camp-scoped MCP packing list + bins); 2026-08-11 (packing containers + placement via MCP/API — ADR-074)
- **Status**: Active (already implemented)
