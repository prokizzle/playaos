-- playa-0i3qp.11.5.13 PR 2: one row per platform-importer run or finalize, and the per-org lease.
--
-- Live on merge: creates public.migration_runs. Nothing reads or writes it until the platform
-- console code in the same PR ships.
--
-- Why a table, not an advisory lock: an import run spans many transactions on pooled connections
-- (one per table chunk), and a session advisory lock does not survive a pooled connection. The
-- lease must outlive any one transaction and must lapse on its own when its holder dies.
--
-- The lease: at most one 'running' row per org, enforced by the partial unique index
-- migration_runs_one_running_per_org. The index is the arbiter: two acquirers cannot both insert.
-- The platform server (dbAdmin) is the only caller. What it runs, for review:
--   acquire, first without a lock (a running import holds the org lock through each table write):
--     SELECT id FROM public.migration_runs WHERE org_id = $org AND status = 'running'
--       AND heartbeat_at >= now() - interval '15 minutes' LIMIT 1;   -- a row: 409 at once
--   then one transaction:
--     SET LOCAL lock_timeout = '5s';   -- a timeout (55P03) is a 409 too
--     SELECT id FROM public.organizations WHERE id = $org FOR NO KEY UPDATE;   -- the org lock
--     UPDATE public.migration_runs SET status = 'expired', ended_at = now()
--       WHERE org_id = $org AND status = 'running' AND heartbeat_at < now() - interval '15 minutes';
--     INSERT INTO public.migration_runs (org_id, kind, year, holder, status) VALUES (...) RETURNING id;
--     A unique violation on migration_runs_one_running_per_org means a live run holds the org: 409.
--   heartbeat, every 60 seconds on a timer for the life of the run, each beat its own short
--   transaction, so a long table (one table is one transaction) never makes the run look dead. A
--   beat that updates no row means the lease is gone, and the run aborts:
--     UPDATE public.migration_runs SET heartbeat_at = now() WHERE id = $run AND status = 'running';
--   fencing: every write transaction of a run takes the org lock, then
--     SELECT status FROM public.migration_runs WHERE id = $run, and aborts unless 'running', in the
--     same transaction as the write it guards. A stale run that wakes after it was expired writes nothing.
--   release (in `finally`): status 'done' or 'failed', ended_at, summary, conditional on
--     id = $run AND status = 'running'.
-- The heartbeat threshold is 15 minutes. It is a chosen bound, not a measured one: migration_id_map
-- rows carry their transaction's now(), so they show no per-table duration (every table of one WAFW
-- run has a zero span; its largest table was 1,879 rows). The timer heartbeat keeps a slow table from
-- looking dead, so the bound only has to cover a stalled heartbeat, not a whole table. A holder that
-- crashes (process kill, memory reaper, deploy) leaves its row 'running'; the next
-- acquire expires it once its heartbeat is older than the threshold, and only then.
--
-- Clearing a stuck run by hand: a console "Clear stuck import" follows in a later PR. Until then,
-- in the Supabase SQL editor, only when no import or finalize is running for the org:
--   UPDATE public.migration_runs SET status = 'expired', ended_at = now()
--   WHERE org_id = '<org uuid>' AND status = 'running';
-- Never delete rows: they are the run history.
--
-- summary holds per-table counts and error codes only: never source row payloads, PII or emails.
--
-- Access: RLS on with no policy. ALL is revoked from PUBLIC, anon, authenticated and rls_client,
-- and from service_role, which the schema's default privileges grant ALL (as in
-- 20261111100000_legacy_annual_write_guard.sql). No PostgREST, portal, API or MCP path uses it.
-- dbAdmin connects as postgres, the owner of migration-created tables (checked in prod 2026-11-12:
-- public.migration_id_map and public.legacy_annual_write_audit are owned by postgres, and the app's
-- connections are postgres, which has rolbypassrls). The owner is not restricted by these revokes.
--
-- Rollback (loses only the run history):
--   DROP TABLE public.migration_runs;

SET lock_timeout = '2s';
SET statement_timeout = '30s';

CREATE TABLE public.migration_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('import', 'finalize')),
  -- The camp year a finalize verifies; an import covers the whole org.
  year integer,
  -- The platform user who started it (Supabase auth user id); kept as text, no FK into auth.
  holder text NOT NULL CHECK (length(holder) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'expired')),
  started_at timestamptz NOT NULL DEFAULT now(),
  heartbeat_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  summary jsonb,
  CONSTRAINT migration_runs_year_kind CHECK ((kind = 'finalize') = (year IS NOT NULL)),
  CONSTRAINT migration_runs_ended CHECK ((status = 'running') = (ended_at IS NULL)),
  CONSTRAINT migration_runs_summary_object CHECK (summary IS NULL OR jsonb_typeof(summary) = 'object')
);

CREATE UNIQUE INDEX migration_runs_one_running_per_org
  ON public.migration_runs (org_id) WHERE status = 'running';
CREATE INDEX migration_runs_org_started_idx
  ON public.migration_runs (org_id, started_at DESC);

ALTER TABLE public.migration_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.migration_runs FROM PUBLIC, anon, authenticated, rls_client, service_role;

COMMENT ON TABLE public.migration_runs IS
  'Platform importer runs and finalizes, one row each (playa-0i3qp.11.5.13). At most one running row per org is the import lease. Counts and error codes only in summary. Server-only (dbAdmin).';
