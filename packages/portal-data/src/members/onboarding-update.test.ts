import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  year: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  upsert: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));

import { updateMemberOnboarding } from "./onboarding-update";

const base = { orgId: "camp-1", profileId: "member-1" };
const tx = {
  query: { profiles: { findFirst: mocks.profile }, campYears: { findFirst: mocks.year } },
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
});
