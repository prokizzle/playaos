import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const broadcastPreparation = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/email/broadcast-preparation", () => ({
  processBroadcastPreparation: broadcastPreparation,
}));

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const { acquireJobLease, finishJobRun, processDueRetries, captureException, loggerInfo, loggerError } = vi.hoisted(
  () => ({
    acquireJobLease: vi.fn(),
    finishJobRun: vi.fn(),
    processDueRetries: vi.fn(),
    captureException: vi.fn(),
    loggerInfo: vi.fn(),
    loggerError: vi.fn(),
  }),
);

vi.mock("@playa-os/db", () => ({ acquireJobLease, finishJobRun }));

vi.mock("@playa-os/portal-data/email/retry-executor", () => ({ processDueRetries }));

vi.mock("../../lib/sentry", () => ({ captureException }));

vi.mock("../../lib/logger", () => ({
  logger: {
    info: (...args: unknown[]) => loggerInfo(...args),
    warn: vi.fn(),
    error: (...args: unknown[]) => loggerError(...args),
  },
}));

import { scheduledJobs } from "../../jobs/registry";
import { internalJobs, PG_NET_TIMEOUT_MS, ROUTE_MAX_DURATION_SECONDS, SCHEDULED_JOB_LEASE_MS } from "./jobs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const KEY = "k".repeat(40);
const INVOCATION_ID = "5f0c6f7e-8a4b-4c1d-9e2f-3a4b5c6d7e8f";
const VALID_BODY = { invocationId: INVOCATION_ID, scheduledAt: "2026-09-14T03:30:30.732Z" };

function postJob(job: string, body: unknown = VALID_BODY, authorization = `Bearer ${KEY}`) {
  return internalJobs.request(`/${job}`, {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/internal/jobs/:job", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SCHEDULED_JOBS_KEY", KEY);
    acquireJobLease.mockResolvedValue("run-1");
    finishJobRun.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("requires a strict target only for broadcast preparation", async () => {
    for (const body of [VALID_BODY, { ...VALID_BODY, target: { orgId: "invalid", broadcastId: "invalid" } }]) {
      expect((await postJob("broadcast-preparation", body)).status).toBe(400);
    }
    const target = {
      orgId: "11111111-1111-4111-8111-111111111111",
      broadcastId: "22222222-2222-4222-8222-222222222222",
    };
    expect((await postJob("ping", { ...VALID_BODY, target })).status).toBe(400);
    expect(acquireJobLease).not.toHaveBeenCalled();
    broadcastPreparation.mockResolvedValue({ done: false, progressed: true, prepared: 20 });
    const res = await postJob("broadcast-preparation", { ...VALID_BODY, target });
    expect(res.status).toBe(200);
    expect(broadcastPreparation).toHaveBeenCalledWith({ ...target, deadlineAt: expect.any(Number) });
    await expect(res.json()).resolves.toMatchObject({ status: "partial", stats: { prepared: 20 } });
  });
  it("checks the key before the job lookup, so unknown names aren't revealed", async () => {
    const res = await postJob("no-such-job", VALID_BODY, "Bearer wrong");

    expect(res.status).toBe(401);
  });

  it.each(["no-such-job", "constructor", "__proto__", "toString"])("returns 404 for unknown job %s", async (job) => {
    const res = await postJob(job);

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: "unknown_job" });
    expect(acquireJobLease).not.toHaveBeenCalled();
  });

  it.each([
    ["malformed JSON", "{not json"],
    ["a missing invocationId", { scheduledAt: VALID_BODY.scheduledAt }],
    ["a non-uuid invocationId", { ...VALID_BODY, invocationId: "abc" }],
    ["a non-datetime scheduledAt", { ...VALID_BODY, scheduledAt: "yesterday" }],
    ["an unknown key (strict body)", { ...VALID_BODY, extra: true }],
  ])("returns 400 for %s", async (_label, body) => {
    const res = await postJob("ping", body);

    expect(res.status).toBe(400);
    expect(acquireJobLease).not.toHaveBeenCalled();
  });

  it.each(
    Object.entries(scheduledJobs)
      .filter(([, job]) => !job.demoSafe)
      .map(([name]) => name),
  )("skips %s on a demo deployment without taking a lease", async (name) => {
    vi.stubEnv("PLAYAOS_DEMO_MODE", "1");

    const res = await postJob(name);

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "skipped", reason: "demo_mode" });
    expect(acquireJobLease).not.toHaveBeenCalled();
  });

  it("still runs demo-safe jobs on a demo deployment", async () => {
    vi.stubEnv("PLAYAOS_DEMO_MODE", "1");

    const res = await postJob("ping");

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ status: "success" });
    expect(acquireJobLease).toHaveBeenCalledOnce();
  });

  it("marks only jobs that reach no provider as demo-safe", () => {
    const demoSafe = Object.entries(scheduledJobs)
      .filter(([, job]) => job.demoSafe)
      .map(([name]) => name)
      .sort();
    expect(demoSafe).toEqual([
      "broadcast-preparation",
      "ping",
      "profile-photo-sweep",
      "scheduled-job-alerts",
      "webhook-alerts",
    ]);
  });

  it("returns 200 skipped without running the job when the lease is held", async () => {
    acquireJobLease.mockResolvedValue(null);

    const res = await postJob("email-retry");

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "skipped", reason: "already_running" });
    expect(processDueRetries).not.toHaveBeenCalled();
    expect(finishJobRun).not.toHaveBeenCalled();
  });

  it("runs ping through the ledger without touching the email executor", async () => {
    const res = await postJob("ping");

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "success", runId: "run-1", stats: {} });
    expect(acquireJobLease).toHaveBeenCalledWith("ping", INVOCATION_ID, SCHEDULED_JOB_LEASE_MS);
    expect(finishJobRun).toHaveBeenCalledWith("run-1", "success", {});
    expect(processDueRetries).not.toHaveBeenCalled();
    expect(loggerInfo).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "scheduled_job_run",
        job: "ping",
        runId: "run-1",
        invocationId: INVOCATION_ID,
        status: "success",
        durationMs: expect.any(Number),
      }),
    );
  });

  it("runs email-retry, records success with stats, and passes the deadline through", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-14T03:30:31.000Z"));
    const now = Date.now();
    processDueRetries.mockResolvedValue({ attempted: 3, moreDue: false });
    const run = vi.spyOn(scheduledJobs["email-retry"], "run");

    const res = await postJob("email-retry");

    expect(res.status).toBe(200);
    expect(run).toHaveBeenCalledWith({ deadlineAt: now + scheduledJobs["email-retry"].budgetMs });
    expect(processDueRetries).toHaveBeenCalledTimes(1);
    expect(processDueRetries).toHaveBeenCalledWith(undefined, {
      deadlineAt: now + scheduledJobs["email-retry"].budgetMs,
    });
    expect(finishJobRun).toHaveBeenCalledWith("run-1", "success", { attempted: 3, moreDue: false });
    expect(captureException).not.toHaveBeenCalled();
  });

  it("marks the run failed, reports to Sentry and returns 500 when the job throws", async () => {
    const err = new Error("boom");
    processDueRetries.mockRejectedValue(err);

    const res = await postJob("email-retry");

    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toEqual({ status: "failed", runId: "run-1" });
    expect(finishJobRun).toHaveBeenCalledWith("run-1", "failed", {}, "boom");
    expect(captureException).toHaveBeenCalledWith(err, {
      job: "email-retry",
      runId: "run-1",
      invocationId: INVOCATION_ID,
    });
    expect(loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ event: "scheduled_job_run", status: "failed", error: "boom" }),
    );
  });

  it("still reports and returns 500 when the lease was reaped under the run", async () => {
    const reaped = new Error("finishJobRun(run-1): run is not running.");
    finishJobRun.mockRejectedValue(reaped);

    const res = await postJob("ping");

    expect(res.status).toBe(500);
    expect(finishJobRun).toHaveBeenCalledTimes(2);
    expect(captureException).toHaveBeenCalledWith(reaped, {
      job: "ping",
      runId: "run-1",
      invocationId: INVOCATION_ID,
    });
    expect(loggerError).toHaveBeenCalledWith(expect.objectContaining({ event: "scheduled_job_ledger_write_failed" }));
  });
});

describe("scheduled job lease sizing", () => {
  it("keeps ROUTE_MAX_DURATION_SECONDS equal to the Next segment's maxDuration literal", () => {
    const source = readFileSync(resolve(__dirname, "../../../app/api/internal/jobs/[job]/route.ts"), "utf8");

    expect(source).toMatch(/export const runtime = "nodejs";/);
    expect(source.match(/export const maxDuration = (\d+);/)?.[1]).toBe(String(ROUTE_MAX_DURATION_SECONDS));
  });

  it("keeps PG_NET_TIMEOUT_MS equal to the timeout in _invoke_scheduled_job()", () => {
    const sql = readFileSync(
      resolve(__dirname, "../../../../../supabase/migrations/20260914030000_pla1185_scheduled_job_path.sql"),
      "utf8",
    );

    expect(sql.match(/timeout_milliseconds := (\d+)/)?.[1]).toBe(String(PG_NET_TIMEOUT_MS));
  });

  it("sizes the lease strictly longer than maxDuration plus the pg_net timeout", () => {
    expect(SCHEDULED_JOB_LEASE_MS).toBeGreaterThan(ROUTE_MAX_DURATION_SECONDS * 1000 + PG_NET_TIMEOUT_MS);
  });

  it("fits every job's budget, its last piece of work's overrun and a margin inside maxDuration", () => {
    // Outside budgetMs + maxOverrunMs: cold start, the lease insert, the last row's database writes
    // and finishJobRun. Vercel kills a run that passes maxDuration, mid-send if need be.
    const marginMs = 10_000;
    for (const [name, job] of Object.entries(scheduledJobs)) {
      expect(job.budgetMs + job.maxOverrunMs + marginMs, name).toBeLessThanOrEqual(ROUTE_MAX_DURATION_SECONDS * 1000);
    }
  });
});
