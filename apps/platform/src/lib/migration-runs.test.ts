// @vitest-environment node
/**
 * Run history and "Clear stuck import" (playa-0i3qp.11.5.13 PR 2b): statement order and outcomes.
 * The SQL itself is exercised against Postgres in packages/db migration-runs.integration.test.ts.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const results: unknown[][] = [];
const execute = vi.fn(async (query: unknown) => {
  calls.push(`execute:${String(query).replace(/\s+/g, " ").trim().slice(0, 30)}`);
  return results.shift() ?? [];
});

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    transaction: vi.fn(async (work: (tx: unknown) => unknown) => {
      calls.push("begin");
      return work({ execute });
    }),
    execute: (query: unknown) => execute(query),
  },
}));
vi.mock("@playa-os/portal-data/participation/org-lock", () => ({
  lockOrgYearOwnership: vi.fn(async (_tx: unknown, orgId: string) => {
    calls.push(`year-owner:${orgId}`);
  }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("drizzle-orm", () => ({ sql: (strings: TemplateStringsArray) => strings.join("?") }));

import { lockOrgYearOwnership } from "@playa-os/portal-data/participation/org-lock";

import { isStuckAt } from "./migration-run-stuck";
import { clearStuckRun, listRuns } from "./migration-runs";

const ORG = "org-1";

beforeEach(() => {
  calls.length = 0;
  results.length = 0;
});

describe("clearStuckRun", () => {
  it("bounds the org lock wait, takes it before the conditional update, and reports a cleared run", async () => {
    results.push([], [{ id: "run-1" }]);
    await expect(clearStuckRun(ORG, "run-1", "user-1")).resolves.toBe("cleared");
    expect(calls).toEqual([
      "begin",
      expect.stringContaining("execute:SET LOCAL lock_timeout"),
      `year-owner:${ORG}`,
      expect.stringContaining("execute:UPDATE public.migration_runs"),
    ]);
  });

  it("leaves a run that is still heartbeating alone", async () => {
    results.push([], [], [{ status: "running" }]);
    await expect(clearStuckRun(ORG, "run-1", "user-1")).resolves.toBe("not_stuck");
  });

  it("answers busy when an import holds the org lock past the timeout (55P03)", async () => {
    vi.mocked(lockOrgYearOwnership).mockRejectedValueOnce(
      Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" }),
    );
    await expect(clearStuckRun(ORG, "run-1", "user-1")).resolves.toBe("busy");
    expect(calls).not.toContainEqual(expect.stringContaining("execute:UPDATE"));
  });

  it("changes nothing for a run that already ended, or another org's run", async () => {
    results.push([], [], [{ status: "done" }]);
    await expect(clearStuckRun(ORG, "run-1", "user-1")).resolves.toBe("not_running");
    results.push([], [], []);
    await expect(clearStuckRun(ORG, "run-other-org", "user-1")).resolves.toBe("not_running");
  });
});

describe("listRuns", () => {
  it("returns ISO timestamps and the server's clock from the same read", async () => {
    results.push([
      {
        id: "run-1",
        kind: "import",
        year: null,
        holder: "user-1",
        status: "running",
        started_at: new Date("2026-11-12T10:00:00Z"),
        heartbeat_at: "2026-11-12T10:01:00Z",
        ended_at: null,
        summary: null,
        server_now: new Date("2026-11-12T10:05:00Z"),
      },
    ]);
    await expect(listRuns(ORG)).resolves.toEqual({
      now: "2026-11-12T10:05:00.000Z",
      runs: [
        expect.objectContaining({
          id: "run-1",
          startedAt: "2026-11-12T10:00:00.000Z",
          heartbeatAt: "2026-11-12T10:01:00.000Z",
          endedAt: null,
        }),
      ],
    });
  });

  it("reads the clock on its own for an org with no runs", async () => {
    results.push([], [{ now: "2026-11-12T10:05:00Z" }]);
    await expect(listRuns(ORG)).resolves.toEqual({ now: "2026-11-12T10:05:00.000Z", runs: [] });
  });
});

describe("isStuckAt", () => {
  const at = (iso: string) => Date.parse(iso);
  const running = { status: "running", heartbeatAt: "2026-11-12T10:00:00.000Z" };

  it("is stuck only once a running row's heartbeat is more than three minutes old", () => {
    expect(isStuckAt(running, at("2026-11-12T10:03:00.000Z"))).toBe(false);
    expect(isStuckAt(running, at("2026-11-12T10:03:00.001Z"))).toBe(true);
    expect(isStuckAt({ ...running, status: "done" }, at("2026-11-12T11:00:00.000Z"))).toBe(false);
  });
});
