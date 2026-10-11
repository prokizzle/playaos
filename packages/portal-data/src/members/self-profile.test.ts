import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  profile: vi.fn(),
  camp: vi.fn(),
  memberYear: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  upsert: vi.fn(),
  notify: vi.fn(),
  lock: vi.fn(),
  history: vi.fn(),
  selectWhere: vi.fn(),
  readSelect: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: mocks.transaction,
    select: mocks.readSelect,
    query: { campYears: { findFirst: mocks.camp } },
  },
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));

import { profiles } from "@playa-os/db/schema/profiles";

import { getMemberSelfProfile, memberSelfProfilePatchSchema, updateMemberSelfProfile } from "./self-profile";

const org = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const tx = {
  select: () => ({
    from: (table: unknown) => ({
      where: (condition: unknown) => {
        mocks.selectWhere(condition);
        return table === profiles ? { for: mocks.lock } : mocks.history(condition);
      },
    }),
  }),
  query: {
    profiles: { findFirst: mocks.profile },
    campYears: { findFirst: mocks.camp },
    memberCampYears: { findFirst: mocks.memberYear },
  },
  update: () => ({ set: mocks.set }),
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async (fn) => {
    const result = await fn(tx);
    expect(mocks.notify).not.toHaveBeenCalled();
    return result;
  });
  mocks.profile.mockResolvedValue({ id: member, firstName: "Ada", lastName: "Lovelace" });
  mocks.camp.mockResolvedValue({ year: 2027 });
  mocks.memberYear.mockResolvedValue({ arrivalDate: "2027-08-21" });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.lock.mockResolvedValue([{ id: member }]);
  mocks.history.mockResolvedValue([{ year: 2024 }, { year: 2025 }]);
});
describe("member self profile transaction", () => {
  it("updates only submitted emergency fields without requiring an active year", async () => {
    expect(await updateMemberSelfProfile(org, member, { profile: { emergencyContactPhone: "123" } })).toEqual({
      ok: true,
      value: { profileId: member, year: null },
    });
    expect(mocks.set).toHaveBeenCalledWith({ emergencyContactPhone: "123" });
    expect(mocks.camp).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([member, org]);
    expect(new PgDialect().sqlToQuery(mocks.profile.mock.calls[0][0].where).params).toEqual([member, org]);
  });
  it("validates year before writing either profile or travel", async () => {
    mocks.camp.mockResolvedValue(undefined);
    expect(
      await updateMemberSelfProfile(org, member, { profile: { bio: "test" }, campYear: { isStrike: true } }),
    ).toMatchObject({ ok: false, code: "validation" });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("uses the org active year and sends change notifications after commit", async () => {
    await updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22", isStrike: false } });
    expect(mocks.upsert).toHaveBeenCalledWith(member, 2027, org, { arrivalDate: "2027-08-22", isStrike: false }, tx);
    expect(new PgDialect().sqlToQuery(mocks.camp.mock.calls[0][0].where).params).toEqual([org, "active"]);
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: org,
        memberId: member,
        changeDetails: ["Arrival date: 2027-08-21 → 2027-08-22"],
      }),
    );
  });
  it("does not notify when a travel write rolls back", async () => {
    mocks.upsert.mockRejectedValue(new Error("write failed"));
    await expect(updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } })).rejects.toThrow(
      "write failed",
    );
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("rejects cross-camp or ineligible referrers before writes", async () => {
    mocks.profile.mockResolvedValueOnce({ id: member }).mockResolvedValueOnce(undefined);
    const referrer = "33333333-3333-4333-8333-333333333333";
    expect(await updateMemberSelfProfile(org, member, { profile: { referredByUserId: referrer } })).toMatchObject({
      ok: false,
      code: "validation",
    });
    const params = new PgDialect().sqlToQuery(mocks.profile.mock.calls[1][0].where).params;
    expect(params).toEqual([org, referrer, member, "member", "admin", "super_admin"]);
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("supports a single-name member without inventing a surname", () => {
    expect(memberSelfProfilePatchSchema.parse({ profile: { firstName: "Cher", lastName: "" } }).profile).toEqual({
      firstName: "Cher",
      lastName: "",
    });
  });
  it("replaces attendance flags without deleting annual travel or ticket records", async () => {
    const result = await updateMemberSelfProfile(org, member, {
      yearsAttended: [2025, 2026],
      profile: { bio: "Hello" },
    });
    expect(result.ok).toBe(true);
    expect(mocks.lock).toHaveBeenCalledWith("update");
    expect(new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[0][0]).params).toEqual([member, org]);
    expect(new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[1][0]).params).toEqual([
      org,
      member,
      new Date().getUTCFullYear(),
    ]);
    expect(mocks.set.mock.calls[0][0]).toEqual({ attendanceResponse: "not_attending", updatedAt: expect.any(String) });
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([org, member, 2024]);
    expect(mocks.upsert).toHaveBeenNthCalledWith(1, member, 2025, org, { attendanceResponse: "attending" }, tx);
    expect(mocks.upsert).toHaveBeenNthCalledWith(2, member, 2026, org, { attendanceResponse: "attending" }, tx);
    expect(mocks.set).toHaveBeenLastCalledWith({ bio: "Hello" });
    expect(mocks.camp).not.toHaveBeenCalled();
  });
  it("accepts an empty history without deleting rows or resetting their other fields", async () => {
    expect((await updateMemberSelfProfile(org, member, { yearsAttended: [] })).ok).toBe(true);
    expect(mocks.set).toHaveBeenCalledWith({ attendanceResponse: "not_attending", updatedAt: expect.any(String) });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("does not write an empty removal set and preserves explicit annual attendance after history", async () => {
    mocks.history.mockResolvedValue([]);
    await updateMemberSelfProfile(org, member, {
      yearsAttended: [2025],
      campYear: { attendanceResponse: "attending" },
    });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenLastCalledWith(member, 2027, org, { attendanceResponse: "attending" }, tx);
  });
  it("does not write history after losing the profile while acquiring its lock", async () => {
    mocks.lock.mockResolvedValue([]);
    expect(await updateMemberSelfProfile(org, member, { yearsAttended: [2025] })).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(mocks.history).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("propagates history write failures through the same profile transaction", async () => {
    mocks.upsert.mockRejectedValueOnce(new Error("history write failed"));
    await expect(
      updateMemberSelfProfile(org, member, { yearsAttended: [2025], profile: { bio: "Hello" } }),
    ).rejects.toThrow("history write failed");
    expect(mocks.set).not.toHaveBeenCalledWith({ bio: "Hello" });
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it.each([
    { yearsAttended: [2025, 2025] },
    { yearsAttended: [2099] },
    { yearsAttended: [1899] },
    { yearsAttended: [2025.5] },
  ])("rejects invalid attendance years %j", ({ yearsAttended }) => {
    expect(memberSelfProfilePatchSchema.safeParse({ yearsAttended }).success).toBe(false);
  });
});

describe("member profile history read", () => {
  it("keeps the active planning year separate from past confirmed attendance", async () => {
    const profileWhere = vi.fn(() => ({ limit: () => Promise.resolve([{ id: member }]) }));
    const annualWhere = vi.fn(() => ({ limit: () => Promise.resolve([{ year: 2027 }]) }));
    const historyWhere = vi.fn(() => Promise.resolve([{ year: 2025 }]));
    for (const where of [profileWhere, annualWhere, historyWhere]) {
      mocks.readSelect.mockImplementationOnce(() => ({ from: () => ({ where }) }));
    }
    expect(await getMemberSelfProfile(org, member)).toMatchObject({
      campYear: { year: 2027 },
      yearsAttended: [2025],
    });
    const condition = (historyWhere.mock.calls as unknown[][])[0][0];
    const sql = new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(sql.params).toEqual([org, member, "attending", new Date().getUTCFullYear()]);
    expect(sql.sql).toContain("<=");
  });
});
