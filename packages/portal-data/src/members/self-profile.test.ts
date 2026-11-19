import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  ownedYears: vi.fn(),
  eventAttended: vi.fn(),
  transaction: vi.fn(),
  profile: vi.fn(),
  camp: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  notify: vi.fn(),
  lock: vi.fn(),
  lockOrg: vi.fn(),
  selectWhere: vi.fn(),
  readSelect: vi.fn(),
  write: vi.fn(),
  history: vi.fn(),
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
vi.mock("../participation/write", () => ({ writeParticipation: mocks.write, setAttendedYears: mocks.history }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mocks.lockOrg }));
vi.mock("../queries/camp-years", () => ({
  eventOwnedYears: mocks.ownedYears,
  eventAttendedYears: mocks.eventAttended,
}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: mocks.release }));

import { eventParticipations } from "@playa-os/db/schema";
import { profiles } from "@playa-os/db/schema/profiles";

import { buildMemberGatePlan } from "./onboarding-gates";
import {
  findMemberReferrers,
  getMemberSelfProfile,
  MEMBER_CAMP_YEAR_FIELDS,
  memberSelfProfilePatchSchema,
  memberSelfProfileSchema,
  updateMemberSelfProfile,
} from "./self-profile";

const org = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const EVENT = "44444444-4444-4444-8444-444444444444";
const tx = {
  select: () => ({
    from: (table: unknown) => ({
      where: (condition: unknown) => {
        mocks.selectWhere(condition);
        if (table === profiles) return { for: mocks.lock };
        throw new Error("unexpected select");
      },
    }),
  }),
  query: {
    profiles: { findFirst: mocks.profile },
    campYears: { findFirst: mocks.camp },
  },
  update: () => ({ set: mocks.set }),
};
const written = (preEdit: Record<string, unknown> = {}) => ({
  annualYear: 2027,
  event: { status: "written", eventId: EVENT, participationId: "p-1", created: false },
  preEdit,
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.ownedYears.mockResolvedValue(new Set());
  mocks.eventAttended.mockResolvedValue(new Set());
  mocks.transaction.mockImplementation(async (fn) => {
    const result = await fn(tx);
    expect(mocks.notify).not.toHaveBeenCalled();
    return result;
  });
  mocks.profile.mockResolvedValue({ id: member, firstName: "Ada", lastName: "Lovelace" });
  mocks.camp.mockResolvedValue({ year: 2027 });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.lock.mockResolvedValue([{ id: member }]);
  mocks.write.mockResolvedValue(written({ arrivalDate: "2027-08-21" }));
});
describe("member self profile transaction", () => {
  it("updates only submitted emergency fields without requiring an active year", async () => {
    expect(await updateMemberSelfProfile(org, member, { profile: { emergencyContactPhone: "123" } }, 2027)).toEqual({
      ok: true,
      value: { profileId: member, year: null },
    });
    expect(mocks.set).toHaveBeenCalledWith({ emergencyContactPhone: "123" });
    expect(mocks.camp).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.lockOrg).not.toHaveBeenCalled();
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([member, org]);
    expect(new PgDialect().sqlToQuery(mocks.profile.mock.calls[0][0].where).params).toEqual([member, org]);
  });
  it("validates year before writing either profile or travel", async () => {
    mocks.camp.mockResolvedValue(undefined);
    expect(
      await updateMemberSelfProfile(org, member, { profile: { bio: "test" }, campYear: { isStrike: true } }, 2027),
    ).toMatchObject({ ok: false, code: "validation" });
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("refuses camp fields without reading camp years when no year is configured", async () => {
    expect(await updateMemberSelfProfile(org, member, { campYear: { isStrike: true } }, null)).toMatchObject({
      ok: false,
      code: "validation",
    });
    expect(mocks.camp).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("writes the caller's year through the participation writer and notifies after commit", async () => {
    await updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22", isStrike: false } }, 2027);
    expect(mocks.write).toHaveBeenCalledWith(
      tx,
      { orgId: org, profileId: member, scope: { year: 2027 } },
      { arrivalDate: "2027-08-22", isStrike: false },
      { create: false, capturePreEdit: true, deferSeatRelease: true },
    );
    expect(new PgDialect().sqlToQuery(mocks.camp.mock.calls[0][0].where).params).toEqual([org, 2027]);
    // The notice compares against the writer's pre-edit values.
    expect(mocks.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: org,
        memberId: member,
        changeDetails: ["Arrival date: 2027-08-21 → 2027-08-22"],
      }),
    );
  });
  it("targets the year the caller passes", async () => {
    mocks.camp.mockResolvedValue({ year: 2026 });
    await updateMemberSelfProfile(org, member, { year: 2026, campYear: { departureDate: "2026-09-01" } }, 2026);
    expect(new PgDialect().sqlToQuery(mocks.camp.mock.calls[0][0].where).params).toEqual([org, 2026]);
    expect(mocks.write.mock.calls[0][1]).toEqual({ orgId: org, profileId: member, scope: { year: 2026 } });
  });
  it("does not notify when nothing a member sees changed", async () => {
    mocks.write.mockResolvedValue(written({ arrivalDate: "2027-08-22" }));
    await updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } }, 2027);
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("does not notify when a travel write rolls back", async () => {
    mocks.write.mockRejectedValue(new Error("write failed"));
    await expect(
      updateMemberSelfProfile(org, member, { campYear: { arrivalDate: "2027-08-22" } }, 2027),
    ).rejects.toThrow("write failed");
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("takes the org, then the profile, then writes the profile before the participation", async () => {
    await updateMemberSelfProfile(
      org,
      member,
      { profile: { bio: "Hi" }, campYear: { arrivalDate: "2027-08-22" } },
      2027,
    );
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0] ?? 0;
    expect(mocks.lockOrg).toHaveBeenCalledWith(tx, org);
    expect(order(mocks.lockOrg)).toBeLessThan(order(mocks.lock));
    expect(order(mocks.lock)).toBeLessThan(order(mocks.set));
    expect(order(mocks.set)).toBeLessThan(order(mocks.write));
  });
  it("releases the written event's seats once, after the profile and participation writes", async () => {
    await updateMemberSelfProfile(
      org,
      member,
      {
        profile: { bio: "Hi" },
        campYear: { attendanceResponse: "not_attending" },
      },
      2027,
    );
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.release).toHaveBeenCalledWith(tx, { orgId: org, eventId: EVENT, profileId: member });
    expect(mocks.release.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.write.mock.invocationCallOrder[0] ?? 0);
  });
  it("releases no seats when the year has no main event to write", async () => {
    mocks.write.mockResolvedValue({
      annualYear: 2027,
      event: { status: "skipped", reason: "no_main_event" },
      preEdit: {},
    });
    await updateMemberSelfProfile(org, member, { campYear: { attendanceResponse: "not_attending" } }, 2027);
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("rejects cross-camp or ineligible referrers before writes", async () => {
    mocks.profile.mockResolvedValueOnce({ id: member }).mockResolvedValueOnce(undefined);
    const referrer = "33333333-3333-4333-8333-333333333333";
    expect(await updateMemberSelfProfile(org, member, { profile: { referredByUserId: referrer } }, 2027)).toMatchObject(
      {
        ok: false,
        code: "validation",
      },
    );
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

describe("attendance history (ADR-132 annual-only, playa-0i3qp.11.5.4)", () => {
  it("writes the history through the annual helper and never the participation writer", async () => {
    const result = await updateMemberSelfProfile(
      org,
      member,
      {
        yearsAttended: [2025, 2026],
        profile: { bio: "Hello" },
      },
      2027,
    );
    expect(result.ok).toBe(true);
    expect(mocks.history).toHaveBeenCalledWith(
      tx,
      { orgId: org, profileId: member },
      [2025, 2026],
      new Date().getUTCFullYear(),
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.release).not.toHaveBeenCalled();
    expect(mocks.camp).not.toHaveBeenCalled();
  });
  it("takes the org and profile locks, then the profile write, before the history", async () => {
    await updateMemberSelfProfile(org, member, { yearsAttended: [], profile: { bio: "Hello" } }, 2027);
    const order = (fn: { mock: { invocationCallOrder: number[] } }) => fn.mock.invocationCallOrder[0] ?? 0;
    expect(order(mocks.lockOrg)).toBeLessThan(order(mocks.lock));
    expect(order(mocks.set)).toBeLessThan(order(mocks.history));
  });
  it("writes history before the current year's travel edit, so the explicit answer wins", async () => {
    await updateMemberSelfProfile(
      org,
      member,
      {
        yearsAttended: [2025],
        campYear: { attendanceResponse: "attending" },
      },
      2027,
    );
    expect(mocks.history.mock.invocationCallOrder[0]).toBeLessThan(mocks.write.mock.invocationCallOrder[0] ?? 0);
  });
  it("does not write history after losing the profile while acquiring its lock", async () => {
    mocks.lock.mockResolvedValue([]);
    expect(await updateMemberSelfProfile(org, member, { yearsAttended: [2025] }, 2027)).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(mocks.history).not.toHaveBeenCalled();
  });
  it("propagates history write failures through the same profile transaction", async () => {
    mocks.history.mockRejectedValueOnce(new Error("history write failed"));
    await expect(
      updateMemberSelfProfile(org, member, { yearsAttended: [2025], profile: { bio: "Hello" } }, 2027),
    ).rejects.toThrow("history write failed");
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
    expect(await getMemberSelfProfile(org, member, { year: 2027 })).toMatchObject({
      campYear: { year: 2027 },
      yearsAttended: [2025],
    });
    const condition = (historyWhere.mock.calls as unknown[][])[0][0];
    const sql = new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);
    expect(sql.params).toEqual([org, member, "attending", new Date().getUTCFullYear()]);
    expect(sql.sql).toContain("<=");
  });

  it("reads an event-owned year's tick from the event, never its annual row", async () => {
    const thisYear = new Date().getUTCFullYear();
    const profileWhere = vi.fn(() => ({ limit: () => Promise.resolve([{ id: member }]) }));
    const annualWhere = vi.fn(() => ({ limit: () => Promise.resolve([]) }));
    // Annual says attending in 2024 (event-owned) and 2023 (no event); the event says not for 2024.
    const historyWhere = vi.fn(() => Promise.resolve([{ year: 2023 }, { year: 2024 }]));
    for (const where of [profileWhere, annualWhere, historyWhere]) {
      mocks.readSelect.mockImplementationOnce(() => ({ from: () => ({ where }) }));
    }
    mocks.ownedYears.mockResolvedValue(new Set([2024, 2025, thisYear + 1]));
    mocks.eventAttended.mockResolvedValue(new Set([2025, thisYear + 1]));
    expect((await getMemberSelfProfile(org, member, { year: 2027 }))?.yearsAttended).toEqual([2023, 2025]);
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
    expect(mocks.eventFields).toHaveBeenCalledWith({ orgId: org, eventId, profileId: member }, 2027, {
      memberVisibleOnly: true,
    });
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
  it.each(["declined", "cancelled"])(
    "reads a %s participation as a non-participant, not its retained travel values (playa-0i3qp.11.3.18)",
    async (status) => {
      // The real reader, over a transaction whose participation lookup finds the retained row.
      const { readMemberEventParticipationFields: actual } = await vi.importActual<
        typeof import("../participation/member-profile-read")
      >("../participation/member-profile-read");
      mocks.eventFields.mockImplementation(actual);
      mocks.transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
        fn({
          select: () => ({
            from: (table: unknown) => ({
              where: () => ({
                limit: async () =>
                  table === eventParticipations
                    ? [{ id: "p-1", status, attendanceResponse: "attending", arrivalDate: "2027-08-20" }]
                    : [],
              }),
            }),
          }),
        }),
      );
      readProfileAndHistory();
      expect((await getMemberSelfProfile(org, member, { year: 2027, eventId }))?.campYear).toBeNull();
    },
  );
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

describe("findMemberReferrers (ADR-130)", () => {
  it("matches names with the shared accent-insensitive, fuzzy predicate on the trimmed query", async () => {
    let where: unknown;
    mocks.readSelect.mockReturnValue({
      from: () => ({
        where: (condition: unknown) => {
          where = condition;
          return { limit: async () => [] };
        },
      }),
    });

    await findMemberReferrers(org, member, "  Jose%  ");

    const query = new PgDialect().sqlToQuery(where as never);
    expect(query.sql).toContain("strpos(lower(public.immutable_unaccent(");
    expect(query.sql).toContain("public.word_similarity");
    expect(query.sql).not.toContain("ilike");
    expect(query.params).toEqual(expect.arrayContaining([org, member, "Jose%"]));
  });

  it("does not search for a query shorter than two characters after trimming", async () => {
    await expect(findMemberReferrers(org, member, " a ")).resolves.toEqual([]);
    expect(mocks.readSelect).not.toHaveBeenCalled();
  });
});
