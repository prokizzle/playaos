# Runbook — pg_partman table partitioning (PLA-349)

## When to partition

```sql
SELECT relname, n_live_tup
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY n_live_tup DESC
LIMIT 20;
```

**Trigger:** any table consistently **> ~500k rows** (AC: identify >1M). Until then,
leave unpartitioned — partman adds operational cost.

Candidates later: high-volume audit/checkin/payment event streams.

## Extension

Enabled by `20260810100000_pla349_pg_partman.sql` in schema `partman`.

## Attach a monthly range parent (example)

```sql
-- Only after designing PK/FK for partitioning (parent must support it).
SELECT partman.create_parent(
  p_parent_table := 'public.example_events',
  p_control := 'created_at',
  p_type := 'range',
  p_interval := '1 month'
);
```

Verify pruning:

```sql
EXPLAIN SELECT * FROM public.example_events
WHERE created_at BETWEEN '2026-08-01' AND '2026-08-31';
-- Expect only the matching partition scanned.
```

Retention: use partman retention config to detach/drop old partitions.

## Status now

Local `n_live_tup` on primary app tables is far below the threshold after a
fresh reset. Extension is ready; no table is parented yet.
