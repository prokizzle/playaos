# Feature: Playa Reference Data

## What
People can ask an AI assistant about official Burning Man camps, art and events, search by words, narrow events by type and playa-local time, and retrieve full records and summary statistics. Results disclose when the source was fetched and when it is stale. An unavailable source is reported explicitly.

The member portal retains camp-curated guides and first-timer resources. Imported event/art browsing and semantic similarity recommendations are retired.

## Why
Conversational discovery is useful without maintaining a second festival-guide app. Camp operations remain the product focus, while assistants can help people explore official public information.

## Acceptance Criteria
- [x] Assistants can search official camps, art and events for an explicit year.
- [x] Event filters use playa-local dates and hours.
- [x] Data age and stale results are disclosed; source failures do not become empty successful lists.
- [x] Contact PII is excluded from ordinary tool results.
- [x] Camp-owned calendars, guides, directory, marketplace and packing remain available.
- [x] Imported event/art browsing and semantic similarity are no longer advertised.

- [x] Directory and marketplace search remain usable when official reference information is unavailable.

## Related
- [Project Intent](project-intent.md)
- [Decision: On-demand Burning Man MCP cache](../decisions/044-burning-man-mcp-cache.md)
- [Pattern: Bounded on-demand external data](../knowledge/patterns/on-demand-external-data.md)
- [Decision: Historical mirror and embeddings](../decisions/014-bm-search-and-embeddings.md)
- [Decision: Historical occurrences materialization](../decisions/036-bm-occurrences-materialization.md)
- [Feature: AI Agent Access](feature-ai-agent-access.md)

The public website no longer offers event/art catalogs. Assistants can still show events when camp or art names are unavailable, while clearly warning that name information and name-based matches may be incomplete.

## Status
- **Created**: 2026-08-04 (Phase: Intent)
- **Updated**: 2026-10-22 (playa-sa6)
- **Status**: Active — MCP discovery; background sync retirement requires deployment verification.
