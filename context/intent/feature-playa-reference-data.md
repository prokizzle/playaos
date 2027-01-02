# Feature: Playa Reference Data

## What
People can ask an AI assistant about official Burning Man camps, art, events and mutant vehicles, search by words, narrow events by type and playa-local time, and retrieve individual records and summary statistics. People can page through matching results and find art by category, program, tour participation or volunteer needs. Results disclose when the source was fetched and when it is stale. An unavailable source is reported explicitly.

The member portal retains camp-curated guides and first-timer resources. Imported event/art browsing and semantic similarity recommendations are retired.

## Why
Conversational discovery is useful without maintaining a second festival-guide app. Camp operations remain the product focus, while assistants can help people explore official public information.

## Acceptance Criteria
- [x] Assistants can search all four official resource types for an explicit supported year.
- [x] A question without a year uses the latest year Burning Man has published, and the answer says which year that is. An explicit year is never changed.
- [x] Assistants can retrieve an individual record and distinguish not-found from unavailable.
- [x] All matching records are reachable through pagination, with totals and a next page indicator.
- [x] Art can be narrowed by category, program, tours and volunteer needs; vehicles by tag.
- [x] Event filters use playa-local dates and hours.
- [x] Data age and stale results are disclosed; source failures do not become empty successful lists.
- [x] Contact PII is excluded from ordinary tool results.
- [x] Camp-owned calendars, guides, directory, marketplace and packing remain available.
- [x] Imported event/art browsing and semantic similarity are no longer advertised.

- [x] Directory and marketplace search remain usable when official reference information is unavailable.

## Related
- [Project Intent](project-intent.md)
- [Decision: Complete Burning Man API coverage](../decisions/045-burning-man-api-coverage.md)
- [Decision: On-demand Burning Man MCP cache](../decisions/044-burning-man-mcp-cache.md)
- [Pattern: Bounded on-demand external data](../knowledge/patterns/on-demand-external-data.md)
- [Decision: Historical mirror and embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Decision: Historical occurrences materialization](../decisions/036-bm-occurrences-materialization.md)
- [Feature: AI Agent Access](feature-ai-agent-access.md)

The public website no longer offers event/art catalogs. Assistants can still show events when camp or art names are unavailable, while clearly warning that name information and name-based matches may be incomplete.

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Updated**: 2027-01-02 (default year); 2026-10-22 (playa-sa6; playa-3lg)
- **Status**: Active — MCP discovery; background sync retired in production (playa-sa6).
