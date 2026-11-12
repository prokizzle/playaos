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
  base: vi.fn(),
  participation: vi.fn(),
  shelter: vi.fn(),
  where: vi.fn(),
  join: vi.fn(),
}));
vi.mock("../payments/dues-scope", () => ({ getMemberDuesBalance: m.dues }));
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
      from: (table: unknown) => ({
        where: (condition: unknown) => {
          m.where(condition);
          // The event attendance read is the only plain select on event_participations.
          return { limit: table === eventParticipations ? m.participation : m.base };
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
vi.mock("../shifts/member-mobile", () => ({ getMobileShifts: m.shifts }));

import { eventParticipations } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import type { SQL } from "drizzle-orm";

import type { ResolvedReadScope } from "../org/resolved-read-scope";
import { getMobileMemberDashboard as load } from "./mobile-dashboard";

const ANNUAL: ResolvedReadScope = { kind: "annual", year: 2027 };
const EVENT: ResolvedReadScope = { kind: "event", eventId: "event-1", year: 2027 };
const getMobileMemberDashboard = (org: string, self: string, from: string, scope: ResolvedReadScope = ANNUAL) =>
  load(org, self, from, scope);
const sql = (condition: SQL) => new PgDialect().sqlToQuery(condition);
beforeEach(() => {
  vi.resetAllMocks();
  m.profile.mockResolvedValue({ id: "self", name: "Member", role: "member" });
  m.annual.mockResolvedValue({ attendanceResponse: "attending" });
  m.participation.mockResolvedValue([{ attendanceResponse: "attending" }]);
  m.dues.mockResolvedValue({ paymentStatus: "partial", amountOwed: "500.00", amountPaid: "100.00", balance: "400.00" });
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
  expect(m.dues).toHaveBeenCalledWith("org", "self", { year: 2027 });
  expect(m.shifts).toHaveBeenCalledWith("org", "self", "my-shifts", "2027-08-19", { year: 2027 });
  expect(sql(m.profile.mock.calls[0][0].where).params).toEqual(["org", "self"]);
  expect(sql(m.annual.mock.calls[0][0].where).params).toEqual(["org", "self", 2027]);
  expect(sql(m.docs.mock.calls[0][0].where).params).toEqual(["org", 2027, true, true]);
  // The member's own signature, or an embed one on their application (memberOwnsSignature).
  expect(sql(m.signatures.mock.calls[0][0].where).params).toEqual(["org", "self", "org", "self"]);
  expect(sql(m.signatures.mock.calls[0][0].where).sql).toContain('"document_signatures"."user_id" is null and exists');
  expect(sql(m.signatures.mock.calls[0][0].where).sql).toContain('"signed_at" is not null');
  const dates = sql(m.dates.mock.calls[0][0].where);
  expect(dates.params).toEqual(["org", 2027, true, "2027-08-19"]);
  expect(dates.sql).toContain('"important_dates"."event_id" is null');
  expect(sql(m.join.mock.calls[0][0]).params).toEqual(["org"]);
  const wheres = m.where.mock.calls.map(([condition]) => sql(condition));
  expect(wheres.map((query) => query.params)).toEqual(
    expect.arrayContaining([
      ["org", "self", 2027],
      ["org", "self", 2027, "confirmed"],
    ]),
  );
  expect(wheres.find((query) => query.params.length === 3)?.sql).toContain('"member_dues_status"');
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
  m.dues.mockResolvedValue({ paymentStatus: "paid", amountOwed: null, amountPaid: null, balance: null });
  m.base.mockResolvedValue([]);
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19");
  expect(result.payment?.remaining).toBeNull();
  expect(result.hasPaidBaseDues).toBe(false);
  expect(result.failedSections).toContain("payment");
});
// playa-0i3qp.29 / ADR-132: an event scope reads that event's ledger and rows, never the year's.
it("reads the event's balance, base-dues flag, attendance, shelter, shifts, documents and dates", async () => {
  m.dues.mockResolvedValue({ paymentStatus: "paid", amountOwed: "500.00", amountPaid: "500.00", balance: "0.00" });
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19", EVENT);
  expect(m.dues).toHaveBeenCalledWith("org", "self", { year: 2027, eventId: "event-1" });
  expect(result.payment).toEqual({ status: "paid", amountOwed: 500, amountPaid: 500, remaining: 0 });
  expect(result.hasPaidBaseDues).toBe(true);
  expect(result.profile.isAttendingThisYear).toBe(true);
  expect(result.failedSections).toEqual([]);
  expect(m.annual).not.toHaveBeenCalled();
  expect(m.shifts).toHaveBeenCalledWith("org", "self", "my-shifts", "2027-08-19", { year: 2027, eventId: "event-1" });

  const wheres = m.where.mock.calls.map(([condition]) => sql(condition));
  // Base dues from the event ledger: event-native lines carry year NULL.
  const base = wheres.find((query) => query.sql.includes('"event_member_dues_status"'));
  expect(base?.params).toEqual(["org", "event-1", "self"]);
  const attendance = wheres.find((query) => query.sql.includes('"event_participations"'));
  // Declined and cancelled rows keep their answers; only visible statuses count as attending.
  expect(attendance?.params).toEqual(["org", "event-1", "self", ...MEMBER_VISIBLE_PARTICIPATION_STATUSES]);
  expect(attendance?.params).not.toContain("declined");
  expect(attendance?.params).not.toContain("cancelled");
  const shelter = wheres.find((query) => query.sql.includes('"shelters"'));
  expect(shelter?.sql).toContain('"shelters"."event_id" = $');
  expect(shelter?.sql).toContain('"shelter_assignments"."event_id" = $');
  expect(shelter?.sql).not.toContain('"shelters"."year"');

  // The portal's gate rule: the event's own, plus the year's reusable (event-less) documents for a
  // member with an application to the event or a member-visible participation in it (playa-0i3qp.11.106).
  const docs = sql(m.docs.mock.calls[0][0].where);
  expect(docs.sql).toContain(
    '("documents"."event_id" = $2 or ("documents"."event_id" is null and "documents"."year" = $3 and (exists (select 1 from "applications" as gate_app where gate_app.org_id = $4 and gate_app.event_id = $5 and gate_app.user_id = $6) or exists (select 1 from "event_participations" as gate_part where gate_part.org_id = $7 and gate_part.event_id = $8 and gate_part.profile_id = $9 and gate_part.status in ($10, $11, $12, $13))))',
  );
  expect(docs.params).toEqual(expect.arrayContaining(["org", "event-1", 2027]));
  // Only a signature made for the event counts, so a same-year event B signature does not.
  const signatures = sql(m.signatures.mock.calls[0][0].where);
  expect(signatures.sql).toContain('"document_signatures"."event_id" = $');
  expect(signatures.params).toEqual(["org", "self", "org", "self", "event-1"]);
  const dates = sql(m.dates.mock.calls[0][0].where);
  expect(dates.sql).toContain('"important_dates"."event_id" = $');
  expect(dates.sql).toContain("lcy.event_id = $");
  expect(dates.params).toEqual(expect.arrayContaining(["event-1"]));
});
it("counts a legacy event-less waiver as unsigned until it is signed for the event", async () => {
  m.docs.mockResolvedValue([{ id: "legacy-waiver" }]);
  m.signatures.mockResolvedValue([]);
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19", EVENT);
  expect(result.unsignedDocumentsCount).toBe(1);
});
it("reads no attendance for a member outside the event", async () => {
  m.participation.mockResolvedValue([]);
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19", EVENT);
  expect(result.profile.isAttendingThisYear).toBe(false);
  expect(result.failedSections).not.toContain("profile");
});
it("shows no payment, not an unpaid one, for a member outside the event", async () => {
  m.dues.mockResolvedValue(undefined);
  // event_member_dues_status has no row for a non-participant.
  m.base.mockResolvedValue([]);
  const result = await getMobileMemberDashboard("org", "self", "2027-08-19", EVENT);
  expect(result.payment).toBeNull();
  expect(result.hasPaidBaseDues).toBe(false);
  expect(result.failedSections).not.toContain("payment");
});

it("fails for a missing profile instead of guessing", async () => {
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
