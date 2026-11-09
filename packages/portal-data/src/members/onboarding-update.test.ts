import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  year: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  upsert: vi.fn(),
  transaction: vi.fn(),
  before: vi.fn(),
  sync: vi.fn(),
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
vi.mock("./main-event-sync", () => ({
  syncMainEventParticipation: mocks.sync,
  lockAnnualYearRow: mocks.before,
  lockOrgKeyShare: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));

import { buildMemberGatePlan } from "./onboarding-gates";
import { memberOnboardingUpdateSchema, updateMemberOnboarding } from "./onboarding-update";

const base = { orgId: "camp-1", profileId: "member-1" };
const tx = {
  query: {
    profiles: { findFirst: mocks.profile },
    campYears: { findFirst: mocks.year },
  },
  update: () => ({ set: mocks.set }),
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((callback) => callback(tx));
  mocks.profile.mockResolvedValue({ id: base.profileId });
  mocks.year.mockResolvedValue({ year: 2028 });
  mocks.set.mockReturnValue({ where: mocks.where });
});

describe("member onboarding updates", () => {
  it("atomically combines scoped profile fields with the active camp year", async () => {
    const result = await updateMemberOnboarding({
      ...base,
      payload: { firstName: " Casey ", dietaryRestrictions: ["vegan"], transportMode: "burner_air" },
    });
    expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: 2028 } });
    expect(mocks.set).toHaveBeenCalledWith({ firstName: "Casey", dietaryRestrictions: ["vegan"] });
    expect(mocks.upsert).toHaveBeenCalledWith(base.profileId, 2028, base.orgId, { transportMode: "burner_air" }, tx);
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([base.profileId, base.orgId]);
    expect(dialect.sqlToQuery(mocks.year.mock.calls[0][0].where).params).toEqual([base.orgId, "active"]);
  });
  it("never writes dietary or shirt size when the save leaves them out, so a stored null stays null", async () => {
    const result = await updateMemberOnboarding({ ...base, payload: { firstName: "Casey", phone: "555" } });
    expect(result.ok).toBe(true);
    expect(mocks.set).toHaveBeenCalledWith({ firstName: "Casey", phone: "555" });
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty("dietaryRestrictions");
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty("tshirtSize");
  });
  it("checks an explicit year against the camp", async () => {
    mocks.year.mockResolvedValue({ year: 2027 });
    await updateMemberOnboarding({ ...base, payload: { year: 2027, attendanceResponse: "undecided" } });
    expect(new PgDialect().sqlToQuery(mocks.year.mock.calls[0][0].where).params).toEqual([base.orgId, 2027]);
    expect(mocks.upsert).toHaveBeenCalledWith(
      base.profileId,
      2027,
      base.orgId,
      { attendanceResponse: "undecided" },
      tx,
    );
  });
  it("does not partially write a profile when camp year is missing", async () => {
    mocks.year.mockResolvedValue(undefined);
    const result = await updateMemberOnboarding({ ...base, payload: { firstName: "Casey", shelterWizardDone: true } });
    expect(result.ok).toBe(false);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it("allows profile-only completion without an active year", async () => {
    const result = await updateMemberOnboarding({
      ...base,
      payload: { onboardingPasswordDone: true, bikeRentalInterest: false },
    });
    expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: null } });
    expect(mocks.year).not.toHaveBeenCalled();
  });
  it("rejects privileged fields before entering transaction", async () => {
    const payload = { firstName: "Casey", role: "admin" };
    const result = await updateMemberOnboarding({ ...base, payload });
    expect(result.ok).toBe(false);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("does not write for a missing member", async () => {
    mocks.profile.mockResolvedValue(undefined);
    expect(await updateMemberOnboarding({ ...base, payload: { onboardingPasswordDone: true } })).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("propagates yearly failures so transaction rolls back", async () => {
    mocks.upsert.mockRejectedValue(new Error("write failed"));
    await expect(
      updateMemberOnboarding({ ...base, payload: { firstName: "Casey", shelterWizardDone: true } }),
    ).rejects.toThrow("write failed");
  });

  describe("main event mirror (playa-0i3qp.25)", () => {
    const beforeRow = {
      attendanceResponse: "undecided",
      arrivalDate: null,
      departureDate: null,
      wantsBikeRental: null,
      bikeTypePreference: null,
      updatedAt: "2027-01-01T00:00:00.000Z",
    };

    it("syncs attendance with the resolved year and pre-edit row inside the transaction", async () => {
      mocks.year.mockResolvedValue({ year: 2027 });
      const order: string[] = [];
      mocks.before.mockImplementation(async () => {
        order.push("before");
        return beforeRow;
      });
      mocks.upsert.mockImplementation(async () => {
        order.push("upsert");
      });
      mocks.sync.mockImplementation(async () => {
        order.push("sync");
      });
      await updateMemberOnboarding({ ...base, payload: { year: 2027, attendanceResponse: "attending" } });
      expect(order).toEqual(["before", "upsert", "sync"]);
      expect(mocks.sync).toHaveBeenCalledWith(
        tx,
        base.orgId,
        base.profileId,
        2027,
        { attendanceResponse: "attending" },
        beforeRow,
        // The annual patch it just wrote wins in the final reconcile.
        mocks.upsert.mock.calls[0]?.[3],
      );
      expect(mocks.upsert.mock.calls[0]?.[3]).toMatchObject({ attendanceResponse: "attending" });
      // The pre-edit row is read FOR UPDATE on the same transaction.
      expect(mocks.before).toHaveBeenCalledWith(tx, base.orgId, base.profileId, 2027);
    });

    it("passes only main-event fields, never transport, shelter wizard or profile fields", async () => {
      await updateMemberOnboarding({
        ...base,
        payload: {
          firstName: "Casey",
          bikeRentalInterest: true,
          transportMode: "burner_air",
          shelterWizardDone: true,
          attendanceResponse: "not_attending",
        },
      });
      expect(mocks.sync).toHaveBeenCalledTimes(1);
      expect(mocks.sync.mock.calls[0][4]).toEqual({ attendanceResponse: "not_attending" });
      expect(mocks.upsert).toHaveBeenCalledWith(
        base.profileId,
        2028,
        base.orgId,
        { transportMode: "burner_air", attendanceResponse: "not_attending", shelterWizardDone: true },
        tx,
      );
    });

    // Copilot #4490184006: an annual-only first save still takes the common lock order before its
    // INSERT, so it cannot deadlock against a mirroring save on the same profile.
    it("locks before an annual-only write but does not sync the main event", async () => {
      await updateMemberOnboarding({ ...base, payload: { transportMode: "burner_air", shelterWizardDone: true } });
      expect(mocks.before).toHaveBeenCalledWith(tx, base.orgId, base.profileId, 2028);
      expect(mocks.before.mock.invocationCallOrder[0]).toBeLessThan(mocks.upsert.mock.invocationCallOrder[0] ?? 0);
      expect(mocks.sync).not.toHaveBeenCalled();
    });

    it("propagates a sync failure so the annual write rolls back", async () => {
      mocks.sync.mockRejectedValue(new Error("sync failed"));
      await expect(updateMemberOnboarding({ ...base, payload: { attendanceResponse: "attending" } })).rejects.toThrow(
        "sync failed",
      );
    });
  });
});

describe("member onboarding dietary answers (playa-0i3qp.11.47)", () => {
  it("drops 'none' beside a real answer, blanks and padding before storing", () => {
    const update = memberOnboardingUpdateSchema.parse({ dietaryRestrictions: ["None", " NONE ", "  ", " Vegan"] });
    expect(update.dietaryRestrictions).toEqual(["Vegan"]);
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

describe("a member who answers 'None' in onboarding (PR #2349 review)", () => {
  it.each([["None"], [" none "], ["NONE", "none"]])('stores %j as "None" and satisfies the gate', (...answer) => {
    const update = memberOnboardingUpdateSchema.parse({ dietaryRestrictions: answer });
    expect(update.dietaryRestrictions).toEqual(["None"]);
    expect(dietaryGateComplete(update.dietaryRestrictions)).toBe(true);
  });
});
