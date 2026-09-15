/**
 * PLA-1185 — structural coverage for the switched-off Node scheduled-job path.
 *
 * The migration must arm nothing, keep the Edge worker key out of the new invoker,
 * fail closed on missing or unsafe secrets, fail open in the readiness gate, and give
 * the alerts a branch for every silent failure mode. Execution is covered by
 * pla1185-scheduled-job-path.integration.test.ts under `pnpm test:rls`; this suite
 * guards the SQL text, and that the Drizzle model matches the table.
 */

import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { scheduledJobRuns } from "../schema/scheduled-jobs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO_ROOT = join(__dirname, "../../../..");
const MIGRATION = join(REPO_ROOT, "supabase/migrations/20260914030000_pla1185_scheduled_job_path.sql");
const REVOKE_MIGRATION = join(
  REPO_ROOT,
  "supabase/migrations/20260914031000_pla1185_revoke_browser_execute_on_cron_functions.sql",
);

const raw = readFileSync(MIGRATION, "utf8");
// Strip `--` comment lines: the comments explain what the migration deliberately
// avoids, and asserting on raw text would fail on the explanation.
const code = raw
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

const retryConfig = readFileSync(join(REPO_ROOT, "packages/portal-data/src/email/retry-config.ts"), "utf8");

function functionBody(signature: string): string {
  const start = code.indexOf(`CREATE OR REPLACE FUNCTION public.${signature}`);
  expect(start, `missing definition of public.${signature}`).toBeGreaterThanOrEqual(0);
  const end = code.indexOf("$$;", start);
  expect(end, `unterminated body for public.${signature}`).toBeGreaterThan(start);
  return code.slice(start, end);
}

const JOB_NAME_PATTERN = "^[a-z][a-z0-9-]{1,62}$";

const FUNCTIONS = [
  {
    name: "_invoke_scheduled_job",
    definition: "_invoke_scheduled_job(p_job text)",
    grant: "_invoke_scheduled_job(text)",
  },
  { name: "cron_email_retry", definition: "cron_email_retry()", grant: "cron_email_retry()" },
  {
    name: "cron_scheduled_job_alerts",
    definition: "cron_scheduled_job_alerts()",
    grant: "cron_scheduled_job_alerts()",
  },
] as const;

const PG_CATALOG_BUILTINS = [
  "now",
  "count",
  "min",
  "max",
  "sum",
  "string_agg",
  "row_number",
  "btrim",
  "rtrim",
  "jsonb_build_object",
  "gen_random_uuid",
  "to_char",
];

describe("PLA-1185 scheduled job path migration", () => {
  describe("arms nothing", () => {
    it("never touches pg_cron scheduling, even in comments", () => {
      expect(raw).not.toMatch(/cron\.(?:un)?schedule/i);
    });

    it("writes no Vault secret", () => {
      expect(raw).not.toMatch(/vault\.create_secret|INSERT INTO vault/i);
    });
  });

  describe("scheduled_job_runs", () => {
    it("constrains job names and uses the bm_sync_runs status vocabulary plus partial", () => {
      expect(code).toMatch(/CREATE TABLE IF NOT EXISTS public\.scheduled_job_runs \(/);
      expect(code).toContain(`CONSTRAINT scheduled_job_runs_job_check    CHECK (job ~ '${JOB_NAME_PATTERN}')`);
      expect(code).toContain(
        "CONSTRAINT scheduled_job_runs_status_check CHECK (status = ANY (ARRAY['running', 'success', 'partial', 'failed']::text[]))",
      );
      expect(code).not.toMatch(/'succeeded'/);
      expect(code).toContain(
        "CONSTRAINT scheduled_job_runs_finished_check CHECK ((status = 'running') = (finished_at IS NULL))",
      );
      expect(code).toMatch(/lease_expires_at timestamptz NOT NULL,/);
      expect(code).toMatch(/stats\s+jsonb\s+NOT NULL DEFAULT '\{\}'::jsonb,/);
    });

    it("makes the running row a per-job lease and indexes the latest-run read", () => {
      expect(code).toMatch(
        /CREATE UNIQUE INDEX IF NOT EXISTS scheduled_job_runs_one_running_per_job\s+ON public\.scheduled_job_runs \(job\) WHERE status = 'running';/,
      );
      expect(code).toMatch(
        /CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job_started\s+ON public\.scheduled_job_runs \(job, started_at DESC\);/,
      );
      expect(raw.match(/-- squawk-ignore require-concurrent-index-creation\nCREATE (?:UNIQUE )?INDEX/g)).toHaveLength(
        2,
      );
    });

    it("is deny-all for browser roles: RLS on, no policies, grants dropped", () => {
      expect(code).toMatch(/ALTER TABLE public\.scheduled_job_runs ENABLE ROW LEVEL SECURITY;/);
      expect(code).not.toMatch(/CREATE POLICY/i);
      expect(code).toMatch(/REVOKE ALL ON public\.scheduled_job_runs FROM anon, authenticated;/);
    });

    it("matches the Drizzle model", () => {
      const config = getTableConfig(scheduledJobRuns);

      expect(config.name).toBe("scheduled_job_runs");
      expect(config.enableRLS).toBe(true);
      expect(config.columns.map((column) => column.name).sort()).toEqual(
        [
          "id",
          "job",
          "invocation_id",
          "status",
          "stats",
          "error",
          "started_at",
          "finished_at",
          "lease_expires_at",
        ].sort(),
      );
      expect(config.columns.find((column) => column.name === "lease_expires_at")?.notNull).toBe(true);
      expect(config.checks.map((check) => check.name).sort()).toEqual([
        "scheduled_job_runs_finished_check",
        "scheduled_job_runs_job_check",
        "scheduled_job_runs_status_check",
      ]);

      const lease = config.indexes.find((index) => index.config.name === "scheduled_job_runs_one_running_per_job");
      expect(lease?.config.unique).toBe(true);
      expect(lease?.config.where).toBeDefined();
      expect(config.indexes.map((index) => index.config.name)).toContain("idx_scheduled_job_runs_job_started");
    });
  });

  describe.each(FUNCTIONS)("$name", ({ definition }) => {
    it("runs SECURITY DEFINER with an empty search_path", () => {
      expect(functionBody(definition)).toMatch(
        /RETURNS void\s+LANGUAGE plpgsql\s+SECURITY DEFINER\s+SET search_path = ''/,
      );
    });

    it("schema-qualifies every relation and builtin", () => {
      const body = functionBody(definition);
      const unqualified = [...body.matchAll(/\b(?:FROM|JOIN)\s+(?![a-z_]+\.)([a-z_]\w*)/gi)].map((m) => m[1]);
      expect(unqualified).toEqual([]);
      for (const builtin of PG_CATALOG_BUILTINS) {
        expect(body, `unqualified ${builtin}()`).not.toMatch(new RegExp(`(?<![.\\w])${builtin}\\(`, "i"));
      }
    });
  });

  describe("_invoke_scheduled_job", () => {
    const body = functionBody("_invoke_scheduled_job(p_job text)");

    it("rejects a job name that fails the same pattern as the table CHECK", () => {
      expect(body).toContain(`IF p_job IS NULL OR p_job !~ '${JOB_NAME_PATTERN}' THEN`);
      expect(body).toMatch(/RAISE EXCEPTION '_invoke_scheduled_job\(%\): invalid job name', p_job;/);
    });

    it("reads its own Vault secrets, newest row first and trimmed, and fails closed when either is missing", () => {
      expect(body).toContain(
        "SELECT pg_catalog.btrim(decrypted_secret, E' \\t\\r\\n') INTO v_url FROM vault.decrypted_secrets",
      );
      expect(body).toContain(
        "SELECT pg_catalog.btrim(decrypted_secret, E' \\t\\r\\n') INTO v_key FROM vault.decrypted_secrets",
      );
      expect(body).toMatch(/WHERE name = 'api_base_url' ORDER BY created_at DESC LIMIT 1;/);
      expect(body).toMatch(/WHERE name = 'scheduled_jobs_key' ORDER BY created_at DESC LIMIT 1;/);
      expect(body).toMatch(/RAISE EXCEPTION '_invoke_scheduled_job\(%\): missing Vault secret api_base_url', p_job;/);
      expect(body).toMatch(
        /RAISE EXCEPTION '_invoke_scheduled_job\(%\): missing Vault secret scheduled_jobs_key', p_job;/,
      );
    });

    it("refuses an api_base_url that is not https before anything is sent", () => {
      expect(body).toMatch(
        /IF v_url !~\* '\^https:\/\/' THEN\s+RAISE EXCEPTION '_invoke_scheduled_job\(%\): api_base_url must be https', p_job;/,
      );
      expect(body.indexOf("api_base_url must be https")).toBeLessThan(body.indexOf("net.http_post"));
    });

    it("never reuses the Edge worker's URL, key or header convention", () => {
      expect(code).not.toMatch(/queue_worker_key/);
      expect(code).not.toMatch(/project_url/);
      expect(code).not.toMatch(/\/functions\/v1\//);
      expect(code).not.toMatch(/'apikey'/);
    });

    it("POSTs to the internal jobs route with a Bearer key, an invocation id and an explicit timeout", () => {
      expect(body).toMatch(/SELECT net\.http_post\(/);
      expect(body).toContain("url := pg_catalog.rtrim(v_url, '/') || '/api/internal/jobs/' || p_job,");
      expect(body).toMatch(
        /headers := pg_catalog\.jsonb_build_object\(\s+'Authorization', 'Bearer ' \|\| v_key,\s+'Content-Type', 'application\/json'\s+\),/,
      );
      expect(body).toMatch(/'invocationId', pg_catalog\.gen_random_uuid\(\),/);
      expect(body).toMatch(
        /'scheduledAt', pg_catalog\.to_char\(pg_catalog\.now\(\) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS\.MS"Z"'\)/,
      );
      expect(body).toMatch(/timeout_milliseconds := 60000/);
    });

    it("raises when pg_net does not return a request id", () => {
      expect(body).toMatch(
        /IF v_req IS NULL THEN\s+RAISE EXCEPTION '_invoke_scheduled_job\(%\): pg_net did not enqueue the request', p_job;/,
      );
    });
  });

  describe("cron_email_retry", () => {
    const body = functionBody("cron_email_retry()");

    it("skips the POST only when no pending retry is due inside the 24-hour window and no claim is abandoned", () => {
      expect(body).toMatch(
        /SELECT 1 FROM public\.email_retries r\s+WHERE r\.status = 'pending'\s+AND r\.next_retry_at <= pg_catalog\.now\(\)\s+AND r\.next_retry_at > pg_catalog\.now\(\) - interval '24 hours'\s+\) OR EXISTS \(/,
      );
      expect(body).toMatch(
        /\) OR EXISTS \(\s+SELECT 1 FROM public\.email_retries r\s+WHERE r\.status = 'in_progress'\s+AND r\.updated_at < pg_catalog\.now\(\) - interval '15 minutes'\s+\) INTO v_has_work;/,
      );
      expect(body).toMatch(/IF v_has_work IS NOT TRUE THEN\s+RETURN;/);
    });

    it("fails open: a probe error warns and still invokes", () => {
      expect(body).toMatch(
        /EXCEPTION WHEN OTHERS THEN\s+RAISE WARNING 'cron:email-retry: readiness probe failed \(%\), invoking anyway', SQLERRM;\s+END;/,
      );
      const invoke = body.indexOf("PERFORM public._invoke_scheduled_job('email-retry');");
      expect(invoke).toBeGreaterThan(body.indexOf("invoking anyway"));
    });

    it("goes through the invoker rather than calling pg_net itself", () => {
      expect(body).not.toMatch(/net\.http_post/);
    });

    it("uses the executor's automatic window, so the gate never POSTs for rows the executor skips", () => {
      expect(retryConfig).toMatch(/export const RETRY_AUTO_WINDOW_MS = 24 \* 60 \* 60 \* 1000;/);
      expect(body).toMatch(/interval '24 hours'/);
    });

    it("opens for a claim only once the executor would release it", () => {
      expect(retryConfig).toMatch(/export const RETRY_CLAIM_TIMEOUT_MS = 15 \* 60 \* 1000;/);
      expect(body).toMatch(/r\.updated_at < pg_catalog\.now\(\) - interval '15 minutes'/);
    });
  });

  describe("cron_scheduled_job_alerts", () => {
    const body = functionBody("cron_scheduled_job_alerts()");

    it("uses the same 24-hour automatic window as the gate", () => {
      expect(body).toMatch(/auto_window constant interval := interval '24 hours';/);
      expect(body).toMatch(/stuck_after constant interval := interval '30 minutes';/);
      expect(body).toMatch(/aged_out_reported_until constant interval := interval '7 days';/);
      expect(body).toMatch(/failed_within constant interval := interval '2 hours';/);
    });

    it("treats a job as armed only when its pg_cron entry exists and is active", () => {
      expect(body).toMatch(
        /SELECT EXISTS \(\s+SELECT 1 FROM cron\.job j WHERE j\.jobname = 'cron-email-retry' AND j\.active\s+\) INTO email_retry_armed;/,
      );
    });

    it("reports stuck backlog, recently aged-out backlog and unreleased claims, once armed", () => {
      expect(body).toMatch(
        /\('email_retry_backlog_stuck', 'pending'::public\.email_retry_status, stuck_after, auto_window,/,
      );
      expect(body).toMatch(
        /\('email_retry_backlog_aged_out', 'pending'::public\.email_retry_status, auto_window, aged_out_reported_until,/,
      );
      expect(body).toMatch(
        /\('email_retry_claims_stuck', 'in_progress'::public\.email_retry_status, stuck_after, NULL::interval,/,
      );
      expect(body).toMatch(
        /WHERE r\.status = band\.status\s+AND CASE WHEN r\.status = 'in_progress' THEN r\.updated_at ELSE r\.next_retry_at END <= band\.due_at_or_before\s+AND \(band\.due_after IS NULL\s+OR CASE WHEN r\.status = 'in_progress' THEN r\.updated_at ELSE r\.next_retry_at END > band\.due_after\)/,
      );
      expect(body).toMatch(
        /IF email_retry_armed AND rows_due > 0 THEN\s+RAISE WARNING 'cron:scheduled-job-alerts: email-retry % \(/,
      );
    });

    it("counts stuck backlog and unreleased claims as owing a run", () => {
      expect(body).toMatch(
        /IF band\.name IN \('email_retry_backlog_stuck', 'email_retry_claims_stuck'\) THEN\s+email_retry_stuck := email_retry_stuck \+ COALESCE\(rows_due, 0\);/,
      );
    });

    it("reports a job that is owed a run but has never recorded one, or has no recent success", () => {
      expect(body).toMatch(
        /IF email_retry_armed AND email_retry_stuck > 0 THEN\s+IF last_run_at IS NULL THEN\s+RAISE WARNING 'cron:scheduled-job-alerts: email-retry never_run \(/,
      );
      expect(body).toMatch(
        /ELSIF last_success_at IS NULL OR last_success_at < pg_catalog\.now\(\) - stuck_after THEN\s+RAISE WARNING 'cron:scheduled-job-alerts: email-retry no_recent_success \(/,
      );
      expect(body).toMatch(/pg_catalog\.max\(r\.finished_at\) FILTER \(WHERE r\.status IN \('success', 'partial'\)\)/);
    });

    it("reports a recent failed run for any job", () => {
      expect(body).toMatch(
        /IF run\.status = 'failed' AND run\.finished_at >= pg_catalog\.now\(\) - failed_within THEN/,
      );
      expect(body).toMatch(/RAISE WARNING 'cron:scheduled-job-alerts: % run_failed \(/);
    });

    it("reports a run still running past its lease", () => {
      expect(body).toMatch(/WHERE r\.status = 'running'\s+AND r\.lease_expires_at < pg_catalog\.now\(\)/);
      expect(body).toMatch(/RAISE WARNING 'cron:scheduled-job-alerts: % run_orphaned \(/);
    });

    it("prunes runs older than 30 days but keeps running rows and each job's latest success and latest finished run", () => {
      expect(body).toMatch(/keep_runs_for constant interval := interval '30 days';/);
      expect(body).toMatch(
        /DELETE FROM public\.scheduled_job_runs r\s+WHERE r\.started_at < pg_catalog\.now\(\) - keep_runs_for\s+AND r\.status <> 'running'\s+AND r\.id NOT IN \(/,
      );
      expect(body).toMatch(
        /\(SELECT DISTINCT ON \(s\.job\) s\.id\s+FROM public\.scheduled_job_runs s\s+WHERE s\.status IN \('success', 'partial'\)\s+ORDER BY s\.job, s\.started_at DESC\)\s+UNION ALL\s+\(SELECT DISTINCT ON \(s\.job\) s\.id\s+FROM public\.scheduled_job_runs s\s+WHERE s\.status <> 'running'\s+ORDER BY s\.job, s\.started_at DESC\)\s+\);/,
      );
    });

    it("logs the failure and re-raises", () => {
      expect(body).toMatch(
        /EXCEPTION WHEN OTHERS THEN\s+RAISE WARNING 'cron:scheduled-job-alerts FAILED: % \(SQLSTATE: %\)', SQLERRM, SQLSTATE;\s+RAISE;/,
      );
    });
  });

  it.each(FUNCTIONS)("$name is executable by service_role only", ({ grant }) => {
    const escaped = grant.replace(/[()]/g, "\\$&");
    expect(code).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${escaped} FROM PUBLIC, anon, authenticated;`));
    expect(code).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${escaped} TO service_role;`));
  });

  it("grants nothing to browser roles", () => {
    expect(code).not.toMatch(/GRANT [^;]* TO [^;]*\b(?:anon|authenticated|PUBLIC)\b/i);
  });
});

describe("PLA-1185 revoke browser EXECUTE on older cron functions", () => {
  const revoke = readFileSync(REVOKE_MIGRATION, "utf8");

  it("schedules nothing", () => {
    expect(revoke).not.toMatch(/cron\.(?:un)?schedule/i);
  });

  it.each([
    "_invoke_queue_worker(text)",
    "_invoke_ses_events()",
    "cron_stale_bookings()",
    "cron_draft_cleanup()",
    "cron_bm_sync_alerts()",
    "cron_bm_embedding_alerts()",
  ])("revokes %s from anon and authenticated", (fn) => {
    expect(revoke).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM anon, authenticated;`);
  });

  it("leaves service_role's EXECUTE alone", () => {
    expect(revoke).not.toMatch(/^\s*(?:REVOKE|GRANT)[^;]*service_role/im);
  });
});
