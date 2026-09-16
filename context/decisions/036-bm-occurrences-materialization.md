# Decision: BM occurrences materialization

Index entry for [ADR-094](../../docs/decisions/094-bm-occurrences-materialization.md).

Rebuilds `bm_occurrences` from `bm_events.occurrence_set` during event `bm_sync` (PLA-1183), instead of a separate Waffles-style `sync-burn-data` Edge Function.

## Related

- [Feature: Playa Reference Data](../intent/feature-playa-reference-data.md)
- [Decision: Burning Man Search and Embeddings](014-bm-search-and-embeddings.md)
