# BM data: associations, recommendations, and token-efficient MCP serving

**Date:** 2026-08-03
**Status:** Accepted — phased
**Depends on:** PLA-989 (reference tables), PLA-990 (ingest), PLA-992 (Postgres cutover + FTS, ADR-067)

## Why now

The `bm_*` mirror went live today (1,195 camps / 328 art / 2,326 events, hourly sync).
For the first time the data can be profiled instead of guessed at. This spec records
what the data actually looks like, what association structure it supports, and a phased
plan from zero-ML wins to a content-based recommender — all inside Postgres, no new
infrastructure.

## Data shape (profiled against prod, 2026-08-03)

| Signal | Measured | Consequence |
|---|---|---|
| Events with a host camp | 93.5% (2,175/2,326; 559 distinct camps) | Dense bipartite camp↔event graph is the core association structure |
| Events located at art | 62 | Sparse second edge type; usable, not central |
| Event types | 8 total; Music/Party + Class/Workshop = 52% | Too coarse as a similarity signal alone — a pure type-profile cosine saturates at 1.000 across whole clusters (verified in SQL: every healing/workshop camp pairs at exactly 1.0) |
| Event description length | avg 69 chars | Too thin to embed alone. Embedding input must be a composite: title + type + description + host-camp description (camp descriptions avg 333 chars) |
| Occurrences per event | avg 2.1; clean bimodal start-hour curve (workshops by day, parties by night) | Interval features (overlap, free-slot matching) work today |
| Camp/art locations | **0% populated** | BM publishes placement late August; the hourly sync will fill it with no code change. Spatial features must be designed to activate on data arrival, never block on it |
| Hub camps | 42 camps host ≥10 events (max 28) | Degree-normalize graph scores or hubs dominate every neighbor list |
| Camp hometowns | 96% populated, 385 distinct cities | Geography affinity features are viable |
| Baseline MCP cost | ~6.5k tokens per unfiltered `playaos_list_events` call (50 rows × ~521 bytes) | The number every serving change is measured against |

## Architecture decisions

Backed by external research (parallel-cli deep research, 2026-08-03; pgvector docs,
Supabase hybrid-search reference, MCP spec, official 2026 BRC map data — full cited
report archived with the task run `trun_00000000000000000000000000000002`).

### D1. Retrieval stays in Postgres; exact vector scan, no ANN index

At ~4k rows pgvector's default exact scan has perfect recall and is typically faster
than HNSW; approximate indexes also post-filter `WHERE` clauses (season/type/time),
which can starve filtered results. No `hnsw`/`ivfflat` until a measured p95 says
otherwise.

### D2. Hybrid search = existing FTS + vector, fused with RRF

ADR-067's `search_vector` columns stay the lexical leg. The semantic leg is a
`vector` column on the same rows. Fusion is Reciprocal Rank Fusion
(`1/(k+rank)`, k=50, per-leg weights) in one SQL function — the Supabase-canonical
pattern — so portal, REST, and MCP all call the identical ranking.

### D3. Embedding model: decide at Phase 3, two candidates

- `text-embedding-3-small` (1536-dim, $0.02/M — the whole catalog costs pennies)
- Supabase Edge `gte-small` (384-dim, no external API, fits the Edge-function estate)

Composite embedding input (labeled fields): `title | type | description | camp name |
camp description`. Store `embedding_model` + content hash per row; re-embed only on
content change. Vector column dimension is fixed per model — pick once, record in the
Phase 3 ADR.

### D4. ~~Graph analytics in plain SQL, materialized views~~ — WITHDRAWN

**This design does not work on the source data.** Withdrawn 2026-08-05 (PLA-1017, canceled);
similarity is served from embeddings instead — see PLA-1035.

The original plan was two one-mode projections of the bipartite graph, refreshed after each
hourly sync: `bm_camp_neighbors` (camp→event→camp) and `bm_event_neighbors` (event→camp→event),
both Jaccard + PPMI with **minimum shared events ≥ 2**.

A one-mode projection requires the projecting side to be multi-valued. It is not:

```sql
SELECT max(camps_per_event) FROM (
  SELECT uid, count(DISTINCT hosted_by_camp_uid) AS camps_per_event
  FROM bm_events WHERE year = 2026 GROUP BY uid) t;
-- 1
```

`bm_events.hosted_by_camp_uid` is single-valued, so **no event links two camps** and
`bm_camp_neighbors` is empty — not sparse, empty. The reverse projection degenerates rather
than fails: event→camp→event means "same host camp", so Jaccard is 1.0 for every same-camp
pair and 0 otherwise, leaving PPMI and the min-shared threshold nothing to act on.

No other camp-camp edge exists in the mirror either: art pieces hosting events from 2+ camps
= 0, shared `other_location` strings across 2+ camps = 0.

The obvious substitute, camp→event\_type→camp, is well-formed but too thin to be worth
building: 8 distinct event types, 1.95 average types per camp, **243 of 559 camps (43%) host
exactly one type** and so are excluded outright by min-shared ≥ 2, and the top type
(`Music/Party`) already spans 45% of camps. PPMI corrects hub types but cannot manufacture
information from an 8-item universe.

A co-occurrence graph becomes viable only if a genuinely multi-valued edge appears — camp
co-placement once BM publishes placement (D6/Phase 4) is the plausible candidate.

### D5. Cold-start scoring is a weighted feature sum, not embedding-only

No user history exists. Ranker (weights are a starting heuristic, tuned against a
labeled query set):

```
score = 0.55·semantic + 0.15·type_match + 0.15·camp_affinity
      + 0.10·time_overlap + 0.05·spatial_proximity
```

All features normalized to [0,1]; hard filters (year, availability) applied before
scoring; per-camp diversity cap after.

`camp_affinity` was to come from D4's matviews. **D4 is withdrawn**, so its source is now
embedding cosine similarity over `bm_embeddings` (PLA-1035). Note the consequence for the
weights: `semantic` (0.55) and `camp_affinity` (0.15) would then derive from the same
embedding space and are no longer independent features. Revisit the split before tuning —
carrying both over unchanged double-counts one signal.

### D6. Spatial: polar BRC model, season-calibrated, auto-activating

BRC addresses (`7:30 & E`) are clock-radial: `θ = 2π·(hour + min/60)/12`;
ring radius from a per-season calibration table built from the official BRC GeoJSON
(2026 Golden Spike origin is published: 40.783242, -119.207871). Local-meter Euclidean
distance; no PostGIS dependency required. Features read NULL-safely so they contribute
0 until placement data lands.

### D7. MCP serving: compact cards, filters, aggregates, resource links

The token discipline, independent of any ML:

- **Filters over post-hoc trimming**: `eventType`, `day` (date), `openBetween`
  (hour window) on the list tools — most "list 50 then let the model filter" waste dies here.
- **Compact card** default for recommendation/list surfaces:
  `{uid, title, start, camp, score?, why?[]}` (~40 tokens/card vs ~130 full row).
  `structuredContent` + declared `outputSchema`; serialized text kept short.
- **Aggregates as a tool**: `playaos_playa_stats` (type histogram, start-hour curve,
  hub camps, totals) answers orientation questions in ~200 tokens instead of a list call.
- **Detail on demand**: full record via existing get-by-uid tools / `resource_link`,
  never inlined into every card.
- **Keyset cursors** (`score desc, uid`) as an application-level `cursor`/`next_cursor`
  pair — MCP spec pagination covers list-methods only, so the tool documents its own.

### D8. The PlayaOS-only feature: shift-aware recommendations

`shifts(shift_date, start_time, end_time)` × `bm_events.occurrence_set` interval
overlap = "events you're actually free for" per member, and the inverse for admins
(shift conflicts with high-interest events). Requires org-scoped queries through
`portal-data` (PLA-903 discipline) joined against the public mirror. No competitor
holds both datasets.

## Phases

| Phase | Content | Deps |
|---|---|---|
| 1 | MCP filters (`eventType`, `day`, `openBetween`) + compact cards + `playaos_playa_stats` | none — zero-ML |
| 2 | ~~neighbor matviews~~ **WITHDRAWN** (D4 — impossible on this data). Replaced by `playaos_similar_events` / `playaos_similar_camps` from embedding cosine (PLA-1035) | 1 (card shape); 3 (vectors) |
| 3 | Embeddings + RRF hybrid function behind the same tool signatures; model decision ADR | 1 |
| 4 | Spatial: ring calibration table + polar parsing + proximity feature | placement data published |
| 5 | Shift-aware recs (member free-slot events; admin conflict surfacing) | 3; portal-data adapters |

Cross-year analytics (camp survival, event-mix drift) unlocked any time by backfilling
prior years — `enqueue_bm_sync_jobs(p_year)` already accepts a year.

## Non-goals

- No dedicated vector store, graph DB, or external recommender service.
- No collaborative filtering until real usage signals exist (there is no user history).
- No cross-tenant data in any public tool: mirrors are public data (ADR-063); shift-aware
  features are org-scoped and never leave the portal surface.
