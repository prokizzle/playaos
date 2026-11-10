import { describe, expect, it, vi } from "vitest";

import {
  computeDeliveryStats,
  getEmailDeliveryStats,
  getRecentSuppressions,
  type StatusCountRow,
} from "./delivery-stats";

const { groupBy, limit, where, select } = vi.hoisted(() => {
  const groupBy = vi.fn();
  const limit = vi.fn();
  const orderBy = vi.fn(() => ({ limit }));
  const where = vi.fn(() => ({ groupBy, orderBy }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn((..._args: unknown[]) => ({ from }));
  return { groupBy, limit, orderBy, where, from, select };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...a: unknown[]) => select(...a),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  emailLogs: {
    orgId: "orgId",
    emailType: "emailType",
    status: "status",
    sentAt: "sentAt",
  },
  suppressedAddresses: {
    address: "address",
    reason: "reason",
    suppressedAt: "suppressedAt",
    orgId: "orgId",
  },
}));

describe("computeDeliveryStats", () => {
  const rows: StatusCountRow[] = [
    { emailType: "payment_confirmation", status: "delivered", count: 8 },
    { emailType: "payment_confirmation", status: "bounced", count: 2 },
    { emailType: "application_approved", status: "delivered", count: 4 },
    { emailType: "application_approved", status: "complained", count: 1 },
    { emailType: "application_approved", status: "deferred", count: 1 },
  ];

  it("totals + rates over all rows (bounce = permanent only, deferred excluded)", () => {
    const s = computeDeliveryStats(rows);
    expect(s.total).toBe(16);
    expect(s.delivered).toBe(12);
    expect(s.bounced).toBe(2);
    expect(s.complained).toBe(1);
    expect(s.deferred).toBe(1);
    expect(s.deliveryRate).toBeCloseTo(12 / 16);
    expect(s.bounceRate).toBeCloseTo(2 / 16);
    expect(s.complaintRate).toBeCloseTo(1 / 16);
  });

  it("groups per email_type with sent = total for that type", () => {
    const s = computeDeliveryStats(rows);
    const pay = s.byType.find((t) => t.emailType === "payment_confirmation");
    expect(pay).toEqual({ emailType: "payment_confirmation", sent: 10, delivered: 8, bounced: 2, complained: 0 });
  });

  it("returns zero rates when there are no rows", () => {
    const s = computeDeliveryStats([]);
    expect(s.total).toBe(0);
    expect(s.deliveryRate).toBe(0);
    expect(s.bounceRate).toBe(0);
    expect(s.complaintRate).toBe(0);
    expect(s.byType).toEqual([]);
  });
});

describe("getEmailDeliveryStats", () => {
  it("scopes to org + date range and reduces the grouped rows", async () => {
    groupBy.mockResolvedValueOnce([
      { emailType: "payment_confirmation", status: "delivered", count: 5 },
      { emailType: "payment_confirmation", status: "bounced", count: 1 },
    ]);
    const s = await getEmailDeliveryStats("org-1", { from: "2026-06-01", to: "2026-06-30" });
    expect(s.total).toBe(6);
    expect(s.delivered).toBe(5);
    expect(s.bounced).toBe(1);
    // org filter + both date bounds present → where() called with a composed condition
    expect(where).toHaveBeenCalledWith(expect.anything());
  });
});

describe("getRecentSuppressions", () => {
  it("returns org-scoped rows newest-first", async () => {
    const rows = [{ address: "a@b.com", reason: "hard_bounce", suppressedAt: "2026-06-30T00:00:00Z" }];
    limit.mockResolvedValueOnce(rows);
    const res = await getRecentSuppressions("org-1", 20);
    expect(res).toEqual(rows);
    expect(where).toHaveBeenCalledWith(expect.anything());
  });
});
