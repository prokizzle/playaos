import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  year: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  write: vi.fn(),
  lockOrg: vi.fn(),
  transaction: vi.fn(),
  participationStatus: vi.fn(),
}));
vi.mock("../participation/write", () => ({ writeParticipation: mocks.write }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: mocks.lockOrg }));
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
  // isVisibleParticipation's post-write status read: select → from → where → limit.
  select: () => ({ from: () => ({ where: () => ({ limit: mocks.participationStatus }) }) }),
};
const written = (annualYear: number | null, eventId = "event-1") => ({
  annualYear,
  event: { status: "written", eventId, participationId: "p-1", created: false },
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((callback) => callback(tx));
  mocks.profile.mockResolvedValue({ id: base.profileId });
  mocks.year.mockResolvedValue({ year: 2028 });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.participationStatus.mockResolvedValue([{ status: "confirmed" }]);
  mocks.write.mockImplementation(async (_tx, target) => written("year" in target.scope ? target.scope.year : null));
});

describe("member onboarding updates", () => {
  it("atomically combines scoped profile fields with the caller's camp year", async () => {
    const result = await updateMemberOnboarding({
      ...base,
      year: 2028,
      payload: { firstName: " Casey ", dietaryRestrictions: ["vegan"], transportMode: "burner_air" },
    });
    expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: 2028 } });
    expect(mocks.set).toHaveBeenCalledWith({ firstName: "Casey", dietaryRestrictions: ["vegan"] });
    expect(mocks.write).toHaveBeenCalledWith(
      tx,
      { ...base, scope: { year: 2028 } },
      { transportMode: "burner_air" },
      { create: false },
    );
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0]).params).toEqual([base.profileId, base.orgId]);
    expect(dialect.sqlToQuery(mocks.year.mock.calls[0][0].where).params).toEqual([base.orgId, 2028]);
  });
  it("never writes dietary or shirt size when the save leaves them out, so a stored null stays null", async () => {
    const result = await updateMemberOnboarding({ ...base, year: 2028, payload: { firstName: "Casey", phone: "555" } });
    expect(result.ok).toBe(true);
    expect(mocks.set).toHaveBeenCalledWith({ firstName: "Casey", phone: "555" });
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty("dietaryRestrictions");
    expect(mocks.set.mock.calls[0][0]).not.toHaveProperty("tshirtSize");
  });
  it("checks an explicit year against the camp", async () => {
    mocks.year.mockResolvedValue({ year: 2027 });
    await updateMemberOnboarding({ ...base, year: 2027, payload: { year: 2027, attendanceResponse: "undecided" } });
    expect(new PgDialect().sqlToQuery(mocks.year.mock.calls[0][0].where).params).toEqual([base.orgId, 2027]);
    expect(mocks.write).toHaveBeenCalledWith(
      tx,
      { ...base, scope: { year: 2027 } },
      { attendanceResponse: "undecided" },
      { create: false },
    );
  });
  it("passes every participation field to one writer call, and no profile field", async () => {
    await updateMemberOnboarding({
      ...base,
      year: 2028,
      payload: {
        firstName: "Casey",
        bikeRentalInterest: true,
        transportMode: "burner_air",
        shelterWizardDone: true,
        attendanceResponse: "not_attending",
      },
    });
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(mocks.write.mock.calls[0][2]).toEqual({
      transportMode: "burner_air",
      attendanceResponse: "not_attending",
      shelterWizardDone: true,
    });
  });
  it("locks the org before the profile write and the participation write", async () => {
    await updateMemberOnboarding({
      ...base,
      year: 2028,
      payload: { firstName: "Casey", attendanceResponse: "attending" },
    });
    expect(mocks.lockOrg).toHaveBeenCalledWith(tx, base.orgId);
    expect(mocks.lockOrg.mock.invocationCallOrder[0]).toBeLessThan(mocks.set.mock.invocationCallOrder[0] ?? 0);
    expect(mocks.set.mock.invocationCallOrder[0]).toBeLessThan(mocks.write.mock.invocationCallOrder[0] ?? 0);
  });
  it("does not partially write a profile when camp year is missing", async () => {
    mocks.year.mockResolvedValue(undefined);
    const result = await updateMemberOnboarding({
      ...base,
      year: 2028,
      payload: { firstName: "Casey", shelterWizardDone: true },
    });
    expect(result.ok).toBe(false);
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("refuses a yearly field without reading camp years when no year is configured", async () => {
    const result = await updateMemberOnboarding({ ...base, year: null, payload: { attendanceResponse: "attending" } });
    expect(result).toMatchObject({ ok: false, code: "validation" });
    expect(mocks.year).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("allows profile-only completion without an active year", async () => {
    const result = await updateMemberOnboarding({
      ...base,
      year: null,
      payload: { onboardingPasswordDone: true, bikeRentalInterest: false },
    });
    expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: null } });
    expect(mocks.year).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("rejects privileged fields before entering transaction", async () => {
    const payload = { firstName: "Casey", role: "admin" };
    const result = await updateMemberOnboarding({ ...base, year: 2028, payload });
    expect(result.ok).toBe(false);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
  it("does not write for a missing member", async () => {
    mocks.profile.mockResolvedValue(undefined);
    expect(
      await updateMemberOnboarding({ ...base, year: 2028, payload: { onboardingPasswordDone: true } }),
    ).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("propagates writer failures so transaction rolls back", async () => {
    mocks.write.mockRejectedValue(new Error("write failed"));
    await expect(
      updateMemberOnboarding({ ...base, year: 2028, payload: { firstName: "Casey", shelterWizardDone: true } }),
    ).rejects.toThrow("write failed");
  });

  describe("event scope (playa-0i3qp.11.5.4)", () => {
    it("writes the given event's participation, never a camp year lookup", async () => {
      mocks.write.mockResolvedValue(written(null, "event-2"));
      const result = await updateMemberOnboarding({
        ...base,
        year: 2028,
        eventId: "event-2",
        payload: { year: 2027, attendanceResponse: "attending" },
      });
      expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: null } });
      expect(mocks.year).not.toHaveBeenCalled();
      expect(mocks.write).toHaveBeenCalledWith(
        tx,
        { ...base, scope: { eventId: "event-2" } },
        { attendanceResponse: "attending" },
        { create: false },
      );
    });
    it("reports the year when the event is the year's main event", async () => {
      mocks.write.mockResolvedValue(written(2027, "event-2"));
      const result = await updateMemberOnboarding({
        ...base,
        year: 2028,
        eventId: "event-2",
        payload: { attendanceResponse: "attending" },
      });
      expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: 2027 } });
    });
    it("refuses an event the member does not participate in", async () => {
      mocks.write.mockResolvedValue({ annualYear: null, event: { status: "skipped", reason: "no_participation" } });
      const result = await updateMemberOnboarding({
        ...base,
        year: 2028,
        eventId: "event-2",
        payload: { firstName: "Casey", attendanceResponse: "attending" },
      });
      expect(result).toEqual({
        ok: false,
        code: "not_found",
        error: "Member has no participation in this event",
      });
      // The refusal throws out of the transaction, so the profile write above it rolls back.
      await expect(mocks.transaction.mock.results[0]?.value).rejects.toThrow();
    });
    it.each(["declined", "cancelled"])(
      "refuses a %s participation and rolls the whole save back (PR #2478 review)",
      async (status) => {
        mocks.write.mockResolvedValue(written(null, "event-2"));
        mocks.participationStatus.mockResolvedValue([{ status }]);
        const result = await updateMemberOnboarding({
          ...base,
          year: 2028,
          eventId: "event-2",
          payload: { firstName: "Casey", attendanceResponse: "attending", shelterWizardDone: true },
        });
        expect(result).toEqual({
          ok: false,
          code: "not_found",
          error: "Member has no participation in this event",
        });
        // The throw leaves the transaction, so the profile and participation writes roll back.
        await expect(mocks.transaction.mock.results[0]?.value).rejects.toThrow();
      },
    );
    it.each(["confirmed", "pending", "waitlisted"])("writes a %s participation's answers", async (status) => {
      mocks.write.mockResolvedValue(written(null, "event-2"));
      mocks.participationStatus.mockResolvedValue([{ status }]);
      const result = await updateMemberOnboarding({
        ...base,
        year: 2028,
        eventId: "event-2",
        payload: { attendanceResponse: "attending" },
      });
      expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: null } });
    });
    it("keeps a year write successful when no main event takes the mirror", async () => {
      mocks.write.mockResolvedValue({ annualYear: 2028, event: { status: "skipped", reason: "no_main_event" } });
      const result = await updateMemberOnboarding({
        ...base,
        year: 2028,
        payload: { attendanceResponse: "attending" },
      });
      expect(result).toEqual({ ok: true, value: { profileId: base.profileId, year: 2028 } });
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
