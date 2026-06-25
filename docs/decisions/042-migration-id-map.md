# 042. Central `migration_id_map` table for the migration execute engine

- **Status:** Accepted
- **Date:** 2026-06-25
- **Issue:** PLA-836 (207a), part of PLA-207 / PLA-829

## Context

The migration execute engine (PLA-207) imports a source org's data into PlayaOS. It needs two
related capabilities backed by persistent state:

1. **Re-run idempotency** — a migration can be re-run (after a partial failure, or to pick up new
   source rows). A source row already imported must not be inserted again.
2. **Cross-run FK resolution** — child rows reference parents by the source's UUIDs (e.g. a source
   `member_camp_years.member_id`). The runner must resolve those to the new PlayaOS ids, including
   parents imported in an *earlier* run, to seed the in-memory lookup the PLA-833 resolvers consume.

Two shapes can carry this:

- **(A) A `migration_source_id` column on every migrated table** + a partial unique index
  `(org_id, migration_source_id)`, enabling `INSERT … ON CONFLICT DO NOTHING` and FK resolution via
  `SELECT id FROM <table> WHERE org_id = ? AND migration_source_id = ?`.
- **(B) A single central `migration_id_map(org_id, source_table, source_uuid, target_id)`** table,
  unique on `(org_id, source_table, source_uuid)`.

## Decision

Use **(B), the central `migration_id_map` table.**

- It touches **one** new table instead of adding a column + partial index to ~9 tenant tables, so
  the schema churn and the blast radius are contained to migration-only surface area.
- FK resolution is uniform: `(source_table, source_uuid) → target_id` for any table, which maps
  directly onto the PLA-833 resolver's `lookup: ReadonlyMap<sourceUuid, targetId>` contract — the
  runner loads the map once per source table and hands it to the resolver.
- The migration concern stays **out of the domain tables** — no migration bookkeeping column leaks
  into `profiles`, `payments`, etc., where it would be dead weight for every non-migrated org.

Writes go through `dbAdmin` (the server-side runner), which bypasses RLS, so the table carries only
a tenant-scoped **SELECT** policy (`org_id = public.current_org_id()`) and no client write policies.

## Consequences

- Idempotency is enforced by the map's unique key plus a runner check (load the imported set, skip
  those source UUIDs) rather than by a per-target-table `ON CONFLICT`. The runner is responsible for
  recording every insert into the map within the same transaction, so a row and its mapping commit
  atomically.
- The map is the single source of truth for "what has been imported"; clearing a migration = delete
  the org's `migration_id_map` rows (plus the imported data).
- The Drizzle entry (`migrationIdMap`) is hand-added alongside the SQL migration; a future
  `pnpm db:pull` will regenerate it.
