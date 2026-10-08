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
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { transaction: mocks.transaction } }));
vi.mock("../queries/camp-years", () => ({ upsertCampYear: mocks.upsert }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: mocks.notify }));

import { memberSelfProfilePatchSchema, updateMemberSelfProfile } from "./self-profile";

const org = "11111111-1111-4111-8111-111111111111";
const member = "22222222-2222-4222-8222-222222222222";
const tx = {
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
});
