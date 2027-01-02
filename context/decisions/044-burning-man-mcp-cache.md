# Decision: On-demand Burning Man MCP cache

## Decision
Use direct official Burning Man API reads with a bounded process-local cache for MCP discovery. Retire portal discovery, non-MCP reference endpoints, mirror sync and embedding work; retain imported data initially.

An omitted year means the latest published year (amended 2027-01-02).

Canonical rationale, limits, alternatives and deployment order: [ADR-118](../../docs/decisions/118-burning-man-mcp-on-demand-cache.md).

## Related
- [Decision: Complete Burning Man API coverage](045-burning-man-api-coverage.md)
- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Feature: AI Agent Access](../intent/feature-ai-agent-access.md)
- [Feature: Public API and Embeds](../intent/feature-public-api-and-embeds.md)
- [Decision: Previous mirror design](014-bm-search-and-embeddings.md)
- [Pattern: Bounded on-demand external data](../knowledge/patterns/on-demand-external-data.md)

## Status
- **Created**: 2026-10-22 (Phase: Build)
- **Status**: Accepted
