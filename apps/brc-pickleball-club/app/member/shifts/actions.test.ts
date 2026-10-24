import { ApiClientError } from "@playaos/api-client";
import { beforeEach, expect, it, vi } from "vitest";
const { session, org, list, signup, cancel, boundSignup, capture, breadcrumb } = vi.hoisted(() => ({
  session: vi.fn(),
  org: vi.fn(),
  list: vi.fn(),
  signup: vi.fn(),
  cancel: vi.fn(),
  boundSignup: vi.fn(),
  capture: vi.fn(),
  breadcrumb: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/client", () => ({ playaos: { members: { shifts: { signup, cancel } } } }));
vi.mock("@sentry/nextjs", () => ({ captureException: capture, addBreadcrumb: breadcrumb }));
import { cancelMemberShiftSignup, loadShiftSignupState, signupForMemberShift } from "./actions";
beforeEach(() => {
  vi.resetAllMocks();
  session.mockResolvedValue({
    claims: { profileId: "camp-profile-not-auth-sub", orgId: "org", role: "admin" },
    session: { accessToken: "verified-current-token" },
    client: { org: { get: org }, shifts: { list }, members: { shifts: { signup: boundSignup } } },
  });
  org.mockResolvedValue({ id: "org", activeCampYear: 2026, configuredActiveCampYear: 2027 });
  list.mockResolvedValue({
    data: [
      {
        id: "shift",
        orgId: "org",
        year: 2027,
        shiftDate: "2027-08-20",
        maxSlots: 2,
        isPublished: true,
        selfServiceOpen: true,
        shiftSignups: [
          {
            id: "mine",
            userId: "camp-profile-not-auth-sub",
            status: "signed_up",
            role: null,
            canceledAt: null,
            waitlistedAt: null,
          },
        ],
      },
    ],
    nextCursor: null,
  });
});
it("reads through the actor-bound client using the camp active year and verified profile UUID", async () => {
  expect(await loadShiftSignupState("shift")).toMatchObject({
    ok: true,
    value: { shiftId: "shift", signup: { id: "mine" } },
  });
  expect(org).toHaveBeenCalledTimes(1);
  expect(list).toHaveBeenCalledWith({ year: 2027, publishedOnly: true, cursor: undefined });
});
it("keeps an admin's signup on the unbound embed self path and preserves the waitlist receipt", async () => {
  signup.mockResolvedValue({ signupId: "queued", waitlisted: true });
  expect(await signupForMemberShift("shift")).toEqual({ ok: true, value: { signupId: "queued", waitlisted: true } });
  expect(signup).toHaveBeenCalledWith({ shiftId: "shift" }, { accessToken: "verified-current-token" });
  expect(boundSignup).not.toHaveBeenCalled();
});
it("cancels using the same verified session token", async () => {
  cancel.mockResolvedValue({ canceled: true, promotedSignupId: "other" });
  expect(await cancelMemberShiftSignup("mine")).toEqual({ ok: true, value: undefined });
  expect(cancel).toHaveBeenCalledWith("mine", { accessToken: "verified-current-token" });
});
it("disables a shift missing from a successful canonical list without fabricating an opportunity", async () => {
  expect(await loadShiftSignupState("absent")).toMatchObject({
    ok: true,
    value: { shiftId: "absent", signup: null, availability: { canSignup: false, canCancel: false } },
  });
});
it("keeps read failures retryable rather than treating a failed API read as an absent shift", async () => {
  list.mockRejectedValue(Object.assign(new Error("API unavailable"), { status: 503 }));
  expect(await loadShiftSignupState("shift")).toMatchObject({ ok: false, code: "unavailable" });
});
it("rejects expired sessions before reads or mutations", async () => {
  session.mockResolvedValue(null);
  expect(await signupForMemberShift("shift")).toMatchObject({ ok: false, code: "unauthorized" });
  expect(await loadShiftSignupState("shift")).toMatchObject({ ok: false, code: "unauthorized" });
  expect(signup).not.toHaveBeenCalled();
  expect(org).not.toHaveBeenCalled();
});
it("fails closed on an unavailable identity without calling an org-only mutation", async () => {
  session.mockRejectedValue(Object.assign(new Error("identity unavailable"), { status: 503 }));
  expect(await signupForMemberShift("shift")).toMatchObject({ ok: false, code: "unavailable" });
  expect(signup).not.toHaveBeenCalled();
});
it("does not accept a foreign, unpublished or wrong-year row returned by a schedule read", async () => {
  list.mockResolvedValue({
    data: [
      { id: "shift", orgId: "other-org", year: 2027, isPublished: true, selfServiceOpen: true, shiftSignups: [] },
      { id: "shift", orgId: "org", year: 2026, isPublished: true, selfServiceOpen: true, shiftSignups: [] },
      { id: "shift", orgId: "org", year: 2027, isPublished: false, shiftSignups: [] },
    ],
    nextCursor: null,
  });
  expect(await loadShiftSignupState("shift")).toMatchObject({
    ok: true,
    value: { availability: { canSignup: false } },
  });
});

it("preserves a verified API business rejection instead of replacing its useful reason", async () => {
  signup.mockRejectedValue(new ApiClientError(409, "CONFLICT", "Already signed up for this shift"));
  expect(await signupForMemberShift("shift")).toEqual({
    ok: false,
    code: "rejected",
    reason: "Already signed up for this shift",
  });
});
it.each([401, 403])("handles an API authorization failure %s without exposing upstream details", async (status) => {
  signup.mockRejectedValue(new ApiClientError(status, "AUTH", "private upstream details"));
  const result = await signupForMemberShift("shift");
  expect(result).toMatchObject({ ok: false, code: status === 401 ? "unauthorized" : "rejected" });
  expect(result).not.toMatchObject({ reason: "private upstream details" });
  expect(capture).not.toHaveBeenCalled();
  expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { status } }));
});
it("rejects mismatched camp configuration before listing any shifts", async () => {
  org.mockResolvedValue({ id: "foreign-org", activeCampYear: 2026, configuredActiveCampYear: 2027 });
  expect(await loadShiftSignupState("shift")).toMatchObject({ ok: false, code: "unavailable" });
  expect(list).not.toHaveBeenCalled();
});
it.each([undefined, null, 0, -1, 2027.5, Number.NaN])(
  "rejects invalid active year %s before any broad shift query",
  async (configuredActiveCampYear) => {
    org.mockResolvedValue({ id: "org", activeCampYear: 2026, configuredActiveCampYear });
    expect(await loadShiftSignupState("shift")).toMatchObject({ ok: false, code: "unavailable" });
    expect(list).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ message: "Shift schedule unavailable" }));
  },
);

it.each([404, 429])("records expected API status %s as a breadcrumb rather than an exception", async (status) => {
  signup.mockRejectedValue(new ApiClientError(status, "REJECTED", "Expected API outcome"));
  expect(await signupForMemberShift("shift")).toMatchObject({
    ok: false,
    code: status === 429 ? "unavailable" : "rejected",
  });
  expect(capture).not.toHaveBeenCalled();
  expect(breadcrumb).toHaveBeenCalledWith(expect.objectContaining({ category: "member-shifts", data: { status } }));
});
it.each([new Error("Network unavailable"), new ApiClientError(503, "UNAVAILABLE", "Server unavailable")])(
  "reports unexpected failures to exception telemetry",
  async (error) => {
    signup.mockRejectedValue(error);
    expect(await signupForMemberShift("shift")).toMatchObject({ ok: false, code: "unavailable" });
    expect(capture).toHaveBeenCalledWith(error, { tags: { kind: "playaos", op: "member-shifts" } });
    expect(breadcrumb).not.toHaveBeenCalled();
  },
);
