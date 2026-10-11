import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  profile: vi.fn(),
  org: vi.fn(),
  annual: vi.fn(),
  docs: vi.fn(),
  signatures: vi.fn(),
  dates: vi.fn(),
  dues: vi.fn(),
  shifts: vi.fn(),
  active: vi.fn(),
  base: vi.fn(),
  shelter: vi.fn(),
  where: vi.fn(),
  join: vi.fn(),
}));
vi.mock("@playa-os/db", () => ({ getDuesStatus: m.dues }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: m.profile },
      organizations: { findFirst: m.org },
      memberCampYears: { findFirst: m.annual },
      documents: { findMany: m.docs },
      documentSignatures: { findMany: m.signatures },
      importantDates: { findMany: m.dates },
    },
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          m.where(condition);
          return { limit: m.base };
        },
        innerJoin: (_table: unknown, condition: unknown) => {
          m.join(condition);
          return {
            where: (condition: unknown) => {
              m.where(condition);
              return { limit: m.shelter };
            },
          };
        },
      }),
    }),
  },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.active }));
vi.mock("../shifts/member-mobile", () => ({ getMobileShifts: m.shifts }));

import type { SQL } from "drizzle-orm";

import { getMobileMemberDashboard } from "./mobile-dashboard";

const sql = (condition: SQL) => new PgDialect().sqlToQuery(condition);
beforeEach(() => {
  vi.resetAllMocks();
  m.active.mockResolvedValue({ year: 2027 });
  m.profile.mockResolvedValue({ id: "self", name: "Member", role: "member" });
  m.annual.mockResolvedValue({ attendanceResponse: "attending" });
  m.dues.mockResolvedValue([
    { paymentStatus: "partial", amountOwed: "500.00", amountPaid: "100.00", balance: "400.00" },
  ]);
  m.base.mockResolvedValue([{ hasPaidBaseDues: true }]);
  m.shelter.mockResolvedValue([]);
  m.shifts.mockResolvedValue({
    shifts: [
      { id: "shift", signupId: "signup", date: "2027-08-20", startTime: null, endTime: null, type: { name: "Build" } },
    ],
  });
  m.docs.mockResolvedValue([{ id: "signed" }, { id: "unsigned" }]);
  m.signatures.mockResolvedValue([{ documentId: "signed" }]);
  m.dates.mockResolvedValue([]);
});
it("pins every self and year read and tenant join, including admins", async () => {
  m.profile.mockResolvedValue({ id: "self", role: "admin" });
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19");
  expect(result.year).toBe(2027);
  expect(result.payment?.remaining).toBe(400);
  expect(result.unsignedDocumentsCount).toBe(1);
  expect(result.failedSections).toEqual([]);
  expect(result.upcomingShifts[0]).toMatchObject({ id: "signup", startTime: "", endTime: "" });
  expect(m.dues).toHaveBeenCalledWith("org", { userId: "self", year: 2027, limit: 1 });
  expect(m.shifts).toHaveBeenCalledWith("org", "self", "my-shifts", "2027-08-19", 2027);
  expect(sql(m.profile.mock.calls[0][0].where).params).toEqual(["org", "self"]);
  expect(sql(m.annual.mock.calls[0][0].where).params).toEqual(["org", "self", 2027]);
  expect(sql(m.docs.mock.calls[0][0].where).params).toEqual(["org", 2027, true, true]);
  expect(sql(m.signatures.mock.calls[0][0].where).params).toEqual(["org", "self"]);
  expect(sql(m.signatures.mock.calls[0][0].where).sql).toContain('"signed_at" is not null');
  expect(sql(m.dates.mock.calls[0][0].where).params).toEqual(["org", 2027, true, "2027-08-19"]);
  expect(sql(m.join.mock.calls[0][0]).params).toEqual(["org"]);
  expect(sql(m.where.mock.calls[0][0]).params).toEqual(["org", "self", 2027]);
  expect(sql(m.where.mock.calls[1][0]).params).toEqual(["org", "self", 2027, "confirmed"]);
  expect(m.profile.mock.calls[0][0].columns).not.toHaveProperty("oauthAccessToken");
});
it.each(["docs", "signatures", "dues", "base", "shelter", "shifts", "dates", "annual"] as const)(
  "keeps independent content while %s is unavailable",
  async (source) => {
    m[source].mockRejectedValue(new Error("offline"));
    const result = await getMobileMemberDashboard("org", "self", "2027-08-19");
    expect(result.failedSections).toContain(
      {
        docs: "documents",
        signatures: "documents",
        dues: "payment",
        base: "payment",
        shelter: "shelter",
        shifts: "shifts",
        dates: "dates",
        annual: "profile",
      }[source],
    );
    expect(result.profile.id).toBe("self");
  },
);
it("does not invent a balance or paid-base status from absent amounts/rows", async () => {
  m.dues.mockResolvedValue([{ paymentStatus: "paid", amountOwed: null, amountPaid: null, balance: null }]);
  m.base.mockResolvedValue([]);
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19");
  expect(result.payment?.remaining).toBeNull();
  expect(result.hasPaidBaseDues).toBe(false);
  expect(result.failedSections).toContain("payment");
});
it("fails for missing identity or active configuration instead of guessing", async () => {
  m.active.mockResolvedValue(null);
  await expect(getMobileMemberDashboard("org", "self", "2027-08-19")).rejects.toThrow("No active camp year");
  expect(m.profile).not.toHaveBeenCalled();
  m.active.mockResolvedValue({ year: 2027 });
  m.profile.mockResolvedValue(null);
  await expect(getMobileMemberDashboard("org", "self", "2027-08-19")).rejects.toThrow("Member profile");
});

it("builds a referral link from the verified organization slug and encoded member code", async () => {
  m.profile.mockResolvedValue({ id: "self", referralCode: "ref&value" });
  m.org.mockResolvedValue({ slug: "camp" });
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19");
  expect(result.referralLink).toBe("https://camp.playaos.app/apply?ref=ref%26value");
  expect(sql(m.org.mock.calls[0][0].where).params).toEqual(["org"]);
});
