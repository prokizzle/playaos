import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUnsafe } = vi.hoisted(() => ({ mockUnsafe: vi.fn() }));
vi.mock("./client", () => ({ dbAdmin: { $client: { unsafe: mockUnsafe } } }));

import { acquireJobLease, finishJobRun } from "./scheduled-job-runs";

// The SQL and its behaviour are tested in @prokizzle/pg-cron-http-jobs, and against the real
// schema by pla1185-scheduled-job-path.integration.test.ts. This checks the wiring only.
const RUN_ID = "11111111-1111-4111-8111-111111111111";
const INVOCATION = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  mockUnsafe.mockReset();
});

describe("acquireJobLease", () => {
  it("reaps, then inserts into public.scheduled_job_runs on the admin client", async () => {
    mockUnsafe.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: RUN_ID }]);
    await expect(acquireJobLease("email-retry", INVOCATION, 180_000)).resolves.toBe(RUN_ID);
    expect(mockUnsafe).toHaveBeenCalledTimes(2);
    expect(mockUnsafe.mock.calls[0]?.[0]).toContain("UPDATE public.scheduled_job_runs");
    expect(mockUnsafe.mock.calls[1]).toEqual([
      expect.stringContaining("INSERT INTO public.scheduled_job_runs"),
      ["email-retry", INVOCATION, 180_000],
    ]);
  });

  it("returns null when another run holds the lease", async () => {
    mockUnsafe.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await expect(acquireJobLease("email-retry", INVOCATION, 180_000)).resolves.toBeNull();
  });

  it("rejects a bad lease before touching the database", async () => {
    await expect(acquireJobLease("email-retry", INVOCATION, 0)).rejects.toThrow(RangeError);
    expect(mockUnsafe).not.toHaveBeenCalled();
  });
});

describe("finishJobRun", () => {
  it("throws when the run is no longer running, so a lease shorter than the run is loud", async () => {
    mockUnsafe.mockResolvedValueOnce([]);
    await expect(finishJobRun(RUN_ID, "partial", { sent: 50 })).rejects.toThrow(/is not running/);
  });

  it("records the outcome", async () => {
    mockUnsafe.mockResolvedValueOnce([{ id: RUN_ID }]);
    await finishJobRun(RUN_ID, "failed", {}, "boom");
    expect(mockUnsafe.mock.calls[0]?.[1]).toEqual([RUN_ID, "failed", "{}", "boom"]);
  });
});
