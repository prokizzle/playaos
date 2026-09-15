import { beforeEach, describe, expect, it, vi } from "vitest";

const { processDueRetries } = vi.hoisted(() => ({ processDueRetries: vi.fn() }));

vi.mock("@playa-os/portal-data/email/retry-executor", () => ({ processDueRetries }));

import { RETRY_SEND_TIMEOUT_MS } from "@playa-os/portal-data/email/retry-config";

import { getScheduledJob, type ScheduledJob, scheduledJobs } from "./registry";

describe("scheduled job registry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("only registers names the SQL invoker accepts", () => {
    for (const name of Object.keys(scheduledJobs)) {
      expect(name).toMatch(/^[a-z][a-z0-9-]{1,62}$/);
    }
  });

  it("resolves registered jobs and ignores prototype members", () => {
    expect(getScheduledJob("ping")).toBe(scheduledJobs.ping);
    expect(getScheduledJob("email-retry")).toBe(scheduledJobs["email-retry"]);
    expect(getScheduledJob("constructor")).toBeUndefined();
    expect(getScheduledJob("hasOwnProperty")).toBeUndefined();
  });

  it("ping succeeds without calling the email executor", async () => {
    const ping: ScheduledJob = scheduledJobs.ping;

    await expect(ping.run({ deadlineAt: Date.now() + 1000 })).resolves.toEqual({
      status: "success",
      stats: {},
    });
    expect(processDueRetries).not.toHaveBeenCalled();
  });

  it("email-retry reports success when no due rows are left", async () => {
    processDueRetries.mockResolvedValue({ attempted: 4, moreDue: false });
    const deadlineAt = Date.now() + 60_000;

    await expect(scheduledJobs["email-retry"].run({ deadlineAt })).resolves.toEqual({
      status: "success",
      stats: { attempted: 4, moreDue: false },
    });
    // All camps (no orgId), and the executor itself stops starting rows at the deadline.
    expect(processDueRetries).toHaveBeenCalledWith(undefined, { deadlineAt });
  });

  it("email-retry reports partial when due rows are left, even before its deadline", async () => {
    processDueRetries.mockResolvedValue({ attempted: 50, moreDue: true });

    await expect(scheduledJobs["email-retry"].run({ deadlineAt: Date.now() + 60_000 })).resolves.toEqual({
      status: "partial",
      stats: { attempted: 50, moreDue: true },
    });
  });

  it("email-retry reports success when its last send ended after the deadline but nothing is left", async () => {
    processDueRetries.mockResolvedValue({ attempted: 3, moreDue: false });

    await expect(scheduledJobs["email-retry"].run({ deadlineAt: Date.now() - 1 })).resolves.toMatchObject({
      status: "success",
    });
  });

  it("email-retry allows for one executor-capped send past its deadline", () => {
    expect(scheduledJobs["email-retry"].maxOverrunMs).toBeGreaterThanOrEqual(RETRY_SEND_TIMEOUT_MS);
  });
});
