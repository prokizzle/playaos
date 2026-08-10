# Runbook — `index_advisor` for query optimization (PLA-343)

`index_advisor` analyzes a SQL statement and returns recommended indexes (via
`hypopg` hypothetical indexes). It never creates indexes for you.

| Extension | Version (local Supabase image) | Role |
|-----------|--------------------------------|------|
| `hypopg` | 1.4.x | Hypothetical indexes for the planner |
| `index_advisor` | 0.2.0 | Wraps hypopg; returns `index_statements` |
| `pg_stat_statements` | 1.11 | Find slow queries to analyze |

Enabled in migration `20260810040000_pla343_index_advisor.sql`.

## When to run

- After meaningful traffic has accumulated (prod or a staging branch with
  realistic volume). Empty / tiny DBs produce empty recommendations because
  sequential scans already look cheap.
- After adding a new hot path (member list filter, calendar range, inbox) —
  even on a seed DB, you can force volume (see below) to validate shape.

## 1. Find slow queries

```sql
SELECT
  left(query, 200) AS query,
  round(mean_exec_time::numeric, 2) AS mean_ms,
  calls,
  round(total_exec_time::numeric, 2) AS total_ms
FROM extensions.pg_stat_statements
WHERE query NOT ILIKE '%pg_stat_statements%'
  AND query NOT ILIKE 'COMMIT%'
  AND query NOT ILIKE 'BEGIN%'
  AND query NOT ILIKE 'SET %'
ORDER BY mean_exec_time DESC
LIMIT 10;
```

On a cold local stack this list is mostly migrations and tooling. Prefer the
representative tenant queries in section 3 when stats are empty.

## 2. Analyze a statement

```sql
SELECT *
FROM index_advisor($q$
  SELECT id
  FROM profiles
  WHERE org_id = '00000000-0000-0000-0000-000000000001'
    AND status = 'approved'
  ORDER BY created_at DESC
  LIMIT 50
$q$);
```

Columns of interest:

| Column | Meaning |
|--------|---------|
| `total_cost_before` / `total_cost_after` | Planner cost with/without hypopg indexes |
| `index_statements` | Suggested `CREATE INDEX …` statements |
| `errors` | Parse / plan failures (e.g. bad enum literals) |

## 3. Tenant-shaped queries to keep in rotation

Always lead filters with `org_id`. These are the shapes used for PLA-343:

1. `profiles` — `org_id + status ORDER BY created_at DESC LIMIT n`
2. `profiles` — `org_id + role`
3. `profiles` — `org_id + status IN (…) AND role IN (…) ORDER BY last_name`
4. `shifts` — `org_id + year ORDER BY shift_date, start_time`
5. `shifts` — `org_id + is_published + shift_date BETWEEN …`
6. `shifts` — `org_id + shift_type_id + shift_date >= …`
7. `shift_signups` — `org_id + user_id`
8. `applications` — `org_id + year + status ORDER BY created_at DESC`
9. `tasks` — `org_id + year + status ORDER BY due_date`
10. `payments` — `org_id + user_id ORDER BY payment_date DESC`

## 4. Apply recommendations carefully

1. **Prefer org-leading composites** over the single-column indexes the advisor
   often emits. Multi-tenant queries always filter `org_id`; a bare
   `created_at` index is global noise.
2. **Verify with `EXPLAIN (ANALYZE, BUFFERS)`** on realistic data before shipping.
3. **Ship as a migration** with a comment that names the query shape and the
   advisor / EXPLAIN evidence (see PLA-343 migration for the format).
4. **Do not** create indexes concurrently inside Supabase migrations — they run
   in a transaction. Brief locks are acceptable at current table sizes.
5. After apply, update Drizzle schema index declarations so the next `db:pull`
   does not look like drift. New composites: **omit** `.op("…_ops")` (prod uses
   type defaults; see CLAUDE.md db:pull post-fix list).

## 5. Forcing volume on local Supabase

When `pg_stat_statements` is empty, seed enough rows that the planner cares
(thousands of profiles per org, thousands of shifts), `ANALYZE`, then re-run
`index_advisor`. Tear down the seed org afterward if you do not want it left
around.

## 6. What PLA-343 already shipped

| Index | Optimizes |
|-------|-----------|
| `idx_profiles_org_status_created_at` | Member list by status + recency |
| `idx_applications_org_year_status_created` | Application inbox by year/status |
| `idx_shifts_org_year_date` | Season shift calendar |
| `idx_shift_signups_org_user` | Member shift history |

Re-run the workflow after major schema or query-shape changes; do not treat
these four as exhaustive forever.
