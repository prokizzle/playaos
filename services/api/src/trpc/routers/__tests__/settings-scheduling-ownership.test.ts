/**
 * PLA-916: regression test for the interviewer-ownership check in the scheduling
 * sub-router. The original tRPC port scoped mutations to the org but dropped the
 * per-user check, letting any member modify any interviewer's schedule in their
 * org (security regression). These tests call the procedures via createCaller() with
 * a stub db to verify a non-owner is rejected and the owner is allowed.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/schema", () => ({
  interviewers: {},
  interviewerAvailability: {},
  availabilityOverrides: {},
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    eq: vi.fn(),
    and: vi.fn(),
  };
});

import type { TRPCContext } from "../../context";
import { schedulingRouter } from "../settings-scheduling";

const selectLimit = vi.fn();
const insertReturning = vi.fn();
const deleteWhere = vi.fn().mockResolvedValue(undefined);

const dbAdmin = {
  select: () => ({ from: () => ({ where: () => ({ limit: selectLimit }) }) }),
  insert: () => ({ values: () => ({ returning: insertReturning }) }),
  delete: () => ({ where: deleteWhere }),
} as unknown as TRPCContext["dbAdmin"];

const OWNER = "profile-owner";

function makeCaller(profileId: string | null) {
  const ctx = {
    dbAdmin,
    user: { sub: "sb-user", email: "user@test.com", role: "member", profileId },
    orgId: "org-1",
    profileId,
  } as unknown as TRPCContext;
  return schedulingRouter.createCaller(ctx);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("scheduling ownership check (PLA-916)", () => {
  it("rejects updateAvailability when the interviewer belongs to another user", async () => {
    selectLimit.mockResolvedValueOnce([{ userId: "someone-else" }]);
    const caller = makeCaller(OWNER);

    await expect(
      caller.updateAvailability({
        interviewerId: "int-1",
        dayOfWeek: 1,
        startTime: "09:00",
        endTime: "17:00",
        timezone: "UTC",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("allows updateAvailability when the caller owns the interviewer", async () => {
    selectLimit.mockResolvedValueOnce([{ userId: OWNER }]);
    insertReturning.mockResolvedValueOnce([
      { id: "avail-1", dayOfWeek: 1, startTime: "09:00", endTime: "17:00", timezone: "UTC" },
    ]);
    const caller = makeCaller(OWNER);

    const result = await caller.updateAvailability({
      interviewerId: "int-1",
      dayOfWeek: 1,
      startTime: "09:00",
      endTime: "17:00",
      timezone: "UTC",
    });

    expect(result.id).toBe("avail-1");
    expect(insertReturning).toHaveBeenCalledTimes(1);
  });

  it("rejects deleteOverride when the override's interviewer belongs to another user", async () => {
    // First select resolves the override → its interviewerId; second resolves the
    // interviewer → a different owner.
    selectLimit
      .mockResolvedValueOnce([{ id: "ovr-1", interviewerId: "int-1" }])
      .mockResolvedValueOnce([{ userId: "someone-else" }]);
    const caller = makeCaller(OWNER);

    await expect(caller.deleteOverride({ overrideId: "ovr-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(deleteWhere).not.toHaveBeenCalled();
  });

  it("rejects addOverride when the interviewer belongs to another user", async () => {
    selectLimit.mockResolvedValueOnce([{ userId: "someone-else" }]);
    const caller = makeCaller(OWNER);

    await expect(
      caller.addOverride({
        interviewerId: "int-1",
        overrideDate: "2026-09-01",
        overrideType: "block",
        startTime: null,
        endTime: null,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(insertReturning).not.toHaveBeenCalled();
  });

  it("rejects deleteAvailability when the availability's interviewer belongs to another user", async () => {
    // First select resolves the availability → its interviewerId; second resolves
    // the interviewer → a different owner.
    selectLimit
      .mockResolvedValueOnce([{ id: "avail-1", interviewerId: "int-1" }])
      .mockResolvedValueOnce([{ userId: "someone-else" }]);
    const caller = makeCaller(OWNER);

    await expect(caller.deleteAvailability({ availabilityId: "avail-1" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(deleteWhere).not.toHaveBeenCalled();
  });
});
