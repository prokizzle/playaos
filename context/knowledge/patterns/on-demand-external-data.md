# Pattern: Bounded on-demand external data

## Description
Reuse external resource/year data across follow-up questions without scheduled imports. Cache validation, concurrency, response size and stale lifetime are explicit correctness constraints.

## When to Use
MCP tools querying public official Burning Man data. This is a process-local optimization, not a durable or cross-instance data store.

## Pattern
Fetch and validate whole arrays on demand, coalesce resource/year requests, filter locally, project explicit public fields, and expose fetch age. Propagate failures when bounded stale fallback is unavailable. No background work or query embeddings.

## Example
```ts
const data = await fetchPlayaResource("art", options.year);
const items = data.items.filter((a) => matches(options.query, a.name, a.description, a.artist, a.hometown));
```

## Files Using This Pattern
- [Cache and validation](../../../packages/shared/src/playa.ts)
- [MCP adapters](../../../packages/mcp/src/tools/burning-man.ts)
- [Deep Research](../../../packages/mcp/src/tools/public-search.ts)

## Related
- [Decision: On-demand Burning Man MCP cache](../../decisions/044-burning-man-mcp-cache.md)
- [Feature: Playa Reference Data](../../intent/feature-playa-reference-data.md)

## Status
- **Created**: 2026-10-22
- **Status**: Active
