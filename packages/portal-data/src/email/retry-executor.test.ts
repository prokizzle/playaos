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

import { PlanLimitError } from "@playa-os/db/plan-limit-error";

import { getEmailProvider } from "./providers/resolve";
import { processDueRetries } from "./retry-executor";

afterEach(() => vi.clearAllMocks());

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
  });
});
