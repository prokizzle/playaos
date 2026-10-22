import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { select, filters, results, orders } = vi.hoisted(() => ({
  select: vi.fn(),
  filters: [] as unknown[],
  results: [] as unknown[][],
  orders: [] as unknown[],
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select } }));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: vi.fn().mockResolvedValue(2027) }));

import { getMemberPaymentsPage } from "./member-page";

beforeEach(() => {
  filters.length = 0;
  orders.length = 0;
  results.length = 0;
  select.mockReset().mockImplementation(() => ({
    from: () => ({
      where: (filter: unknown) => {
        filters.push(filter);
        const rows = results.shift() ?? [];
        return {
          limit: () => Promise.resolve(rows),
          orderBy: (order: unknown) => {
            orders.push(order);
            return Promise.resolve(rows);
          },
        };
      },
    }),
  }));
});
it("scopes every read to the org, member data to the verified profile, and configuration to the active year", async () => {
  results.push(
    [{ totalPaid: "250.50", hasPaidBaseDues: true }],
    [{ id: "p", amount: "250.50", paymentDate: null, createdAt: "2027-01-01" }],
    [{ widgetId: "w" }],
  );
  const result = await getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1" });
  const queries = filters.map((filter) => new PgDialect().sqlToQuery(filter as Parameters<PgDialect["sqlToQuery"]>[0]));
  expect(queries.map((q) => q.params)).toEqual([
    ["org-1", "profile-1", 2027],
    ["org-1", "profile-1"],
    ["org-1", 2027, true, "donation", "default"],
  ]);
  expect(new PgDialect().sqlToQuery(orders[0] as Parameters<PgDialect["sqlToQuery"]>[0]).sql).toContain(
    'coalesce("payments"."payment_date", "payments"."created_at")',
  );
  expect(result.duesStatus.totalPaid).toBe(250.5);
  expect(result.payments[0]).toMatchObject({ amount: 250.5, paymentDate: "2027-01-01" });
  expect(result.donationWidgetId).toBe("w");
});
it("distinguishes missing rows from a failed ledger read", async () => {
  expect((await getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1" })).payments).toEqual([]);
  select.mockImplementationOnce(() => {
    throw new Error("ledger unavailable");
  });
  await expect(getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1" })).rejects.toThrow("ledger unavailable");
});
