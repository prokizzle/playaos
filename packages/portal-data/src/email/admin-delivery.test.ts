import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findRetry: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  returning: vi.fn(),
  selects: [] as unknown[][],
  processDueRetries: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { emailRetries: { findFirst: mocks.findRetry } },
    update: () => ({
      set: (values: unknown) => {
        mocks.updateSet(values);
        return {
          where: (filter: unknown) => {
            mocks.updateWhere(filter);
            return { returning: mocks.returning };
          },
        };
      },
    }),
    select: () => {
      const result = Promise.resolve(mocks.selects.shift() ?? []);
      const chain = Object.assign(result, {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => chain,
        offset: () => chain,
      });
      return chain;
    },
  },
}));
vi.mock("./retry-executor", () => ({ processDueRetries: mocks.processDueRetries }));

import { MAX_RETRIES } from "./retry-config";

const { dismissDeliveryLog, emailDeliveryPage, retryDeliveryLog, retryFailedDeliveries } = await import(
  "./admin-delivery"
);

const retryRow = {
  id: "retry-1",
  orgId: "org",
  status: "dead",
  retryCount: MAX_RETRIES,
  html: "<p>hi</p>",
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.selects = [];
  mocks.findRetry.mockResolvedValue(retryRow);
  mocks.returning.mockResolvedValue([{ id: "retry-1" }]);
});

describe("admin delivery tab over email_retries", () => {
  it("lists retry rows in the delivery-log shape", async () => {
    mocks.selects = [
      [{ failedRecent: 1, failed: 2, queued: 3, succeeded: 4, retried: 5, retryable: 3 }],
      [{ total: 9 }],
      [
        {
          id: "retry-1",
          recipientAddress: "a@example.com",
          subject: null,
          emailType: "payment_reminder",
          status: "delivered",
          lastSmtpMessage: null,
          failureClass: null,
          retryCount: 1,
          nextRetryAt: null,
          createdAt: "2026-10-01T00:00:00Z",
          updatedAt: "2026-10-02T00:00:00Z",
        },
      ],
    ];
    const page = await emailDeliveryPage("org", { tab: "succeeded" });
    expect(page.tabCounts).toEqual({ failed: 2, queued: 3, succeeded: 4, retried: 5 });
    expect(page.totalSent).toBe(10);
    expect(page.successRate).toBe(90);
    expect(page.logs[0]).toMatchObject({
      recipientEmail: "a@example.com",
      subject: "",
      templateId: null,
      sentAt: "2026-10-02T00:00:00Z",
    });
  });

  it("requeues an exhausted row for exactly one more executor attempt and sends nothing itself", async () => {
    await expect(retryDeliveryLog("org", "retry-1")).resolves.toEqual({ success: true });
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending", retryCount: MAX_RETRIES - 1 }),
    );
    const query = new PgDialect().sqlToQuery(mocks.updateWhere.mock.calls[0][0]);
    expect(query.params).toEqual(["org", "retry-1", "dead", MAX_RETRIES]);
    expect(mocks.processDueRetries).not.toHaveBeenCalled();
  });

  it.each(["hard_bounced", "complained", "suppressed"])("refuses to requeue a permanent %s failure", async (status) => {
    mocks.findRetry.mockResolvedValue({ ...retryRow, status });
    await expect(retryDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "validation" });
    expect(mocks.updateSet).not.toHaveBeenCalled();
  });

  it("refuses an in-flight row and a row with no stored content", async () => {
    mocks.findRetry.mockResolvedValueOnce({ ...retryRow, status: "in_progress" });
    await expect(retryDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "conflict" });
    mocks.findRetry.mockResolvedValueOnce({ ...retryRow, html: null });
    await expect(retryDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "validation" });
  });

  it("reports a lost race instead of double-requeueing", async () => {
    mocks.returning.mockResolvedValue([]);
    await expect(retryDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "conflict" });
  });

  it("returns not_found for another camp's row", async () => {
    mocks.findRetry.mockResolvedValue(undefined);
    await expect(retryDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "not_found" });
  });

  it("runs the camp's due rows through the single retry executor", async () => {
    mocks.processDueRetries.mockResolvedValue({ attempted: 4, moreDue: true });
    mocks.selects = [[{ total: 2 }]];
    await expect(retryFailedDeliveries("org")).resolves.toEqual({ retried: 4, skipped: 2 });
    expect(mocks.processDueRetries).toHaveBeenCalledWith("org", { deadlineAt: expect.any(Number) });
  });

  it("dismisses only pending rows", async () => {
    await expect(dismissDeliveryLog("org", "retry-1")).resolves.toEqual({ success: true });
    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: "dead" }));
    const query = new PgDialect().sqlToQuery(mocks.updateWhere.mock.calls[0][0]);
    expect(query.params).toEqual(["org", "retry-1", "pending"]);
    mocks.returning.mockResolvedValue([]);
    await expect(dismissDeliveryLog("org", "retry-1")).rejects.toMatchObject({ code: "conflict" });
  });
});
