import { createClient, type Shift, type ShiftSignup } from "@playaos/api-client";
import { expect, it, vi } from "vitest";
import {
  MemberShiftYearUnavailableError,
  projectMemberShift,
  unavailableMemberShift,
  readMemberShiftCatalog,
  readMemberShiftState,
} from "./member-shifts";
function shift(signups: ShiftSignup[], maxSlots: number | null = 2): Shift {
  return {
    id: "shift",
    orgId: "org",
    shiftDate: "2027-08-20",
    year: 2027,
    eventId: null,
    startTime: "09:00",
    endTime: "11:00",
    maxSlots,
    isPublished: true, selfServiceOpen: true,
    shiftType: { id: "type", name: "Kitchen", description: null },
    shiftSignups: signups,
  };
}
it("counts only occupying rows and normalizes a timestamp-based waitlist for the verified profile", () => {
  const result = projectMemberShift(
    shift([
      { id: "active", userId: "other", status: "signed_up", role: null, canceledAt: null, waitlistedAt: null },
      { id: "old", userId: "profile", status: "signed_up", role: null, canceledAt: "2027-01-01", waitlistedAt: null },
      {
        id: "queued",
        userId: "profile",
        status: "signed_up",
        role: null,
        canceledAt: null,
        waitlistedAt: "2027-01-02",
      },
      { id: "legacy-cancel", userId: "other-2", status: "cancelled", role: null },
      { id: "legacy-queue", userId: "other-3", status: "waitlisted", role: null },
    ]),
    "profile",
  );
  expect(result.capacity).toEqual({ filled: 1, max: 2 });
  expect(result.state.signup).toEqual({ id: "queued", status: "waitlisted" });
  expect(result.state.availability).toMatchObject({
    canSignup: false,
    canCancel: true,
    canWaitlist: true,
    isFull: false,
  });
});
it("ignores a canceled own row and retains waitlist capability at capacity", () => {
  const result = projectMemberShift(
    shift(
      [
        { id: "old", userId: "profile", status: "canceled", role: null },
        { id: "other", userId: "other", status: "signed_up", role: null },
      ],
      1,
    ),
    "profile",
  );
  expect(result.state.signup).toBeNull();
  expect(result.state.availability).toEqual({ canSignup: true, canCancel: false, isFull: true, canWaitlist: true });
});
it("disables signup when an older response supplies no effective capacity", () => {
  const result = projectMemberShift(shift([], null), "profile");
  expect(result.capacity).toEqual({ filled: 0, max: null });
  expect(result.state.availability).toMatchObject({
    canSignup: false,
    reason: "Shift capacity is unavailable. Please reload the schedule.",
  });
});
it("uses API-owned self-service capacity for null-slot shifts without counting queued or canceled rows", () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    id: `active-${i}`,
    userId: `other-${i}`,
    status: "signed_up",
    role: null,
  }));
  const result = projectMemberShift(
    {
      ...shift(
        [
          ...rows,
          { id: "queued", userId: "queued-member", status: "signed_up", role: null, waitlistedAt: "2027-08-01" },
          { id: "canceled", userId: "profile", status: "signed_up", role: null, canceledAt: "2027-08-01" },
        ],
        null,
      ),
      selfSignupCapacity: 6,
    },
    "profile",
  );
  expect(result.capacity).toEqual({ filled: 6, max: 6 });
  expect(result.state.availability).toEqual({ canSignup: true, canCancel: false, isFull: true, canWaitlist: true });
});
it("returns a disabled state for the same absent shift id", () => {
  expect(unavailableMemberShift("missing")).toEqual({
    shiftId: "missing",
    signup: null,
    availability: {
      canSignup: false,
      canCancel: false,
      canWaitlist: false,
      isFull: false,
      reason: "This shift is no longer available.",
    },
  });
});

it.each([null, undefined])(
  "rejects a legacy calendar fallback when configured year is %s through the real SDK",
  async (configuredActiveCampYear) => {
    const request = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            id: "org",
            activeCampYear: 2026,
            configuredActiveCampYear,
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", request);
    try {
      const ctx = {
        claims: { orgId: "org", profileId: "profile" },
        client: createClient({ baseUrl: "https://camp.example", apiKey: "pk_test" }),
      };
      await expect(readMemberShiftCatalog(ctx)).rejects.toBeInstanceOf(MemberShiftYearUnavailableError);
      await expect(readMemberShiftState(ctx, "shift")).rejects.toBeInstanceOf(MemberShiftYearUnavailableError);
      expect(request).toHaveBeenCalledTimes(2);
      expect(request.mock.calls.map(([url]) => url)).toEqual([
        "https://camp.example/api/v1/org",
        "https://camp.example/api/v1/org",
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

it.each([false, undefined])("disables both self-service actions for closed or missing server window %s", (selfServiceOpen) => {
  for (const signups of [[], [{id:"own",userId:"profile",status:"signed_up",role:null}]]) {
    const result=projectMemberShift({...shift(signups),selfServiceOpen},"profile");
    expect(result.state.availability).toMatchObject({canSignup:false,canCancel:false});
    expect(result.state.availability.reason).toMatch(selfServiceOpen === false ? /already started/ : /availability is unavailable/);
  }
});
