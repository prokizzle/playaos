# ADR-119: Complete official Burning Man MCP coverage

Status: Accepted — 2026-10-22, owner approved Burning Man coverage.

## Context
ADR-118 removed the scheduled mirror. The official OpenAPI inspected on 2026-10-22 also exposes mutant vehicles (2026 onward), UID detail endpoints for all four resources, art category/program filters, and nullable event occurrence/type fields.

## Decision
Extend the existing reader and public tools to all four official resource types. Add a typed single-record tool backed by `/api/{resource}/{uid}`; validate path inputs and returned identity. Keep year-scoped legacy Deep Research IDs, and add distinct `bm-camp` and `mv` IDs without changing PlayaOS directory IDs.

Use the same bounded process-local cache for lists and detail responses, with distinct keys. Preserve ADR-118 limits, validation, request coalescing, freshness and stale fallback. A successful detail 404 means not found, while failed requests remain errors. Never substitute a different year for an explicit one (an omitted year follows the [ADR-118 amendment](118-burning-man-mcp-on-demand-cache.md#amendment-default-year-2027-01-02)). Invalid detail identity is an upstream error.

Filter full year feeds locally, expose documented art category/program and useful public metadata, support bounded offset/limit pagination with total and nextOffset, and use UID as the stable tie-breaker. Retain existing response keys. Exclude contact fields in explicit projections. Deep Research covers all four kinds with per-source limits and explicit independent source status; unavailable sources must not erase unrelated results. Mutant vehicle requests reject years before 2026. Historical statistics do not request resources unavailable in that year. Optional statistics sources fail independently, with null totals, unavailable status and partial-result warnings; primary event failures still reject event statistics.

## Alternatives
A tool per endpoint adds redundant descriptions; a single typed detail tool provides the same coverage. Arbitrary upstream URLs or query forwarding would weaken validation and caching. Restoring imports or embeddings is out of scope.

## Verification
Test upstream examples/nullability, each resource/year boundary, detail identity/404/errors/cache behavior, pagination/filtering/PII projection, tool schemas and Deep Research round trips. Build the API consumer and run affected tests and repository checks before publishing.

## Related
- [Official schema](https://api.burningman.org/openapi.json)
- [ADR-118](118-burning-man-mcp-on-demand-cache.md)
- [Feature: Playa Reference Data](../../context/intent/feature-playa-reference-data.md)
- [Feature: AI Agent Access](../../context/intent/feature-ai-agent-access.md)
- [Decision index](../../context/decisions/045-burning-man-api-coverage.md)
