import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const { select, annualStatus, filters, results, orders, activeYear } = vi.hoisted(() => ({
  select: vi.fn(),
  annualStatus: vi.fn(),
  activeYear: vi.fn(),
  filters: [] as unknown[],
  results: [] as unknown[][],
  orders: [] as unknown[],
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select } }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("../../../db/src/queries/annual-rows")>(
    "../../../db/src/queries/annual-rows",
  )),
  getAnnualMemberDuesStatus: annualStatus,
}));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: activeYear }));

import { getMemberPaymentsPage, MemberPaymentsUnavailableError } from "./member-page";

beforeEach(() => {
  activeYear.mockReset().mockResolvedValue({ year: 2027 });
  annualStatus.mockReset().mockResolvedValue(undefined);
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
it("scopes every annual read to the org, member data to the verified profile, and configuration to the year", async () => {
  annualStatus.mockResolvedValue({ totalPaid: "250.50", hasPaidBaseDues: true });
  results.push([{ id: "p", amount: "250.50", paymentDate: null, createdAt: "2027-01-01" }], [{ widgetId: "w" }]);
  const result = await getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1", scope: { year: 2026 } });
  // The year's dues row comes from the ledger for that year, so a past year is not empty.
  expect(annualStatus).toHaveBeenCalledWith("org-1", "profile-1", 2026);
  const queries = filters.map((filter) => new PgDialect().sqlToQuery(filter as Parameters<PgDialect["sqlToQuery"]>[0]));
  expect(queries.map((q) => q.params)).toEqual([
    ["org-1", "profile-1", "org-1", 2026, "org-1"],
    ["org-1", 2026, true, "donation", "default"],
  ]);
  // A payment has no year: the annual history is the payments with an annual dues line of the year,
  // plus the payments with no dues line at all (a donation). An event's payment has a line of its event.
  expect(queries[0].sql).toContain('"dues_payments"."year" = $4');
  expect(queries[0].sql).toContain('"dues_payments"."event_id" is null');
  expect(queries[0].sql).toContain('"dues_payments"."payment_id" = "payments"."id"');
  expect(queries[0].sql).toMatch(
    /or not exists \(select 1 from "dues_payments" where "dues_payments"."org_id" = \$5 and "dues_payments"."payment_id" = "payments"."id"\)/,
  );
  expect(new PgDialect().sqlToQuery(orders[0] as Parameters<PgDialect["sqlToQuery"]>[0]).sql).toContain(
    'coalesce("payments"."payment_date", "payments"."created_at")',
  );
  expect(result.duesStatus.totalPaid).toBe(250.5);
  expect(result.payments[0]).toMatchObject({ amount: 250.5, paymentDate: "2027-01-01" });
  expect(result.donationWidgetId).toBe("w");
});
it("reads the event's dues row, payments with an event dues line, and the event's donation widget", async () => {
  results.push([{ totalPaid: "90", hasPaidBaseDues: true }], [], [{ widgetId: "event-widget" }]);
  const result = await getMemberPaymentsPage({
    orgId: "org-1",
    profileId: "profile-1",
    scope: { year: 2027, eventId: "event-1" },
  });
  const queries = filters.map((filter) => new PgDialect().sqlToQuery(filter as Parameters<PgDialect["sqlToQuery"]>[0]));
  expect(queries[0].sql).toContain('"event_member_dues_status"."event_id"');
  expect(queries[0].params).toEqual(["org-1", "event-1", "profile-1"]);
  expect(queries[1].sql).toContain('"dues_payments"."event_id"');
  expect(queries[1].sql).toContain('"dues_payments"."payment_id" = "payments"."id"');
  expect(queries[1].params).toEqual(["org-1", "profile-1", "org-1", "event-1"]);
  expect(queries[2].sql).toContain('"givebutter_widgets"."event_id" = $2');
  expect(queries[2].params).toEqual(["org-1", "event-1", true, "donation", "default"]);
  expect(result).toMatchObject({ year: 2027, eventId: "event-1", donationWidgetId: "event-widget" });
  expect(activeYear).not.toHaveBeenCalled();
  expect(annualStatus).not.toHaveBeenCalled();
});
it("rejects a non-participant's event read rather than fabricating zero payment state", async () => {
  results.push([], [], []);
  await expect(
    getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1", scope: { year: 2027, eventId: "event-1" } }),
  ).rejects.toThrow("Member dues status is unavailable for this event");
});
it("rejects a missing active-year status row rather than fabricating zero payment state", async () => {
  results.push([{ id: "payment", amount: "250", paymentDate: null, createdAt: null }], []);
  await expect(
    getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1", scope: { year: 2027 } }),
  ).rejects.toBeInstanceOf(MemberPaymentsUnavailableError);
});
it("preserves a real zero-payment status row and empty payment history", async () => {
  annualStatus.mockResolvedValue({
    hasPaidBaseDues: false,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    rvAmperage: null,
    rvType: null,
    totalPaid: "0",
  });
  expect(await getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1", scope: { year: 2027 } })).toEqual({
    year: 2027,
    eventId: null,
    duesStatus: {
      hasPaidBaseDues: false,
      hasPaidRvDues: false,
      ownsRvShelter: false,
      rvAmperage: null,
      rvType: null,
      totalPaid: 0,
    },
    payments: [],
    donationWidgetId: null,
  });
});
it("propagates database errors without recasting them as missing payment context", async () => {
  const failure = new Error("ledger unavailable");
  select.mockImplementationOnce(() => {
    throw failure;
  });
  await expect(getMemberPaymentsPage({ orgId: "org-1", profileId: "profile-1", scope: { year: 2027 } })).rejects.toBe(
    failure,
  );
});
