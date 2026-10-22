# Decision: Complete Burning Man API coverage

## Context
The official API offers four resource types and both lists and individual lookups. Assistant access previously covered only three types and truncated lists.

## Decision
Use the existing bounded cache for all four types and UID details, with explicit public projections, local filters and offset pagination. Keep official camp IDs distinct from PlayaOS directory IDs. Canonical rationale and alternatives: [ADR-119](../../docs/decisions/119-burning-man-api-coverage.md).

## Related
- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Decision: On-demand Burning Man MCP cache](044-burning-man-mcp-cache.md)
- [Pattern: Bounded on-demand external data](../knowledge/patterns/on-demand-external-data.md)

## Status
- **Created**: 2026-10-22 (Phase: Build)
- **Status**: Accepted
