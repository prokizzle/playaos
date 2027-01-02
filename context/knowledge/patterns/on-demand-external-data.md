# Pattern: Bounded on-demand external data

## Description
Reuse external resource/year and individual UID data across follow-up questions without scheduled imports. Cache validation, concurrency, response size and stale lifetime are explicit correctness constraints.

## When to Use
MCP tools querying public official Burning Man data. This is a process-local optimization, not a durable or cross-instance data store.

## Pattern
Fetch and validate whole arrays on demand, coalesce resource/year or resource/UID requests with distinct cache keys, filter locally, project explicit public fields, and expose fetch age. Propagate failures when bounded stale fallback is unavailable. No background work or query embeddings.

## Example
```ts
const data = await fetchPlayaResource("art", options.year);
const items = data.items.filter((a) => matches(options.query, a.name, a.description, a.artist, a.hometown));
```

UID lookups share the same cache budget and error/stale policy; validate returned identity before admitting a record. A detail 404 is a missing record, not a feed failure. Paginate after filtering and sorting by public name/title with UID as tie-breaker. Reuse the same explicit projection for lists and details so contact fields cannot leak through a new endpoint. External API tools declare read-only, open-world annotations.

```ts
const { item, ...status } = await fetchPlayaRecord("camp", uid);
// Project explicit public fields; do not return the source object.
```

When the caller may omit the year, wrap the whole read in `readBmYear`. It retries once with the previous year, only on a 404 of the read's primary source. Return the year the callback received. Do not default with `currentBmYear()` for official data: the new year is unpublished for months. Camp and member data (packing, containers) do keep the calendar year.

```ts
readBmYear(input.year, async (year) => ({ year, ...(await listBmArt({ year })) }));
```

## Files Using This Pattern
- [Cache and validation](../../../packages/shared/src/playa.ts)
- [MCP adapters](../../../packages/mcp/src/tools/burning-man.ts)
- [Deep Research](../../../packages/mcp/src/tools/public-search.ts)

## Related
- [Decision: Complete Burning Man API coverage](../../decisions/045-burning-man-api-coverage.md)
- [Decision: On-demand Burning Man MCP cache](../../decisions/044-burning-man-mcp-cache.md)
- [Feature: Playa Reference Data](../../intent/feature-playa-reference-data.md)

## Status
- **Created**: 2026-10-22
- **Status**: Active
