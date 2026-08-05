# Burning Man ingest developer guide

PlayaOS mirrors Burning Man's public camps, art, and events into Postgres so
portal, public REST, and MCP reads do not depend on `api.burningman.org` at
request time.

Use this guide when changing BM ingest, public playa data, MCP public tools, or
the `/status/bm-sync` operational check.

## Source map

| Concern | Source |
|---------|--------|
| Reference tables and RLS | `supabase/migrations/20260731000000_pla989_bm_reference_tables.sql`, ADR-063 |
| Queue + cron pipeline | `supabase/migrations/20260801120000_pla990_bm_sync_pipeline.sql` |
| Edge queue consumer | `supabase/functions/process-queue/consumers/bm-sync.ts`, `supabase/functions/process-queue/consumers/bm-sync-map.ts` |
| Full-text search indexes | `supabase/migrations/20260803000000_pla992_bm_fts.sql`, ADR-067 |
| Hybrid embedding search | `supabase/migrations/20260805004022_pla1018_bm_hybrid_search.sql`, ADR-070 |
| Shared list/query helpers | `packages/db/src/queries/bm.ts` |
| Sync-health classifier | `packages/db/src/bm-sync-health.ts`, `packages/db/src/queries/bm-sync-health.ts` |
| Status endpoint | `services/api/src/routes/status.ts` |
| Public REST reads | `services/api/src/routes/public/playa.ts` |
| Member portal reads | `apps/portal/src/app/member/playa/actions.ts` |
| MCP public tools | `packages/mcp/src/tools/public.ts`, `public-search.ts` |

## Data model and constraints

- `bm_camps`, `bm_art`, and `bm_events` are global public reference tables.
  They intentionally have no `org_id`; do not add tenant filters to BM reads.
- Row identity is `(uid, year)`. UIDs can repeat across years.
- `bm_events.hosted_by_camp_uid` and `located_at_art_uid` are soft references.
  Runtime event queries `LEFT JOIN` camps and art by both UID and year, so an
  orphaned upstream reference keeps the event but renders the joined name as
  `null`.
- Public read access is intentional, but contact fields are withheld by column
  grants. Do not grant anon/authenticated access to `bm_camps.contact_email`,
  `bm_art.contact_email`, `bm_events.contact`, or `bm_sync_runs`.
- `bm_sync_runs` is operational data. It is read through `dbAdmin` for health
  checks, not exposed through public RLS policies.
- Current-year reads use `currentBmYear()` (`new Date().getUTCFullYear()`).
  This is a deliberate exception to the usual "derive year from data" rule:
  the product question is "what has BM published for this calendar year?"

## Ingest workflow

The scheduled path is:

```text
pg_cron enqueue-bm-sync (hourly)
  -> pgmq playaos_bm_sync_queue
  -> pg_cron process-bm_sync (every minute)
  -> process-queue Edge Function
  -> bm-sync consumer
  -> Burning Man Public API
  -> upsert bm_camps / bm_art / bm_events
  -> update bm_sync_runs
  -> pgmq playaos_bm_embed_queue
  -> bm-embed consumer (64 changed rows per job)
  -> AI Gateway -> bm_embeddings
```

`enqueue_bm_sync_jobs()` sends three jobs for the selected year in this order:
`camp`, `art`, then `event`. Events are allowed to run only after successful
camp and art syncs for the same year, because events render joined camp/art
names. If those prerequisite syncs are missing, the consumer throws
`DeferredError`, which re-enqueues the event job instead of consuming a retry.

Required Edge Function environment:

| Variable | Used by |
|----------|---------|
| `SUPABASE_URL` | `process-queue` REST calls |
| `SUPABASE_SERVICE_ROLE_KEY` | service-role inserts, upserts, and run updates |
| `BURNING_MAN_API_KEY` | Burning Man Public API requests |
| `AI_GATEWAY_API_KEY` | asynchronous `text-embedding-3-small` batches |

Every consumer attempt inserts a `bm_sync_runs` row with `status = "running"`
before fetching upstream data. Completion patches the same row to `success` or
`failed`, with `rows_upserted`, `http_status`, `error`, and `finished_at`. This
start-row is important: a mid-fetch crash should look different from a cron job
that never fired.

To enqueue a manual backfill from an admin SQL session:

```sql
select public.enqueue_bm_sync_jobs(2025);
```

The minute worker will process the queued jobs. Use `bm_sync_runs` or
`/status/bm-sync?year=2025` to watch the result rather than assuming the HTTP
fire-and-forget cron invocation completed.

## Read paths

All runtime read paths use `packages/db/src/queries/bm.ts`; none call the
Burning Man API directly.

| Consumer | Path/tool | Notes |
|----------|-----------|-------|
| Public REST | `GET /api/public/playa/events?year=2026&query=music` | Anonymous, IP-rate-limited; returns `{ events, total, year, note }`. |
| Public REST | `GET /api/public/playa/art?year=2026&query=temple` | Anonymous, IP-rate-limited; returns `{ art, total, year, note }`. |
| Member portal | `/member/playa` actions | Loads events/art for the current year with a high limit for client-side filtering. |
| MCP | `playaos_list_events`, `playaos_list_art`, `playaos_list_bm_camps` | Capped at 50 results to protect AI-client context windows. |
| MCP Deep Research | `search(query)`, `fetch(id)` | Searches BM events/art plus the camp directory and marketplace; `fetch` accepts `event:<uid>`, `art:<uid>`, `camp:<slug>`, and `listing:<id>` (see `packages/mcp/src/tools/public-search.ts`). |

List helpers return `{ items, total, availability }`. Public REST and MCP turn
non-OK availability into a human-readable `note`.

### Search behavior

- Search uses one shared `search_bm_hybrid()` SQL function. Its lexical leg uses
  `websearch_to_tsquery("english", query)` plus `ts_rank_cd`; its semantic leg
  exact-scans available 512-dimensional vectors. Reciprocal rank fusion combines
  them with `k = 50`.
- Events match their own search vector or the joined camp's vector. This is why
  searching for a camp by name can return hosted events even though
  `bm_events.search_vector` does not contain camp names.
- Event embeddings use title, event type, description, host camp name, and host
  camp description. `bm_embeddings.content_hash` prevents unchanged rows from
  being regenerated after every hourly mirror sync.
- Query embedding or Gateway failure emits a structured warning and passes a
  null vector to SQL. Because embeddings are `LEFT JOIN`ed, results then degrade
  to lexical ranking rather than failing or returning an empty list.
- All BM search queries are year-scoped. The composite GIN indexes are
  `gin (year, search_vector)` and rely on the `btree_gin` extension.
- Art search covers name, artist, and description. Camp search covers name,
  description, and hometown.

See ADR-067 and ADR-070 before changing BM search indexes, generated vectors,
embedding inputs, model, or dimensions.

To enqueue a manual embedding refresh after configuring the Gateway secret:

```sql
select public.enqueue_bm_embedding_job('event', 2026);
```

## Empty-list semantics

An empty result is not enough information. `listBmEvents()`, `listBmArt()`, and
`listBmCamps()` classify empty lists with `bm_sync_runs`:

| Availability state | Meaning |
|--------------------|---------|
| `ok` | Rows were returned. |
| `not_published` | The latest sync did not fail, but upstream has no rows for that resource-year yet. |
| `sync_failing` | The latest sync attempt failed; the empty list is likely our failure. |
| `never_synced` | No sync attempt exists for that resource-year. |

When a current year is empty, the helper also looks for the most recent prior
year with rows and includes it as `fallback`. UI and API callers should preserve
or render the note instead of collapsing it to a bare `[]`.

## Operational health

`GET /status/bm-sync` evaluates the current year by default. `?year=YYYY`
checks a specific resource-year.

```bash
curl "$API_BASE/status/bm-sync?year=2026"
```

The endpoint returns:

- HTTP 200 when all resources roll up to `status: "ok"`.
- HTTP 503 when any resource is alertable.
- HTTP 400 for an invalid `year` query.

Per-resource states are:

| State | Alertable | Meaning |
|-------|-----------|---------|
| `ok` | No | Recent successful sync with rows, or otherwise healthy mirrored data. |
| `stale` | Yes | Last successful sync is older than three hours while the table still has rows. |
| `never_configured` | Yes | Latest failed run says `BURNING_MAN_API_KEY is not set`. |
| `sync_failing` | Yes | Latest run failed for another reason. |
| `no_upstream_data` | No | Latest success returned zero rows and the mirror also has zero rows. This is expected before BM publishes a resource-year. |
| `never_run` | Yes | No `bm_sync_runs` row exists for the resource-year. |

The status route writes structured warning logs with
`event: "bm_sync_health"` and `area: "bm-ingest"` for alertable states. It does
not synthesize Sentry exceptions for degraded reports; unknown failures while
evaluating health are captured with `path: "/status/bm-sync"`.

`cron_bm_sync_alerts()` runs hourly at `:15`, a few minutes after enqueueing, and
raises Postgres warnings for `never_run`, `never_configured`, `sync_failing`, and
stale mirrored data. That cron warning path exists even if no external monitor
polls `/status/bm-sync`.

## Troubleshooting

### `/status/bm-sync` returns `never_configured`

Set `BURNING_MAN_API_KEY` for the `process-queue` Edge Function environment, then
enqueue the affected year:

```sql
select public.enqueue_bm_sync_jobs(2026);
```

Confirm the next `bm_sync_runs` rows finish with `status = "success"`.

### Events have null camp or art names

Check that camp and art jobs have successful runs for the same year before the
event run. Event joins are soft by design; a missing upstream camp/art row should
not drop the event.

### Public REST returns an empty list

Read the `note` field first:

- "not published" means BM has not supplied rows for that year yet.
- "could not refresh" means the latest sync failed.
- "not fetched" means no sync run exists.

Do not "fix" this by restoring request-time Burning Man API calls. The mirror is
the source for runtime reads; upstream availability belongs in ingest and health
signals.

### A new BM column needs public exposure

Update the Drizzle schema via the normal migration/schema workflow, then update
the explicit anon/authenticated column grants in the migration that adds the
column. New columns fail closed for public reads, which is safer than exposing
PII by default.
