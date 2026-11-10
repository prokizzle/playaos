import { beforeEach, expect, it, vi } from "vitest";
const { session, attendance, create, search, sign } = vi.hoisted(() => ({
  session: vi.fn(),
  attendance: vi.fn(),
  create: vi.fn(),
  search: vi.fn(),
  sign: vi.fn(),
}));
vi.mock("@/lib/playaos/request-audit", () => ({
  readRequestAudit: vi.fn().mockResolvedValue({ userAgent: "Browser" }),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/member-onboarding", () => ({
  memberOnboardingActions: vi.fn(() => ({
    setAttendanceResponse: attendance,
    signDocument: sign,
    shelter: { createShelterAndMarkWizardDone: create, searchMembers: search },
  })),
  readMemberOnboarding: vi.fn(),
}));
import { memberOnboardingActions } from "@/lib/playaos/member-onboarding";
import { setAttendanceResponse, createShelterAndMarkWizardDone, searchMembers, signDocument } from "./actions";
beforeEach(() => {
  vi.clearAllMocks();
  session.mockReset().mockResolvedValue({ claims: { profileId: "self" } });
});
it("guards each operation independently and never invokes an adapter write without a session", async () => {
  session.mockResolvedValue(null);
  expect((await setAttendanceResponse("attending")).success).toBe(false);
  expect((await createShelterAndMarkWizardDone({ name: "Home", shelter_type: "tent", max_occupants: 2 })).success).toBe(
    false,
  );
  await expect(searchMembers("Taylor")).rejects.toThrow("Sign in again");
  expect(attendance).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(search).not.toHaveBeenCalled();
  expect(session).toHaveBeenCalledTimes(3);
});
it("preserves acknowledged result and honest search failures through guarded actions", async () => {
  attendance.mockResolvedValue({ success: true, data: undefined });
  expect(await setAttendanceResponse("attending")).toEqual({ success: true, data: undefined });
  expect(attendance).toHaveBeenCalledWith("attending");
  search.mockRejectedValue(new Error("Unavailable"));
  await expect(searchMembers("Taylor")).rejects.toThrow("Unavailable");
});

it("turns an unavailable guard into an explicit mutation failure rather than rejecting a gate promise", async () => {
  session.mockRejectedValue(new Error("Identity unavailable"));
  expect(await setAttendanceResponse("attending")).toEqual({
    success: false,
    error: "Camp preparation is unavailable. Reload and try again.",
  });
  expect(attendance).not.toHaveBeenCalled();
});

it("obtains audit inside the server signing boundary instead of accepting caller metadata", async () => {
  sign.mockResolvedValue({ success: true, data: { signatureId: "receipt" } });
  expect((await signDocument("document", "signature", "Member", { eventId: "event-a" })).success).toBe(true);
  expect(memberOnboardingActions).toHaveBeenCalledWith(await session(), { userAgent: "Browser" });
  // The rendered snapshot's event reaches the signer unchanged.
  expect(sign).toHaveBeenCalledWith("document", "signature", "Member", { eventId: "event-a" });
});
