# Burning Man MCP discovery and retired ingest

The scheduled mirror/embedding pipeline is retired by [ADR-118](../decisions/118-burning-man-mcp-on-demand-cache.md). Do not enqueue historical BM jobs or configure a new ingest worker.

## Supported discovery

MCP lists/searches camps, art, events and mutant vehicles, computes orientation statistics and supplies Deep Research search/fetch. It uses `packages/shared/src/playa.ts` and `packages/mcp/src/tools/burning-man.ts`, with `BURNING_MAN_API_KEY` set server-side on the API deployment hosting MCP. The npm org-key CLI does not expose these hosted discovery tools.

The official API is `https://api.burningman.org/api/{camp,art,event,mv}?year=YYYY`, authenticated with `X-API-Key`. OpenAPI inspected 2026-10-22: events have no search or pagination parameters. Cached arrays are filtered locally, including event type, host name, local day/hour and accepting-campers flags. No embeddings or semantic similarity. An explicit year is never substituted. An omitted year uses the current year, or the previous one while the current year answers 404; an event `day` filter without a year counts as naming its year; responses report the year used ([ADR-118 amendment](../decisions/118-burning-man-mcp-on-demand-cache.md#amendment-default-year-2027-01-02)). Contact fields are withheld in explicit projections.

Cache is process-local: 1h freshness, 24h maximum stale age on failed refresh, 30s stale retry backoff, six resource/year entries and flights, 10 MiB per response, 32 MiB total retained response budget and 10s request/body timeout. A list 404 is remembered for 10 minutes. Cold serverless instances fetch independently. Successful empty arrays are distinct from missing configuration, failed requests and malformed data. Tool notes and Deep Research dataStatus disclose source/fetch time/staleness. New Deep Research event/art IDs carry year; event/art IDs without a year resolve in the default year, and camp/vehicle IDs in the record's own year.

## Retirement boundaries

Portal `/member/playa` keeps camp-curated guides and first-timer resources; imported browsing is removed. `/api/public/playa/*`, portal `/api/member/playa/{events,art}` and `/status/bm-sync` return 410. Remove external uptime monitors for the retired sync status URL. `playaos_similar_camps` and `playaos_similar_events` are unregistered.

Camp-owned events/calendars, public PlayaOS organization directory, marketplace and packing are unaffected. Mirror schema, imported records, run history, occurrences, queues and DLQs are retained initially. Historical migrations are not edited. Data deletion is not part of this change.

## Release sequence

1. Configure the existing official API key on the API project's server environment; do not expose it to clients or remove the edge secret yet.
2. Deploy and verify MCP cold/warm fetch, filters, explicit source error and bounded stale fallback. Validate portal guides and unaffected camp features.
3. Deploy `process-queue` without the BM consumers. Apply `20261022080000_retire_burning_man_background_sync.sql`, which removes only enqueue-bm-sync, process-bm_sync, process-bm_embed, cron-bm-sync-alerts and cron-bm-embedding-alerts, and makes old/manual enqueue calls fail closed.
4. Inventory queued/in-flight work and record counts without purging. Confirm no BM background calls or embedding charges, and verify unrelated mail/payment workers still run. Remove only confirmed unused BM credentials after consumer inventory. Retain the API-host key for MCP.

A merged PR alone does not certify these production steps.

The marketing event/art catalogs, links and sitemap entries are also removed. MCP event reads tolerate failed optional camp/art name enrichment, with explicit incompleteness warnings; primary event failures remain tool errors.

Deep Research search preserves directory and marketplace results when Burning Man is unavailable; `dataStatus` identifies unavailable sources instead of silently presenting their absence as a complete search. Single-source discovery/fetch tools still report primary source failures as tool errors.


## Complete API coverage (ADR-119)

[ADR-119](../decisions/119-burning-man-api-coverage.md) extends the same bounded cache to all four official types and detail responses. The authoritative contract is [Burning Man OpenAPI](https://api.burningman.org/openapi.json), inspected 2026-10-22.

| Official endpoint | MCP capability | Minimum list year |
|---|---|---|
| `/api/event` | `playaos_list_events` | 2009 |
| `/api/art` | `playaos_list_art` | 2015 |
| `/api/camp` | `playaos_list_bm_camps` | 2015 |
| `/api/mv` | `playaos_list_mutant_vehicles` | 2026 |
| `/api/{resource}/{uid}` | `playaos_get_bm_resource` with `resource=event/art/camp/mv` | UID identifies its own year |

All four lists support `limit` (1–50, default 50) and `offset` (default 0). Follow `nextOffset` until null; `total` is the number matching all filters before pagination. Ordering is name/title then UID. Pagination reads the cached feed, not upstream pages; results may change when that feed refreshes.

Art adds exact `category`/`program` and boolean `guidedTours`, `selfGuidedTourMap`, `needsVolunteers` filters. Vehicles add keyword and exact case-insensitive `tag` filters. Events accept type label or abbreviation and preserve host camp/art UIDs for follow-up detail calls. Ordinary results exclude contact email/contact fields; other documented public metadata is projected explicitly. All lists expose `dataStatus` alongside existing `note`. A detail 404 returns `record:null` and `dataStatus.state=not_found`; failed/invalid upstream responses are tool errors. Camp/art/mv detail UIDs must have 18 safe characters; event UIDs may be longer.

Deep Research `search` optionally accepts an explicit year. It includes all supported official types plus the PlayaOS directory and marketplace, with a 50-hit cap and fair per-source slices. New IDs are `bm-camp:<year>:<uid>` and `mv:<year>:<uid>`; `camp:<slug>` remains exclusively the PlayaOS directory. Fetch rejects a detail whose returned year differs from the ID. Unsupported historical resources have explicit `unsupported_year` status and are not requested. Statistics expose mutant-vehicle totals, per-source freshness and null totals for unsupported historical kinds or unavailable optional sources. An optional-source failure preserves event statistics with a partial-result warning; primary event failures remain tool errors.
