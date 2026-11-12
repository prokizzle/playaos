// @vitest-environment node
/**
 * The import lease's TypeScript side (playa-0i3qp.11.5.13): which statements run in which order,
 * and what the heartbeat and release do when the database says the lease is gone. The SQL itself
 * is exercised against Postgres in packages/db migration-runs.integration.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const results: { execute: (unknown[] | Error)[] } = { execute: [] };
const execute = vi.fn(async (query: unknown) => {
  calls.push(`execute:${String(query).replace(/\s+/g, " ").slice(0, 40)}`);
  const next = results.execute.shift();
  if (next instanceof Error) throw next;
  return next ?? [];
});
const fakeTx = { execute };

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    transaction: vi.fn(async (work: (tx: unknown) => unknown) => {
      calls.push("begin");
      return work(fakeTx);
    }),
    execute: (query: unknown) => execute(query),
  },
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgYearOwnership: vi.fn(async (_tx: unknown, orgId: string) => {
    calls.push(`year-owner:${orgId}`);
  }),
}));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));
vi.mock("drizzle-orm", () => ({
  sql: (strings: TemplateStringsArray) => strings.join("?"),
}));

import {
  acquireRun,
  failureSummary,
  fenceRun,
  HEARTBEAT_EVERY_MS,
  LeaseHeldError,
  LeaseLostError,
  openRun,
  withRun,
} from "./migration-lease";
import { RunPrerequisiteError, SourceReadError } from "./migration-run-errors";

const ORG = "org-1";
const uniqueViolation = () => Object.assign(new Error("duplicate key"), { code: "23505" });

beforeEach(() => {
  calls.length = 0;
  results.execute = [];
  execute.mockClear();
  logError.mockReset();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("acquireRun", () => {
  it("checks for a live run, then takes the bounded org lock, expires a stale run and inserts ours", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }]];

    await expect(acquireRun(ORG, "import", null, "user-1")).resolves.toBe("run-1");
    expect(calls).toEqual([
      expect.stringContaining("SELECT id FROM public.migration_runs"),
      "begin",
      expect.stringContaining("SET LOCAL lock_timeout"),
      `year-owner:${ORG}`,
      expect.stringContaining("UPDATE public.migration_runs SET"),
      expect.stringContaining("INSERT INTO public.migration_runs"),
    ]);
  });

  it("returns null when a live run holds the org (23505 on the error or its cause)", async () => {
    results.execute = [[], [], [], uniqueViolation()];
    await expect(acquireRun(ORG, "import", null, "user-1")).resolves.toBeNull();

    results.execute = [[], [], [], Object.assign(new Error("wrapped"), { cause: { code: "23505" } })];
    await expect(acquireRun(ORG, "finalize", 2026, "user-1")).resolves.toBeNull();
  });

  // Copilot 4548142896: a fresh running lease answers busy before the org lock, which a running
  // import holds through each table write.
  it("returns null on a fresh running lease without opening a transaction", async () => {
    results.execute = [[{ id: "run-0" }]];
    await expect(acquireRun(ORG, "import", null, "user-1")).resolves.toBeNull();
    expect(calls).toEqual([expect.stringContaining("SELECT id FROM public.migration_runs")]);
  });

  it("returns null when the org lock wait times out (55P03)", async () => {
    results.execute = [[], [], Object.assign(new Error("lock timeout"), { code: "55P03" })];
    await expect(acquireRun(ORG, "import", null, "user-1")).resolves.toBeNull();
  });

  it("rethrows any other error", async () => {
    results.execute = [[], [], [], Object.assign(new Error("connection reset"), { code: "08006" })];
    await expect(acquireRun(ORG, "import", null, "user-1")).rejects.toThrow("connection reset");
  });
});

describe("fenceRun", () => {
  it("takes the org lock before reading the run's status", async () => {
    results.execute = [[{ status: "running" }]];

    await fenceRun(fakeTx as never, ORG, "run-1");
    expect(calls).toEqual([`year-owner:${ORG}`, expect.stringContaining("SELECT status FROM")]);
  });

  it.each([[[{ status: "expired" }]], [[{ status: "done" }]], [[]]])(
    "refuses the write once the run is not running (%j)",
    async (rows) => {
      results.execute = [rows];
      await expect(fenceRun(fakeTx as never, ORG, "run-1")).rejects.toBeInstanceOf(LeaseLostError);
    },
  );
});

describe("openRun", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("returns null without starting a heartbeat when the org is held", async () => {
    results.execute = [[], [], [], uniqueViolation()];

    await expect(openRun(ORG, "import", null, "user-1")).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("heartbeats on a timer and aborts the run's signal when a beat finds the lease gone", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }]];
    const run = await openRun(ORG, "import", null, "user-1");
    if (!run) throw new Error("expected a run");

    results.execute = [[{ id: "run-1" }]];
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS);
    expect(run.signal.aborted).toBe(false);

    results.execute = [[]];
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS);
    expect(run.signal.aborted).toBe(true);
    expect(run.signal.reason).toBeInstanceOf(LeaseLostError);

    await run.close("failed", { error: "lease_lost" });
  });

  it("logs a failed beat without aborting: the next beat retries and the fence still guards writes", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }]];
    const run = await openRun(ORG, "import", null, "user-1");
    if (!run) throw new Error("expected a run");

    results.execute = [Object.assign(new Error("connection reset"), { code: "08006" })];
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS);

    expect(run.signal.aborted).toBe(false);
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "migrationLease.heartbeat",
      extra: { runId: "run-1", code: "08006" },
    });
    await run.close("done", {});
  });

  it("stops the heartbeat and releases exactly once on close", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }]];
    const run = await openRun(ORG, "import", null, "user-1");
    if (!run) throw new Error("expected a run");
    calls.length = 0;

    await run.close("done", { inserted: 3 });
    await run.close("failed", { error: "late" });
    await vi.advanceTimersByTimeAsync(HEARTBEAT_EVERY_MS * 3);

    expect(calls).toEqual([expect.stringContaining("UPDATE public.migration_runs")]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs a failed release instead of throwing: the next acquire expires the row", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }]];
    const run = await openRun(ORG, "import", null, "user-1");
    if (!run) throw new Error("expected a run");

    results.execute = [new Error("release failed")];
    await expect(run.close("done", {})).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "migrationLease.release",
      extra: { runId: "run-1", code: undefined },
    });
  });
});

describe("withRun", () => {
  const options = {
    orgId: ORG,
    kind: "finalize" as const,
    year: 2026,
    holder: "user-1",
    summarize: (result: { outcome: string }) => ({ status: "done" as const, summary: { outcome: result.outcome } }),
  };

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("throws LeaseHeldError without running the work when the org is held", async () => {
    results.execute = [[], [], [], uniqueViolation()];
    const work = vi.fn();

    await expect(withRun(options, work)).rejects.toBeInstanceOf(LeaseHeldError);
    expect(work).not.toHaveBeenCalled();
  });

  it("releases with the summarized outcome", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }], []];

    await expect(withRun(options, async () => ({ outcome: "pending" }))).resolves.toEqual({ outcome: "pending" });
    expect(execute).toHaveBeenLastCalledWith(expect.stringContaining("UPDATE public.migration_runs"));
  });

  it("releases a thrown run as failed with its error code only, and rethrows", async () => {
    results.execute = [[], [], [], [{ id: "run-1" }], []];
    const lost = new LeaseLostError("run-1");

    await expect(
      withRun(options, async () => {
        throw lost;
      }),
    ).rejects.toBe(lost);
    expect(failureSummary(lost)).toEqual({ error: "lease_lost" });
    expect(failureSummary(Object.assign(new Error("x"), { code: "40P01" }))).toEqual({ error: "40P01" });
    expect(failureSummary(new Error("plain"))).toEqual({ error: "unexpected" });
    expect(failureSummary(new RunPrerequisiteError("provenance_unrecorded", "x"))).toEqual({
      error: "provenance_unrecorded",
    });
    expect(failureSummary(new SourceReadError("source_read_truncated", "members", "x"))).toEqual({
      error: "source_read_truncated",
    });
  });
});
