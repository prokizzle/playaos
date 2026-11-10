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
  sync: vi.fn(),
  lockYear: vi.fn(),
  release: vi.fn(),
  eventFields: vi.fn(),
}));
vi.mock("../participation/member-profile-read", () => ({ readMemberEventParticipationFields: mocks.eventFields }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: mocks.transaction,
    select: mocks.readSelect,
    query: { campYears: { findFirst: mocks.camp } },
  },
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: mocks.release }));
vi.mock("./main-event-sync", () => ({
  syncMainEventParticipation: mocks.sync,
  lockAnnualYearRow: mocks.memberYear,
  lockMemberYear: mocks.lockYear,
  lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
  lockMainEventsInOrder: vi.fn().mockResolvedValue(undefined),
}));

import { profiles } from "@playa-os/db/schema/profiles";

import { buildMemberGatePlan } from "./onboarding-gates";
import {
  getMemberSelfProfile,
  MEMBER_CAMP_YEAR_FIELDS,
  memberSelfProfilePatchSchema,
  memberSelfProfileSchema,
  updateMemberSelfProfile,
} from "./self-profile";

const org = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const tx = {
  select: () => ({
    from: (table: unknown) => ({
      where: (condition: unknown) => {
        mocks.selectWhere(condition);
        if (table === profiles) return { for: mocks.lock };
        // History is read twice: plain for the years to lock, then FOR UPDATE for pre-edit values.
        const rows = mocks.history(condition);
        return Object.assign(rows, { for: () => rows });
      },
    }),
  }),
  query: {
    profiles: { findFirst: mocks.profile },
    campYears: { findFirst: mocks.camp },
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
  mocks.history.mockResolvedValue([{ year: 2024, attendanceResponse: "attending" }, { year: 2025 }]);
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
  it("stores dietary answers trimmed, without blanks, duplicates or a 'none' beside a real answer (playa-0i3qp.11.47)", () => {
    const patch = memberSelfProfilePatchSchema.parse({
      profile: { dietaryRestrictions: ["None", " NONE ", "  ", "Peanuts ", "peanuts"] },
    });
    expect(patch.profile?.dietaryRestrictions).toEqual(["Peanuts"]);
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
    // The profile lock is lockEditProfiles' (org, id) select, shared with the event and admin writers.
    expect(new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[0][0]).params).toEqual([org, member]);
    expect(new PgDialect().sqlToQuery(mocks.selectWhere.mock.calls[1][0]).params).toEqual([
      org,
      member,
      new Date().getUTCFullYear(),
    ]);
    // The profile write comes first, before any mirror can lock shifts (playa-0i3qp.5).
    expect(mocks.set.mock.calls[0][0]).toEqual({ bio: "Hello" });
    expect(mocks.set.mock.calls[1][0]).toEqual({ attendanceResponse: "not_attending", updatedAt: expect.any(String) });
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[1][0]).params).toEqual([org, member, 2024]);
    expect(mocks.upsert).toHaveBeenNthCalledWith(1, member, 2025, org, { attendanceResponse: "attending" }, tx);
    expect(mocks.upsert).toHaveBeenNthCalledWith(2, member, 2026, org, { attendanceResponse: "attending" }, tx);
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
  it("locks the profile row before the annual row, like every other member writer", async () => {
    await updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } });
    expect(mocks.lock).toHaveBeenCalledWith("update");
    expect(mocks.memberYear).toHaveBeenCalled();
    expect(mocks.lock.mock.invocationCallOrder[0]).toBeLessThan(mocks.memberYear.mock.invocationCallOrder[0]);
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
    // The profile write ran first; the rejection rolls the whole transaction back.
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

  it("refuses an inverted arrival/departure pair sent together (playa-0i3qp.11.2.36)", () => {
    const inverted = memberSelfProfilePatchSchema.safeParse({
      campYear: { arrivalDate: "2026-09-01", departureDate: "2026-08-25" },
    });
    expect(inverted.success).toBe(false);
    expect(inverted.error?.issues[0]).toMatchObject({
      message: "Arrival date must be on or before departure date",
      path: ["campYear", "arrivalDate"],
    });
    expect(
      memberSelfProfilePatchSchema.safeParse({ campYear: { arrivalDate: "2026-08-25", departureDate: "2026-09-01" } })
        .success,
    ).toBe(true);
  });
});

describe("main-event mirror (playa-0i3qp.25)", () => {
  /** Each sync call as [year, patch, before], after checking it ran in this transaction for this member. */
  const syncCalls = () =>
    mocks.sync.mock.calls.map(([syncTx, syncOrg, syncMember, ...rest]) => {
      expect([syncTx, syncOrg, syncMember]).toEqual([tx, org, member]);
      // Every mirror defers its seat release to the end of the transaction.
      expect(rest.at(-1)).toEqual({ deferSeatRelease: true });
      const [year, patch, before, annualPatch] = rest;
      return annualPatch === undefined ? [year, patch, before] : [year, patch, before, annualPatch];
    });
  const order = (mock: { mock: { invocationCallOrder: number[] } }, index = 0) =>
    mock.mock.invocationCallOrder[index] ?? Number.NaN;

  it("mirrors the travel edit onto the resolved year's main event after the upsert, in the same transaction", async () => {
    const before = { arrivalDate: "2027-08-21", attendanceResponse: "undecided" };
    mocks.memberYear.mockResolvedValue(before);
    await updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } });
    expect(mocks.sync).toHaveBeenCalledTimes(1);
    expect(mocks.sync).toHaveBeenCalledWith(
      tx,
      org,
      member,
      2027,
      { arrivalDate: "2027-08-22" },
      before,
      { arrivalDate: "2027-08-22" },
      { deferSeatRelease: true },
    );
    expect(order(mocks.sync)).toBeGreaterThan(order(mocks.upsert));
    // The pre-edit row is read FOR UPDATE on the same transaction, before the upsert.
    expect(mocks.memberYear).toHaveBeenCalledWith(tx, org, member, 2027);
    expect(order(mocks.memberYear)).toBeLessThan(order(mocks.upsert));
  });

  it("targets the requested year, not the active one", async () => {
    mocks.camp.mockResolvedValue({ year: 2026 });
    await updateMemberSelfProfile(org, member, { year: 2026, campYear: { wantsBikeRental: true } });
    expect(mocks.sync).toHaveBeenCalledWith(
      tx,
      org,
      member,
      2026,
      { wantsBikeRental: true },
      expect.anything(),
      { wantsBikeRental: true },
      { deferSeatRelease: true },
    );
  });

  it("passes only main-event fields, keeping explicit nulls", async () => {
    await updateMemberSelfProfile(org, member, {
      campYear: {
        attendanceResponse: "attending",
        departureDate: null,
        wantsBikeRental: false,
        bikeTypePreference: null,
        isStrike: true,
        transportMode: null,
        cookOrCleanPreference: "cook",
        containerItemCount: 2,
      },
    });
    expect(syncCalls()).toEqual([
      [
        2027,
        { attendanceResponse: "attending", departureDate: null, wantsBikeRental: false, bikeTypePreference: null },
        expect.anything(),
        // The whole submitted annual patch wins in the final reconcile, annual-only fields included.
        {
          attendanceResponse: "attending",
          departureDate: null,
          wantsBikeRental: false,
          bikeTypePreference: null,
          isStrike: true,
          transportMode: null,
          cookOrCleanPreference: "cook",
          containerItemCount: 2,
        },
      ],
    ]);
  });

  it("releases seats once, after the profile write and every mirror", async () => {
    mocks.history.mockResolvedValue([{ year: 2024, attendanceResponse: "attending" }]);
    mocks.sync.mockResolvedValueOnce("event-b").mockResolvedValueOnce(null).mockResolvedValueOnce("event-a");
    await updateMemberSelfProfile(org, member, {
      yearsAttended: [2025],
      profile: { referredByUserId: "33333333-3333-4333-8333-333333333333" },
      campYear: { arrivalDate: "2027-08-22" },
    });
    expect(mocks.release.mock.calls).toEqual([
      [tx, { orgId: org, eventId: "event-a", profileId: member }],
      [tx, { orgId: org, eventId: "event-b", profileId: member }],
    ]);
    expect(order(mocks.release)).toBeGreaterThan(order(mocks.sync, mocks.sync.mock.calls.length - 1));
    expect(order(mocks.release)).toBeGreaterThan(order(mocks.upsert, mocks.upsert.mock.calls.length - 1));
    expect(order(mocks.set, 0)).toBeLessThan(order(mocks.sync, 0));
  });

  it("skips the main-event sync when no main-event field changed", async () => {
    await updateMemberSelfProfile(org, member, { campYear: { isStrike: true } });
    expect(mocks.upsert).toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("does not mirror profile-only edits", async () => {
    await updateMemberSelfProfile(org, member, { profile: { bio: "Hello" } });
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("mirrors each history year's attendance with that year's pre-edit row", async () => {
    const row2024 = { year: 2024, attendanceResponse: "attending", wantsBikeRental: true, updatedAt: "2024-01-01" };
    const row2025 = { year: 2025, attendanceResponse: "undecided", wantsBikeRental: null, updatedAt: "2025-01-01" };
    mocks.history.mockResolvedValue([row2024, row2025]);
    await updateMemberSelfProfile(org, member, { yearsAttended: [2025, 2026] });
    expect(syncCalls()).toEqual([
      [2024, { attendanceResponse: "not_attending" }, row2024],
      [2025, { attendanceResponse: "attending" }, row2025],
      [2026, { attendanceResponse: "attending" }, undefined],
    ]);
    expect(order(mocks.sync, 0)).toBeGreaterThan(order(mocks.where, 0));
    expect(order(mocks.sync, 1)).toBeGreaterThan(order(mocks.upsert, 0));
    expect(order(mocks.sync, 2)).toBeGreaterThan(order(mocks.upsert, 1));
  });

  it("locks every history year it may mirror, ascending, before reading the pre-edit rows", async () => {
    mocks.history.mockResolvedValue([{ year: 2025 }, { year: 2024, attendanceResponse: "attending" }]);
    await updateMemberSelfProfile(org, member, { yearsAttended: [2026, 2023] });
    expect(mocks.lockYear.mock.calls.map(([, target]) => target.year)).toEqual([2023, 2024, 2025, 2026]);
    expect(mocks.lockYear).toHaveBeenCalledWith(tx, { orgId: org, profileId: member, year: 2023 });
    // The second history read (pre-edit values) runs after the last lock.
    expect(mocks.lockYear.mock.invocationCallOrder.at(-1)).toBeLessThan(order(mocks.history, 1));
    expect(order(mocks.history, 0)).toBeLessThan(order(mocks.lockYear, 0));
  });

  it("leaves an unchanged attended year untouched so its updatedAt does not outrank a newer event answer", async () => {
    const row2025 = { year: 2025, attendanceResponse: "attending", wantsBikeRental: true, updatedAt: "2025-01-01" };
    mocks.history.mockResolvedValue([row2025]);
    await updateMemberSelfProfile(org, member, { yearsAttended: [2025, 2026] });
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledWith(member, 2026, org, { attendanceResponse: "attending" }, tx);
    expect(syncCalls()).toEqual([[2026, { attendanceResponse: "attending" }, undefined]]);
  });

  it("does not rewrite an un-ticked year that was never attended, so its updatedAt stays put", async () => {
    const row2024 = { year: 2024, attendanceResponse: "undecided", updatedAt: "2024-01-01" };
    const row2025 = { year: 2025, attendanceResponse: null, updatedAt: "2025-01-01" };
    mocks.history.mockResolvedValue([row2024, row2025]);
    await updateMemberSelfProfile(org, member, { yearsAttended: [] });
    expect(mocks.set).not.toHaveBeenCalledWith(expect.objectContaining({ attendanceResponse: "not_attending" }));
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("rolls back the annual write when the mirror fails", async () => {
    mocks.sync.mockRejectedValue(new Error("sync failed"));
    await expect(updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } })).rejects.toThrow(
      "sync failed",
    );
    expect(mocks.notify).not.toHaveBeenCalled();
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

describe("member profile event read (ADR-132, playa-0i3qp.11.3.6)", () => {
  const eventId = "33333333-3333-4333-8333-333333333333";
  const readProfileAndHistory = () => {
    const profileWhere = vi.fn(() => ({ limit: () => Promise.resolve([{ id: member }]) }));
    const historyWhere = vi.fn(() => Promise.resolve([{ year: 2025 }]));
    for (const where of [profileWhere, historyWhere]) {
      mocks.readSelect.mockImplementationOnce(() => ({ from: () => ({ where }) }));
    }
  };
  beforeEach(() => {
    mocks.readSelect.mockReset();
    mocks.camp.mockReset();
    mocks.eventFields.mockReset();
  });

  it("reads the event's participation as the travel state, never the annual row", async () => {
    readProfileAndHistory();
    mocks.eventFields.mockResolvedValue({ arrivalDate: "2027-08-20", attendanceResponse: "attending" });
    const result = await getMemberSelfProfile(org, member, { year: 2027, eventId });
    expect(mocks.eventFields).toHaveBeenCalledWith({ orgId: org, eventId, profileId: member }, 2027);
    expect(mocks.camp).not.toHaveBeenCalled();
    expect(result?.yearsAttended).toEqual([2025]);
    expect(result?.campYear).toMatchObject({ year: 2027, arrivalDate: "2027-08-20", attendanceResponse: "attending" });
    // Every annual field name is present; one the event does not hold reads as null.
    expect(Object.keys(result?.campYear ?? {}).sort()).toEqual(["year", ...MEMBER_CAMP_YEAR_FIELDS].sort());
    expect(result?.campYear).toMatchObject({ departureDate: null });
  });

  it("reads an event's free-text travel times the annual contract cannot carry as null", async () => {
    readProfileAndHistory();
    mocks.eventFields.mockResolvedValue({
      arrivalDate: "2027-08-20",
      arrivalTime: "late night",
      burnerBusArrivalTime: "around noon",
    });
    const result = await getMemberSelfProfile(org, member, { year: 2027, eventId });
    expect(result?.campYear).toMatchObject({
      arrivalDate: "2027-08-20",
      arrivalTime: null,
      burnerBusArrivalTime: null,
    });
    // The read parses under the published response schema instead of failing as a 500.
    expect(memberSelfProfileSchema.shape.campYear.safeParse(result?.campYear).success).toBe(true);
  });

  it("reads a non-participant's travel state as null", async () => {
    readProfileAndHistory();
    mocks.eventFields.mockResolvedValue(null);
    expect((await getMemberSelfProfile(org, member, { year: 2027, eventId }))?.campYear).toBeNull();
  });
});

/** The required-profile gate with every field set except the dietary answer under test. */
function dietaryGateComplete(dietaryRestrictions: string[] | undefined): boolean {
  const plan = buildMemberGatePlan({
    year: 2027,
    profile: {
      role: "member",
      onboardingPasswordDone: true,
      firstName: "Test",
      lastName: "Camper",
      phone: "555",
      emergencyContactName: "Friend",
      emergencyContactPhone: "556",
      dietaryRestrictions: dietaryRestrictions ?? null,
      tshirtSize: "M",
    },
    campYear: { attendanceResponse: "attending", transportMode: "car", shelterWizardDone: true },
    documents: [],
    signedDocumentIds: [],
    hasConfirmedShelter: true,
  });
  const profile = plan.steps.find((step) => step.id === "profile");
  return profile?.requirements.find((item) => item.id === "dietary_restrictions")?.complete === true;
}

describe("a member who answers 'None' (PR #2349 review)", () => {
  it.each([["None"], [" none "], ["NONE", "none"]])('stores %j as "None" and satisfies the gate', (...answer) => {
    const patch = memberSelfProfilePatchSchema.parse({ profile: { dietaryRestrictions: answer } });
    expect(patch.profile?.dietaryRestrictions).toEqual(["None"]);
    expect(dietaryGateComplete(patch.profile?.dietaryRestrictions)).toBe(true);
  });
});
