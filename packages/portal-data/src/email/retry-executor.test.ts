import { afterEach, describe, expect, it, vi } from "vitest";

const execute = vi.fn().mockResolvedValue([{ locked: true }]);
const limit = vi.fn();
const orderBy = vi.fn().mockReturnValue({ limit });
const where = vi.fn().mockReturnValue({ orderBy });
const from = vi.fn().mockReturnValue({ where });
const select = vi.fn().mockReturnValue({ from });
const updateWhere = vi.fn().mockResolvedValue(undefined);
const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
const update = vi.fn().mockReturnValue({ set: updateSet });
const sendEmail = vi.fn();
const isCircuitOpen = vi.fn().mockResolvedValue(false);
const recordSuccess = vi.fn();
const recordFailure = vi.fn();
const tryHalfOpen = vi.fn().mockResolvedValue(undefined);
const isSuppressed = vi.fn().mockResolvedValue(false);

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    execute: (...a: unknown[]) => execute(...a),
    select: (...a: unknown[]) => select(...a),
    update: (...a: unknown[]) => update(...a),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  emailRetries: {
    id: "id",
    orgId: "org_id",
    status: "status",
    nextRetryAt: "next_retry_at",
    retryCount: "retry_count",
  },
}));
vi.mock("@playa-os/portal-data/contracts/emails", () => ({
  getDefaultEmailFrom: () => "camp@example.com",
  getDefaultEmailFromName: () => "Camp",
}));
vi.mock("./providers/resolve", () => ({
  getEmailProvider: vi.fn().mockResolvedValue({ name: "resend", sendEmail: (...a: unknown[]) => sendEmail(...a) }),
}));
// Where-clause builders are irrelevant (queries are mocked) — stub them.
vi.mock("drizzle-orm", () => ({
  and: vi.fn(),
  asc: vi.fn(),
  eq: vi.fn(),
  isNull: vi.fn(),
  lte: vi.fn(),
  or: vi.fn(),
  sql: vi.fn(() => ({})),
}));
vi.mock("./circuit-breaker", () => ({
  isCircuitOpen: (...a: unknown[]) => isCircuitOpen(...a),
  recordSuccess: (...a: unknown[]) => recordSuccess(...a),
  recordFailure: (...a: unknown[]) => recordFailure(...a),
  tryHalfOpen: (...a: unknown[]) => tryHalfOpen(...a),
  getDomain: (address: string) => address.split("@")[1]?.toLowerCase() ?? "unknown",
}));
vi.mock("./suppression", () => ({
  isSuppressed: (...a: unknown[]) => isSuppressed(...a),
}));

import { PlanLimitError } from "@playa-os/db/plan-limit-error";

import { getEmailProvider } from "./providers/resolve";
import { processDueRetries } from "./retry-executor";

afterEach(() => {
  vi.clearAllMocks();
  isSuppressed.mockResolvedValue(false);
});

const row = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  orgId: "o1",
  recipientAddress: "member@example.com",
  subject: "Reminder",
  html: "<html>Body</html>",
  retryCount: 0,
  ...over,
});

describe("processDueRetries", () => {
  it("re-sends the stored HTML and marks the row delivered on success", async () => {
    limit.mockResolvedValueOnce([row()]);
    sendEmail.mockResolvedValueOnce({ id: "sent-1" });

    const count = await processDueRetries();

    expect(tryHalfOpen).toHaveBeenCalled();
    expect(count).toBe(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "member@example.com", subject: "Reminder", html: "<html>Body</html>" }),
    );
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "delivered" }));
  });

  it("advances the backoff and stays pending when the re-send fails", async () => {
    limit.mockResolvedValueOnce([row({ retryCount: 0 })]);
    sendEmail.mockRejectedValueOnce(new Error("smtp 421"));

    await processDueRetries();

    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "pending", retryCount: 1 }));
  });

  it("retires a legacy row with no stored content to dead without sending", async () => {
    limit.mockResolvedValueOnce([row({ html: null })]);

    await processDueRetries();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "dead" }));
  });

  it("marks a retry suppressed without re-sending when the recipient is suppressed", async () => {
    limit.mockResolvedValueOnce([row()]);
    isSuppressed.mockResolvedValueOnce(true);

    const count = await processDueRetries();

    expect(isSuppressed).toHaveBeenCalledWith("member@example.com", "o1");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "suppressed" }));
    expect(count).toBe(0);
  });

  it("marks a row dead (no retry churn) when the provider hits a plan limit", async () => {
    limit.mockResolvedValueOnce([row()]);
    vi.mocked(getEmailProvider).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "email", currentCount: 0, maxAllowed: 0, planName: "free" }),
    );

    await processDueRetries();

    expect(sendEmail).not.toHaveBeenCalled();
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "dead" }));
  });

  it("no-ops when another cron holds the advisory lock", async () => {
    execute.mockResolvedValueOnce([{ locked: false }]);
    const count = await processDueRetries();
    expect(count).toBe(0);
    expect(select).not.toHaveBeenCalled();
    expect(tryHalfOpen).not.toHaveBeenCalled();
  });

  it("defers the row past the cooldown (no send) when the domain circuit is open", async () => {
    limit.mockResolvedValueOnce([row()]);
    isCircuitOpen.mockResolvedValueOnce(true);

    const count = await processDueRetries();

    expect(isCircuitOpen).toHaveBeenCalledWith("example.com");
    expect(sendEmail).not.toHaveBeenCalled();
    // Row is pushed forward (nextRetryAt bumped) so it doesn't starve other domains, and
    // is not counted as an attempt or marked delivered/dead.
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ nextRetryAt: expect.any(String) }));
    expect(updateSet).not.toHaveBeenCalledWith(expect.objectContaining({ status: expect.anything() }));
    expect(count).toBe(0);
  });

  it("records a circuit-breaker success after a delivered re-send", async () => {
    limit.mockResolvedValueOnce([row()]);
    sendEmail.mockResolvedValueOnce({ id: "sent-1" });

    await processDueRetries();

    expect(recordSuccess).toHaveBeenCalledWith("example.com");
    expect(recordFailure).not.toHaveBeenCalled();
  });

  it("records a circuit-breaker failure when the re-send fails", async () => {
    limit.mockResolvedValueOnce([row()]);
    sendEmail.mockRejectedValueOnce(new Error("smtp 421"));

    await processDueRetries();

    expect(recordFailure).toHaveBeenCalledWith("example.com");
    expect(recordSuccess).not.toHaveBeenCalled();
  });

  it("does not trip the domain breaker when the provider hits a plan limit", async () => {
    limit.mockResolvedValueOnce([row()]);
    vi.mocked(getEmailProvider).mockRejectedValueOnce(
      new PlanLimitError({ limitName: "email", currentCount: 0, maxAllowed: 0, planName: "free" }),
    );

    await processDueRetries();

    expect(recordFailure).not.toHaveBeenCalled();
    expect(recordSuccess).not.toHaveBeenCalled();
  });
});
