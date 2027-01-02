# ADR-118: Burning Man discovery through on-demand MCP reads

Status: Accepted — 2026-10-22, owner approved in playa-sa6.

## Context
The owner is retiring portal discovery and the public reference-data mirror while retaining MCP discovery. Hourly imports, occurrences materialization, embedding refresh and similarity ranking add maintenance and external-provider cost.

## Decision
MCP reads the official Burning Man API directly with the server-only BURNING_MAN_API_KEY. The upstream OpenAPI at https://api.burningman.org/openapi.json was inspected on 2026-10-22: /api/{event,art,camp}?year= uses X-API-Key and returns arrays. Events have no documented search/pagination; art and camps have optional search. Use complete resource/year responses and local substring token filtering for consistent cached follow-up questions. Do not claim semantic search. No documented rate limit was found; do not invent one.

Use a process-local on-demand cache: 1h fresh TTL, at most 24h total age for explicit stale-on-error fallback, 30s failure backoff when stale data exists, six entries/in-flight resource-years, 10 MiB maximum upstream response, 32 MiB total retained response budget, 10s fetch/body timeout. Cold serverless instances fetch independently; no cross-instance cache guarantee or persistence service. Cache only wholly valid year-matched arrays. Return fetch time, source, and stale status. Missing key, invalid payload or upstream failure without eligible stale data rejects the source read. Dedicated single-source tools expose a tool error; Deep Research search preserves independent directory/marketplace hits and labels unavailable Burning Man sources explicitly. An upstream failure must never masquerade as a successful empty dataset. Empty successful arrays mean no published records; do not automatically substitute another year.

Keep camps/events/art lists, aggregates and Deep Research search/fetch. Retire semantic similar tools rather than invent a new meaning. Deep Research ids include year so fetch cannot resolve a reused uid in the wrong year. Keep organization directory, marketplace, packing and camp-owned calendar events.

Retire non-MCP reference REST endpoints with 410 responses and portal event/art browsing, retaining camp-curated resource links. Disable exact BM schedules and enqueue entry points using a forward migration; remove BM consumers from the shared dispatcher. Retain mirror tables, imported rows, queues and run history initially. Historical migrations remain intact. No destructive drop or queue purge.

## Amendment: default year (2027-01-02)
"Do not automatically substitute another year" still holds for an explicit year. It no longer holds for an omitted one. Burning Man answers 404 for a year it has not published, so from 1 January every read without a year failed.

- An omitted year means the latest published year: the current UTC year, or the previous one when the current year answers 404. It never goes back more than one year. An event `day` filter names a year, so it counts as explicit.
- Only a 404 moves the year. Rate limits, 5xx, timeouts, invalid payloads and a missing key still fail.
- A current year that answers 200 with no records is published. It is returned as an empty result with `not_published` status, not replaced.
- Responses report the year used. Statistics use one year for every total, chosen by events, their primary source; a resource not yet published for that year has a null total and `not_published` status. Search resolves each official source separately, because resources publish at different times, and reports `dataStatus.<source>.year`.
- A list 404 is remembered for 10 minutes per resource and year, so follow-up calls do not repeat the request. This also applies to an explicit year, which fails with the same error. Newly published data can therefore appear up to 10 minutes late on a warm instance.

Packing, containers and other camp or member data keep the calendar year.

## Alternatives
A shared persistent mirror/cache retains infrastructure the owner wants removed. Live reads without caching repeatedly download entire event arrays. A third-party MCP adds a paid dependency without verified functional parity. Existing unlimited stale cache masks outages.

## Deployment
Deploy API/MCP with the upstream key configured and verify cold/warm/error behavior before disabling schedules. Deploy updated shared queue worker; apply retirement migration; inspect remaining schedules, queue depths and logs. Retain existing credentials until verified consumer inventory allows removal. Production retirement is distinct from code readiness.

## Related
- Beads epic: `playa-sa6`
- [Feature](../../context/intent/feature-playa-reference-data.md)
- [Decision index](../../context/decisions/044-burning-man-mcp-cache.md)
- Supersedes runtime mirror/search choices in ADR-063, ADR-067, ADR-070 and ADR-094; their retained schema remains historical evidence.
