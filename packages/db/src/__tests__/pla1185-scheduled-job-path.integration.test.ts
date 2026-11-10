/**
 * PLA-1185 — runtime check of the switched-off Node scheduled-job path.
 *
 * Text assertions cannot prove a `search_path = ''` function resolves every name,
 * that the readiness gate really skips the POST, or what pg_net would actually send.
 * This suite runs the functions against the migrated schema.
 *
 * The first suite runs in one transaction that is always rolled back. It inserts
 * Vault secrets and lets `_invoke_scheduled_job` queue a pg_net request, but the
 * pg_net worker only reads committed rows, so nothing is ever sent and nothing
 * seeded survives. Nothing here schedules a job: the email-retry warnings that wait
 * for arming run against the migrated alerts function with only its pg_cron probe
 * replaced, inside the same rolled-back transaction.
 *
 * The second suite calls the real `acquireJobLease` / `finishJobRun` through
 * dbAdmin. Those commit, so it uses its own job name and deletes its rows.
 *
 * Runs only under `pnpm test:rls`, which sets REQUIRE_RLS_TESTS and points
 * DATABASE_URL at the local stack. The suites write rows, so a plain `pnpm test`
 * must not run them against whatever DATABASE_URL happens to be in the environment.
 */

import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const hasDb = !!databaseUrl;
const requireRlsTests = !!process.env.REQUIRE_RLS_TESTS;

if (requireRlsTests && !hasDb) {
  throw new Error(
    "REQUIRE_RLS_TESTS is set but DATABASE_URL is not. scripts/test-rls.sh must provision a database " +
      "before running this suite — a silent skip would report success having verified nothing.",
  );
}

const ROLLBACK = "__pla1185_scheduled_job_path_rollback__";
const CAMP = "11851185-0000-4000-8000-0000000000c1";
const ALERT = "cron:scheduled-job-alerts:";
const FUNCTIONS = ["_invoke_scheduled_job(text)", "cron_email_retry()", "cron_scheduled_job_alerts()"];
const KEY = "k".repeat(48);

interface DbError {
  code: string | undefined;
  message: string;
}

interface QueuedRequest {
  url: string;
  headers: Record<string, string>;
  timeout_milliseconds: number;
  body: { invocationId: string; scheduledAt: string };
}

/** Run `statement` in a savepoint and return its error, or null. The transaction survives either way. */
async function errorOf(tx: postgres.TransactionSql, statement: (sp: postgres.TransactionSql) => Promise<unknown>) {
  try {
    await tx.savepoint(statement);
    return null;
  } catch (err) {
    return { code: (err as { code?: string }).code, message: (err as Error).message } satisfies DbError;
  }
}

describe.skipIf(!hasDb || !requireRlsTests)("PLA-1185 scheduled job path SQL (integration)", () => {
  const notices: string[] = [];
  const client = postgres(databaseUrl ?? "", { max: 1, onnotice: (n) => notices.push(n.message) });

  const captured = {
    config: {} as Record<string, string[]>,
    rlsEnabled: false,
    policyCount: -1,
    privileges: {} as Record<string, boolean>,
    exposedCronFunctions: [] as string[],
    emptyLedgerAlerts: [] as string[],
    emptyLedgerAlertsSvc: [] as string[],
    gateNoDue: { notices: [] as string[], queued: -1, queuedSvc: -1 },
    abandonedClaimGate: null as DbError | null,
    missingUrl: null as DbError | null,
    httpUrl: null as DbError | null,
    missingKey: null as DbError | null,
    invalidJobs: [] as (DbError | null)[],
    requests: [] as QueuedRequest[],
    seededAlerts: [] as string[],
    backlogAlerts: [] as string[],
    survivors: [] as { job: string; status: string; age_days: number }[],
    lease: {
      first: 0,
      conflictReturned: -1,
      duplicate: null as DbError | null,
      otherJob: 0,
      afterFinish: 0,
      badJob: null as DbError | null,
      badStatus: null as DbError | null,
      successWithoutFinish: null as DbError | null,
      runningWithFinish: null as DbError | null,
    },
    armed: {
      probeReplaced: false,
      neverRun: [] as string[],
      neverRunMessages: [] as string[],
      noRecentSuccess: [] as string[],
      recentPartial: [] as string[],
      claimOnly: [] as string[],
      claimOnlyMessages: [] as string[],
    },
  };

  const alerts = (messages: string[]) => messages.filter((m) => m.startsWith(ALERT));
  /** The email-retry warning names in `messages`, in order: `email_retry_backlog_stuck`, `never_run`, … */
  const emailRetryAlerts = (messages: string[]) =>
    alerts(messages).flatMap((m) => /^cron:scheduled-job-alerts: email-retry (\S+) \(/.exec(m)?.slice(1) ?? []);

  beforeAll(async () => {
    try {
      await client.begin(async (tx) => {
        // --- migrated definitions and privileges ------------------------------
        const procs = await tx<{ name: string; config: string[] | null }[]>`
          SELECT p.oid::regprocedure::text AS name, p.proconfig AS config FROM pg_proc p
          WHERE p.oid IN (${tx.unsafe(FUNCTIONS.map((f) => `'public.${f}'::regprocedure`).join(", "))})
        `;
        for (const proc of procs) captured.config[proc.name] = proc.config ?? [];

        const [table] = await tx<{ rls: boolean; policies: number }[]>`
          SELECT c.relrowsecurity AS rls,
                 (SELECT count(*)::int FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
          FROM pg_class c WHERE c.oid = 'public.scheduled_job_runs'::regclass
        `;
        captured.rlsEnabled = table.rls;
        captured.policyCount = table.policies;

        for (const role of ["anon", "authenticated", "service_role"]) {
          for (const fn of FUNCTIONS) {
            const [row] = await tx<{ ok: boolean }[]>`
              SELECT has_function_privilege(${role}, ${`public.${fn}`}, 'EXECUTE') AS ok
            `;
            captured.privileges[`${role} ${fn}`] = row.ok;
          }
          const [row] = await tx<{ ok: boolean }[]>`
            SELECT has_table_privilege(${role}, 'public.scheduled_job_runs', 'SELECT') AS ok
          `;
          captured.privileges[`${role} scheduled_job_runs`] = row.ok;
        }

        // Supabase's default privileges grant EXECUTE on new public functions to anon and
        // authenticated, so every cron or invoker SECURITY DEFINER function must revoke it.
        const exposed = await tx<{ entry: string }[]>`
          SELECT r.role || ' ' || p.oid::regprocedure::text AS entry
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
          CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role)
          WHERE n.nspname = 'public'
            AND p.prosecdef
            AND p.proname ~ '^(_invoke_|cron_)'
            AND has_function_privilege(r.role, p.oid, 'EXECUTE')
          ORDER BY 1
        `;
        captured.exposedCronFunctions = exposed.map((e) => e.entry);

        // Start from a known state regardless of what else the local database holds.
        await tx`DELETE FROM public.scheduled_job_runs`;
        await tx`DELETE FROM public.email_retries`;
        await tx`DELETE FROM vault.secrets WHERE name IN ('api_base_url', 'scheduled_jobs_key')`;

        // --- alerts on an empty ledger ---------------------------------------
        notices.length = 0;
        await tx`SELECT public.cron_scheduled_job_alerts()`;
        captured.emptyLedgerAlerts = notices.splice(0);
        await tx`SET LOCAL ROLE service_role`;
        await tx`SELECT public.cron_scheduled_job_alerts()`;
        captured.emptyLedgerAlertsSvc = notices.splice(0);
        await tx`RESET ROLE`;

        // --- gate: nothing due -----------------------------------------------
        // Not due yet, aged out of the 24h window, due but not pending, pending with no time,
        // and a claim taken just now (updated_at defaults to now()).
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${CAMP}, 'PLA-1185 jobs camp', 'pla1185-it-jobs-camp')`;
        await tx`
          INSERT INTO public.email_retries (recipient_address, org_id, status, next_retry_at) VALUES
            ('future@pla1185.test',  ${CAMP}, 'pending',     now() + interval '1 hour'),
            ('aged@pla1185.test',    ${CAMP}, 'pending',     now() - interval '25 hours'),
            ('dead@pla1185.test',    ${CAMP}, 'dead',        now() - interval '1 hour'),
            ('null@pla1185.test',    ${CAMP}, 'pending',     NULL),
            ('claimed@pla1185.test', ${CAMP}, 'in_progress', now() - interval '1 hour')
        `;
        const queueCount = async () =>
          (await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM net.http_request_queue`)[0].n;
        const queuedBefore = await queueCount();
        // Vault is empty here, so reaching the invoker would raise. Returning cleanly proves it was skipped.
        await tx`SELECT public.cron_email_retry()`;
        captured.gateNoDue.notices = notices.splice(0);
        captured.gateNoDue.queued = (await queueCount()) - queuedBefore;
        await tx`SET LOCAL ROLE service_role`;
        await tx`SELECT public.cron_email_retry()`;
        await tx`RESET ROLE`;
        captured.gateNoDue.queuedSvc = (await queueCount()) - queuedBefore;

        // --- gate: only an abandoned claim -----------------------------------
        await tx`
          INSERT INTO public.email_retries (recipient_address, org_id, status, next_retry_at, updated_at)
          VALUES ('abandoned@pla1185.test', ${CAMP}, 'in_progress', now() - interval '2 hours', now() - interval '20 minutes')
        `;
        // Vault is still empty, so an open gate reaches the invoker and raises.
        captured.abandonedClaimGate = await errorOf(tx, (sp) => sp`SELECT public.cron_email_retry()`);
        await tx`DELETE FROM public.email_retries WHERE recipient_address = 'abandoned@pla1185.test'`;

        // --- gate: a due row, secrets missing or unusable --------------------
        await tx`
          INSERT INTO public.email_retries (recipient_address, org_id, status, next_retry_at)
          VALUES ('due@pla1185.test', ${CAMP}, 'pending', now() - interval '1 hour')
        `;
        captured.missingUrl = await errorOf(tx, (sp) => sp`SELECT public.cron_email_retry()`);
        await tx`SELECT vault.create_secret('http://api.pla1185.invalid', 'api_base_url')`;
        captured.httpUrl = await errorOf(tx, (sp) => sp`SELECT public.cron_email_retry()`);
        // Every secret created here has the transaction's created_at, so remove the http row rather
        // than rely on the newest-first ordering to pick the next one.
        await tx`DELETE FROM vault.secrets WHERE name = 'api_base_url'`;
        await tx`SELECT vault.create_secret(${" https://api.pla1185.invalid/ \n"}, 'api_base_url')`;
        captured.missingKey = await errorOf(tx, (sp) => sp`SELECT public.cron_email_retry()`);

        for (const bad of ["Email-Retry", "email-retry/../ping", "e"]) {
          captured.invalidJobs.push(await errorOf(tx, (sp) => sp`SELECT public._invoke_scheduled_job(${bad})`));
        }

        // --- gate: a due row, secrets present (the key padded as a paste can be) --
        await tx`SELECT vault.create_secret(${`${KEY}\n`}, 'scheduled_jobs_key')`;
        const [{ max_id: maxId }] = await tx<{ max_id: string }[]>`
          SELECT coalesce(max(id), 0)::text AS max_id FROM net.http_request_queue
        `;
        await tx`SELECT public.cron_email_retry()`;
        captured.requests = await tx<QueuedRequest[]>`
          SELECT url, headers, timeout_milliseconds, convert_from(body, 'UTF8')::jsonb AS body
          FROM net.http_request_queue WHERE id > ${maxId}::bigint ORDER BY id
        `;

        // --- alerts with a seeded ledger, nothing armed ------------------------
        await tx`
          INSERT INTO public.scheduled_job_runs (job, status, error, started_at, finished_at, lease_expires_at) VALUES
            ('pla1185-it-failed',         'failed',  'boom', now() - interval '10 minutes', now() - interval '9 minutes',  now()),
            ('pla1185-it-stale-failure',  'failed',  'old',  now() - interval '3 hours',    now() - interval '3 hours',    now()),
            ('pla1185-it-recovered',      'failed',  'blip', now() - interval '21 minutes', now() - interval '20 minutes', now()),
            ('pla1185-it-recovered',      'success', NULL,   now() - interval '10 minutes', now() - interval '9 minutes',  now()),
            ('pla1185-it-orphan',         'running', NULL,   now() - interval '20 minutes', NULL, now() - interval '10 minutes'),
            ('pla1185-it-in-flight',      'running', NULL,   now() - interval '30 seconds', NULL, now() + interval '2 minutes'),
            ('pla1185-it-retention',      'success', NULL,   now() - interval '45 days',    now() - interval '45 days',    now()),
            ('pla1185-it-retention',      'success', NULL,   now() - interval '40 days',    now() - interval '40 days',    now()),
            ('pla1185-it-retention',      'failed',  'x',    now() - interval '35 days',    now() - interval '35 days',    now()),
            ('pla1185-it-old-orphan',     'running', NULL,   now() - interval '40 days',    NULL, now() - interval '40 days')
        `;
        notices.length = 0;
        await tx`SELECT public.cron_scheduled_job_alerts()`;
        const seededRun = notices.splice(0);
        captured.seededAlerts = alerts(seededRun).filter((m) => m.includes("pla1185-it-"));
        captured.backlogAlerts = alerts(seededRun).filter((m) => m.includes("email-retry"));
        captured.survivors = await tx<{ job: string; status: string; age_days: number }[]>`
          SELECT job, status, round(extract(epoch FROM now() - started_at) / 86400)::int AS age_days
          FROM public.scheduled_job_runs
          WHERE job IN ('pla1185-it-retention', 'pla1185-it-old-orphan')
          ORDER BY job, started_at
        `;

        // --- lease semantics ----------------------------------------------------
        await tx`DELETE FROM public.scheduled_job_runs`;
        const insertRunning = (sp: postgres.TransactionSql, job: string) => sp`
          INSERT INTO public.scheduled_job_runs (job, lease_expires_at)
          VALUES (${job}, now() + interval '2 minutes')
          ON CONFLICT DO NOTHING
          RETURNING id
        `;
        captured.lease.first = (await insertRunning(tx, "pla1185-it-lease")).length;
        captured.lease.conflictReturned = (await insertRunning(tx, "pla1185-it-lease")).length;
        captured.lease.duplicate = await errorOf(
          tx,
          (sp) => sp`INSERT INTO public.scheduled_job_runs (job, lease_expires_at) VALUES ('pla1185-it-lease', now())`,
        );
        captured.lease.otherJob = (await insertRunning(tx, "pla1185-it-lease-other")).length;
        await tx`
          UPDATE public.scheduled_job_runs SET status = 'success', finished_at = now()
          WHERE job = 'pla1185-it-lease' AND status = 'running'
        `;
        captured.lease.afterFinish = (await insertRunning(tx, "pla1185-it-lease")).length;

        captured.lease.badJob = await errorOf(
          tx,
          (sp) => sp`INSERT INTO public.scheduled_job_runs (job, lease_expires_at) VALUES ('Email_Retry', now())`,
        );
        captured.lease.badStatus = await errorOf(
          tx,
          (sp) => sp`
            INSERT INTO public.scheduled_job_runs (job, status, finished_at, lease_expires_at)
            VALUES ('pla1185-it-status', 'succeeded', now(), now())
          `,
        );
        captured.lease.successWithoutFinish = await errorOf(
          tx,
          (sp) => sp`
            INSERT INTO public.scheduled_job_runs (job, status, lease_expires_at)
            VALUES ('pla1185-it-status', 'success', now())
          `,
        );
        captured.lease.runningWithFinish = await errorOf(
          tx,
          (sp) => sp`
            INSERT INTO public.scheduled_job_runs (job, status, finished_at, lease_expires_at)
            VALUES ('pla1185-it-status', 'running', now(), now())
          `,
        );

        // --- alerts as if email-retry were armed --------------------------------
        // Nothing may be scheduled, even inside this rolled-back transaction. So the armed branches
        // run against the migrated definition, read back from the database, with only its pg_cron
        // probe replaced by `true`. The replacement rolls back with everything else.
        const [{ def }] = await tx<{ def: string }[]>`
          SELECT pg_get_functiondef('public.cron_scheduled_job_alerts()'::regprocedure) AS def
        `;
        const armedProbe =
          /SELECT EXISTS \(\s*SELECT 1 FROM cron\.job j WHERE j\.jobname = 'cron-email-retry' AND j\.active\s*\) INTO email_retry_armed;/;
        captured.armed.probeReplaced = armedProbe.test(def);
        await tx.unsafe(def.replace(armedProbe, "email_retry_armed := true;"));

        const runArmed = async () => {
          notices.length = 0;
          await tx`SELECT public.cron_scheduled_job_alerts()`;
          return alerts(notices.splice(0));
        };

        await tx`DELETE FROM public.scheduled_job_runs`;
        await tx`DELETE FROM public.email_retries`;
        // Overdue 10m (not yet stuck), 1h (stuck), 2 days (aged out) and 8 days (past reporting).
        await tx`
          INSERT INTO public.email_retries (recipient_address, org_id, status, next_retry_at) VALUES
            ('fresh@pla1185.test',   ${CAMP}, 'pending', now() - interval '10 minutes'),
            ('stuck@pla1185.test',   ${CAMP}, 'pending', now() - interval '1 hour'),
            ('aged@pla1185.test',    ${CAMP}, 'pending', now() - interval '2 days'),
            ('ancient@pla1185.test', ${CAMP}, 'pending', now() - interval '8 days')
        `;
        captured.armed.neverRunMessages = await runArmed();
        captured.armed.neverRun = emailRetryAlerts(captured.armed.neverRunMessages);

        await tx`
          INSERT INTO public.scheduled_job_runs (job, status, started_at, finished_at, lease_expires_at)
          VALUES ('email-retry', 'success', now() - interval '2 hours', now() - interval '2 hours', now())
        `;
        captured.armed.noRecentSuccess = emailRetryAlerts(await runArmed());

        await tx`
          INSERT INTO public.scheduled_job_runs (job, status, started_at, finished_at, lease_expires_at)
          VALUES ('email-retry', 'partial', now() - interval '2 minutes', now() - interval '1 minute', now())
        `;
        captured.armed.recentPartial = emailRetryAlerts(await runArmed());

        // Only claims left, one unreleased for 40 minutes and one live, and no run recorded.
        await tx`DELETE FROM public.email_retries`;
        await tx`DELETE FROM public.scheduled_job_runs`;
        await tx`
          INSERT INTO public.email_retries (recipient_address, org_id, status, next_retry_at, updated_at) VALUES
            ('claim-stuck@pla1185.test', ${CAMP}, 'in_progress', now() - interval '3 hours', now() - interval '40 minutes'),
            ('claim-live@pla1185.test',  ${CAMP}, 'in_progress', now() - interval '3 hours', now() - interval '5 minutes')
        `;
        captured.armed.claimOnlyMessages = await runArmed();
        captured.armed.claimOnly = emailRetryAlerts(captured.armed.claimOnlyMessages);

        throw new Error(ROLLBACK);
      });
    } catch (err) {
      if (!(err instanceof Error && err.message === ROLLBACK)) throw err;
    }
  });

  afterAll(async () => {
    await client.end();
  });

  it("the database carries the migrated definitions (empty search_path, RLS on, no policies)", () => {
    // Without this, a stale local schema would make every assertion below fail for the wrong reason.
    expect(Object.keys(captured.config).sort()).toEqual([
      "_invoke_scheduled_job(text)",
      "cron_email_retry()",
      "cron_scheduled_job_alerts()",
    ]);
    for (const config of Object.values(captured.config)) expect(config).toEqual(['search_path=""']);
    expect(captured.rlsEnabled).toBe(true);
    expect(captured.policyCount).toBe(0);
  });

  it("only service_role can execute the functions or read the ledger", () => {
    for (const [key, allowed] of Object.entries(captured.privileges)) {
      expect(allowed, key).toBe(key.startsWith("service_role "));
    }
    expect(Object.keys(captured.privileges)).toHaveLength(12);
  });

  it("no public _invoke_* or cron_* SECURITY DEFINER function is executable by anon or authenticated", () => {
    expect(captured.exposedCronFunctions).toEqual([]);
  });

  it("alerts run cleanly on an empty ledger, as the owner and as service_role, and say nothing", () => {
    expect(alerts(captured.emptyLedgerAlerts)).toEqual([]);
    expect(alerts(captured.emptyLedgerAlertsSvc)).toEqual([]);
  });

  it("the gate returns without invoking when no pending retry is due inside the 24h window and no claim is abandoned", () => {
    expect(captured.gateNoDue.notices).toEqual([]);
    expect(captured.gateNoDue.queued).toBe(0);
    expect(captured.gateNoDue.queuedSvc).toBe(0);
  });

  it("a claim abandoned for over 15 minutes opens the gate on its own", () => {
    expect(captured.abandonedClaimGate?.message).toBe(
      "_invoke_scheduled_job(email-retry): missing Vault secret api_base_url",
    );
  });

  it("with a due row, the invoker fails closed on each missing Vault secret and on a non-https URL", () => {
    expect(captured.missingUrl?.message).toBe("_invoke_scheduled_job(email-retry): missing Vault secret api_base_url");
    expect(captured.httpUrl?.message).toBe("_invoke_scheduled_job(email-retry): api_base_url must be https");
    expect(captured.missingKey?.message).toBe(
      "_invoke_scheduled_job(email-retry): missing Vault secret scheduled_jobs_key",
    );
  });

  it("the invoker rejects job names outside the pattern", () => {
    expect(captured.invalidJobs.map((e) => e?.message)).toEqual([
      "_invoke_scheduled_job(Email-Retry): invalid job name",
      "_invoke_scheduled_job(email-retry/../ping): invalid job name",
      "_invoke_scheduled_job(e): invalid job name",
    ]);
  });

  it("with a due row and both secrets, queues exactly one POST, with padded Vault values trimmed", () => {
    expect(captured.requests).toHaveLength(1);
    const [request] = captured.requests;

    expect(request.url).toBe("https://api.pla1185.invalid/api/internal/jobs/email-retry");
    expect(request.headers).toEqual({ Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" });
    expect(request.timeout_milliseconds).toBe(60000);
    expect(Object.keys(request.body).sort()).toEqual(["invocationId", "scheduledAt"]);
    expect(request.body.invocationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(request.body.scheduledAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(request.body.scheduledAt).toISOString()).toBe(request.body.scheduledAt);
  });

  it("warns on a recent failure and on orphaned leases, and not on stale, recovered or in-flight runs", () => {
    expect(captured.seededAlerts).toHaveLength(3);
    expect(captured.seededAlerts[0]).toMatch(
      /^cron:scheduled-job-alerts: pla1185-it-failed run_failed \(finished .+: boom\)$/,
    );
    expect(captured.seededAlerts[1]).toMatch(/^cron:scheduled-job-alerts: pla1185-it-old-orphan run_orphaned \(run /);
    expect(captured.seededAlerts[2]).toMatch(/^cron:scheduled-job-alerts: pla1185-it-orphan run_orphaned \(run /);
  });

  it("says nothing about the email backlog while email-retry is not armed", () => {
    // The seeded data holds a row overdue by 1h (stuck band) and one due 25h ago (aged-out band).
    expect(captured.backlogAlerts).toEqual([]);
  });

  it("prunes runs older than 30 days but keeps running rows and each job's latest success and latest finished run", () => {
    expect(captured.survivors).toEqual([
      { job: "pla1185-it-old-orphan", status: "running", age_days: 40 },
      { job: "pla1185-it-retention", status: "success", age_days: 40 },
      { job: "pla1185-it-retention", status: "failed", age_days: 35 },
    ]);
  });

  it("allows one running row per job: a second conflicts, other jobs and finished runs do not", () => {
    expect(captured.lease.first).toBe(1);
    expect(captured.lease.conflictReturned).toBe(0);
    expect(captured.lease.duplicate?.code).toBe("23505");
    expect(captured.lease.duplicate?.message).toContain("scheduled_job_runs_one_running_per_job");
    expect(captured.lease.otherJob).toBe(1);
    expect(captured.lease.afterFinish).toBe(1);
  });

  it("rejects bad job names, unknown statuses, and a finish time that disagrees with the status", () => {
    expect(captured.lease.badJob?.message).toContain("scheduled_job_runs_job_check");
    expect(captured.lease.badStatus?.message).toContain("scheduled_job_runs_status_check");
    expect(captured.lease.successWithoutFinish?.message).toContain("scheduled_job_runs_finished_check");
    expect(captured.lease.runningWithFinish?.message).toContain("scheduled_job_runs_finished_check");
    for (const err of [
      captured.lease.badJob,
      captured.lease.badStatus,
      captured.lease.successWithoutFinish,
      captured.lease.runningWithFinish,
    ]) {
      expect(err?.code).toBe("23514");
    }
  });

  describe("once email-retry is armed", () => {
    it("ran the migrated body: the pg_cron probe was found and replaced", () => {
      expect(captured.armed.probeReplaced).toBe(true);
    });

    it("rows overdue and no run ever recorded: stuck and aged-out backlog, then never_run", () => {
      expect(captured.armed.neverRun).toEqual([
        "email_retry_backlog_stuck",
        "email_retry_backlog_aged_out",
        "never_run",
      ]);
      const [stuck, agedOut, neverRun] = captured.armed.neverRunMessages;
      // One row in each band: the row overdue 10 minutes is not stuck yet, the one due 8 days ago is no longer reported.
      expect(stuck).toMatch(
        /email_retry_backlog_stuck \(1 rows pending, overdue by 30m-24h .*; top camps: pla1185-it-jobs-camp: 1\)$/,
      );
      expect(agedOut).toMatch(/email_retry_backlog_aged_out \(1 rows pending, due 1-7 days ago /);
      expect(neverRun).toMatch(/never_run \(armed, 1 rows overdue, no scheduled_job_runs row;/);
    });

    it("a success two hours ago: no_recent_success instead of never_run", () => {
      expect(captured.armed.noRecentSuccess).toEqual([
        "email_retry_backlog_stuck",
        "email_retry_backlog_aged_out",
        "no_recent_success",
      ]);
    });

    it("a partial run two minutes ago: only the backlog warnings", () => {
      expect(captured.armed.recentPartial).toEqual(["email_retry_backlog_stuck", "email_retry_backlog_aged_out"]);
    });

    it("an unreleased claim alone is reported and owes a run; a live claim is not counted", () => {
      expect(captured.armed.claimOnly).toEqual(["email_retry_claims_stuck", "never_run"]);
      expect(captured.armed.claimOnlyMessages[0]).toMatch(/email_retry_claims_stuck \(1 rows claimed in_progress /);
      expect(captured.armed.claimOnlyMessages[1]).toMatch(/never_run \(armed, 1 rows overdue,/);
    });
  });
});

describe.skipIf(!hasDb || !requireRlsTests)("PLA-1185 run ledger helpers (integration)", () => {
  const JOB = "pla1185-it-ledger";
  const LEASE_MS = 120_000;
  const client = postgres(databaseUrl ?? "", { max: 1 });
  let ledger: typeof import("../scheduled-job-runs");

  beforeAll(async () => {
    // Imported here, not at the top: the client module needs DATABASE_URL, which a skipped run may lack.
    ledger = await import("../scheduled-job-runs");
    await client`DELETE FROM public.scheduled_job_runs WHERE job = ${JOB}`;
  }, 30_000);

  afterAll(async () => {
    await client`DELETE FROM public.scheduled_job_runs WHERE job = ${JOB}`;
    await client.end();
    const { dbAdmin } = await import("../client");
    // dbAdmin is typed as the query API alone, because callers pass transactions where it is
    // expected. drizzle() still hangs its postgres.js pool off it as $client.
    const pool: Sql = Reflect.get(dbAdmin, "$client");
    await pool.end();
  });

  it("acquires, refuses an overlapping run, reaps an expired lease and records the outcome", async () => {
    const first = await ledger.acquireJobLease(JOB, randomUUID(), LEASE_MS);
    expect(first).toEqual(expect.any(String));
    expect(await ledger.acquireJobLease(JOB, randomUUID(), LEASE_MS)).toBeNull();

    await client`UPDATE public.scheduled_job_runs SET lease_expires_at = now() - interval '1 second' WHERE id = ${first}`;
    const invocationId = randomUUID();
    const second = await ledger.acquireJobLease(JOB, invocationId, LEASE_MS);
    expect(second).toEqual(expect.any(String));
    expect(second).not.toBe(first);

    await expect(ledger.finishJobRun(first as string, "success", {})).rejects.toThrow(/is not running/);
    await ledger.finishJobRun(second as string, "partial", { sent: 3, deferred: 1 });

    const rows = await client<
      {
        id: string;
        status: string;
        error: string | null;
        stats: Record<string, unknown>;
        invocation_id: string | null;
        finished: boolean;
        lease_seconds: number;
      }[]
    >`
      SELECT id, status, error, stats, invocation_id, finished_at IS NOT NULL AS finished,
             round(extract(epoch FROM lease_expires_at - started_at))::int AS lease_seconds
      FROM public.scheduled_job_runs WHERE job = ${JOB} ORDER BY started_at
    `;
    const byId = new Map(rows.map((row) => [row.id, row]));

    expect(rows).toHaveLength(2);
    expect(byId.get(first as string)).toMatchObject({ status: "failed", error: "lease_expired", finished: true });
    expect(byId.get(second as string)).toMatchObject({
      status: "partial",
      error: null,
      stats: { sent: 3, deferred: 1 },
      invocation_id: invocationId,
      finished: true,
      lease_seconds: LEASE_MS / 1000,
    });
  });

  it("lets exactly one of two concurrent acquires win", async () => {
    await client`DELETE FROM public.scheduled_job_runs WHERE job = ${JOB}`;

    const results = await Promise.all([
      ledger.acquireJobLease(JOB, randomUUID(), LEASE_MS),
      ledger.acquireJobLease(JOB, randomUUID(), LEASE_MS),
    ]);

    expect(results.filter((id) => id !== null)).toHaveLength(1);
  });

  it("rejects a job name the table CHECK does not allow", async () => {
    await expect(ledger.acquireJobLease("Email_Retry", randomUUID(), LEASE_MS)).rejects.toThrow();
  });
});
