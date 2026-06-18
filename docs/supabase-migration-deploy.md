# Supabase migration deploy — how it works & known gotchas

Production schema (`playa-os`, ref `exampleprojectrefaaa`) is migrated by the **Supabase GitHub App**, which applies `supabase/migrations/*` to prod on every push to `main`. It is **not** a repo GitHub Action — there is nothing to `gh run rerun`; it only fires on a push. The App uses `supabase db push` semantics under the hood.

## Gotcha 1 — a failing migration stalls the whole backlog

The deploy applies pending migrations as one batch. If one errors, the batch fails and **every** migration after the last-applied version stays un-applied — silently, until someone checks `supabase_migrations.schema_migrations` against the repo.

**June 2026 incident:** `20260617040000_seed_default_packing_list_and_checklist` inserted a `priority` column that does not exist on `packing_list_items` / `checklist_items` in prod (the next migration drops it). `column "priority" does not exist` failed the batch, stalling the deploy from June 16. Fixed in PR #1051 by dropping `priority` from the seed inserts.

**Diagnose:** compare `select max(version) from supabase_migrations.schema_migrations` against the newest file in `supabase/migrations/`. If prod is behind, read the *first* un-applied migration's SQL and check every object it references exists in prod (`information_schema.columns`, `pg_proc` by **identity args**, not arg names).

## Gotcha 2 — hand-applying a migration creates a watermark

If you apply a migration out-of-band (e.g. Supabase MCP `apply_migration`), it lands in `schema_migrations` under a fresh "now" timestamp. Because the App uses `db push` semantics ("migration files to be inserted **before the last migration**… rerun with `--include-all`"), any still-pending migration with a **lower** version is then skipped as out-of-order — the next deploy becomes a silent no-op.

If you must hand-apply, either (a) only do so for a migration whose version is already the highest pending, or (b) afterwards `delete from supabase_migrations.schema_migrations where version = '<the hand-applied version>'` so the real file re-applies in order on the next deploy (idempotent SQL — `CREATE OR REPLACE` / `DROP … CREATE` — re-runs harmlessly).

## Gotcha 3 — local migration history has drifted; `db push` is blocked

Local `supabase db push` does **not** work against prod right now:

- A ~June-12 rebaseline left the same migrations under **different timestamps** locally vs in remote `schema_migrations` (e.g. local `20260611030000_camp_years_composite_pk_org_scope.sql` = remote `20260612022418`). `db push` errors: *"Remote migration versions not found in local migrations directory."*
- 186 legacy pre-baseline `000NN_*.sql` files (superseded by `20260420072325_remote_schema`) are still in the directory; once the version mismatch is resolved they appear in the push set, so `--include-all` would try to re-apply them — destructive.

**Do not** run the CLI's suggested `supabase migration repair --status reverted <…>` blindly — it would make `db push` re-apply ~25 already-applied, non-idempotent migrations to prod. A safe reconciliation marks the **local equivalents** as `applied` (mapping by migration name), ideally validated on a Supabase preview branch first. Until then, rely on the GitHub App (which handles the legacy files) for deploys.
