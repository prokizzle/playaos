# Burning Man MCP discovery and retired ingest

The scheduled mirror/embedding pipeline is retired by [ADR-118](../decisions/118-burning-man-mcp-on-demand-cache.md). Do not enqueue historical BM jobs or configure a new ingest worker.

## Supported discovery

MCP lists/searches camps, art and events, computes orientation statistics and supplies Deep Research search/fetch. It uses `packages/shared/src/playa.ts` and `packages/mcp/src/tools/burning-man.ts`, with `BURNING_MAN_API_KEY` set server-side on the API deployment hosting MCP. The npm org-key CLI does not expose these hosted discovery tools.

The official API is `https://api.burningman.org/api/{camp,art,event}?year=YYYY`, authenticated with `X-API-Key`. OpenAPI inspected 2026-10-22: events have no search or pagination parameters. Cached arrays are filtered locally, including event type, host name, local day/hour and accepting-campers flags. No embeddings, semantic similarity or automatic year substitution. Contact fields are withheld in explicit projections.

Cache is process-local: 1h freshness, 24h maximum stale age on failed refresh, 30s stale retry backoff, six resource/year entries and flights, 10 MiB per response, 32 MiB total retained response budget and 10s request/body timeout. Cold serverless instances fetch independently. Successful empty arrays are distinct from missing configuration, failed requests and malformed data. Tool notes and Deep Research dataStatus disclose source/fetch time/staleness. New Deep Research event/art IDs carry year; legacy IDs resolve only to the current year.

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
