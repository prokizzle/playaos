import { beforeEach, expect, it, vi } from "vitest";
const { session, selection, attendance, create, search, sign } = vi.hoisted(() => ({
  session: vi.fn(),
  selection: vi.fn(),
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
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
vi.mock("@/lib/playaos/member-onboarding", () => ({
  memberOnboardingActions: vi.fn(() => ({
    setAttendanceResponse: attendance,
    signDocument: sign,
    shelter: { createShelterAndMarkWizardDone: create, searchMembers: search },
  })),
  readRenderedOnboarding: vi.fn(),
}));
const RENDERED = { year: 2027, eventId: "33333333-3333-4333-8333-333333333333" };
import { memberOnboardingActions, readRenderedOnboarding } from "@/lib/playaos/member-onboarding";
import { StaleScopeError } from "@/lib/playaos/stale-scope";
import {
  setAttendanceResponse,
  createShelterAndMarkWizardDone,
  loadMemberOnboarding,
  searchMembers,
  signDocument,
} from "./actions";
beforeEach(() => {
  vi.clearAllMocks();
  session.mockReset().mockResolvedValue({ claims: { profileId: "self" } });
  selection.mockReset().mockResolvedValue({ kind: "none" });
});
it("guards each operation independently and never invokes an adapter write without a session", async () => {
  session.mockResolvedValue(null);
  expect((await setAttendanceResponse("attending", RENDERED)).success).toBe(false);
  expect(
    (await createShelterAndMarkWizardDone({ name: "Home", shelter_type: "tent", max_occupants: 2 }, RENDERED)).success,
  ).toBe(false);
  await expect(searchMembers("Taylor", RENDERED)).rejects.toThrow("Sign in again");
  expect(attendance).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(search).not.toHaveBeenCalled();
  expect(session).toHaveBeenCalledTimes(3);
});
it("preserves acknowledged result and honest search failures through guarded actions", async () => {
  attendance.mockResolvedValue({ success: true, data: undefined });
  expect(await setAttendanceResponse("attending", RENDERED)).toEqual({ success: true, data: undefined });
  expect(attendance).toHaveBeenCalledWith("attending");
  search.mockRejectedValue(new Error("Unavailable"));
  await expect(searchMembers("Taylor", RENDERED)).rejects.toThrow("Unavailable");
});

it("turns an unavailable guard into an explicit mutation failure rather than rejecting a gate promise", async () => {
  session.mockRejectedValue(new Error("Identity unavailable"));
  expect(await setAttendanceResponse("attending", RENDERED)).toEqual({
    success: false,
    error: "Camp preparation is unavailable. Reload and try again.",
  });
  expect(attendance).not.toHaveBeenCalled();
});

it("obtains audit inside the server signing boundary instead of accepting caller metadata", async () => {
  sign.mockResolvedValue({ success: true, data: { signatureId: "receipt" } });
  expect((await signDocument("document", "signature", "Member", { eventId: "event-a" }, RENDERED)).success).toBe(true);
  expect(memberOnboardingActions).toHaveBeenCalledWith(await session(), { userAgent: "Browser" }, RENDERED);
  // The rendered snapshot's event reaches the signer unchanged.
  expect(sign).toHaveBeenCalledWith("document", "signature", "Member", { eventId: "event-a" });
});

it("scopes gate actions to the scope the page rendered, never the shared cookie (playa-0i3qp.11.109)", async () => {
  // Another tab selected event B since this form rendered event A.
  selection.mockResolvedValue({ kind: "event", eventId: "44444444-4444-4444-8444-444444444444", source: "cookie" });
  attendance.mockResolvedValue({ success: true, data: undefined });
  await setAttendanceResponse("attending", RENDERED);
  expect(memberOnboardingActions).toHaveBeenLastCalledWith(await session(), undefined, RENDERED);
  search.mockResolvedValue([]);
  await searchMembers("Taylor", RENDERED);
  expect(memberOnboardingActions).toHaveBeenLastCalledWith(await session(), undefined, RENDERED);
  expect(selection).not.toHaveBeenCalled();
});

it("returns a stale rendered scope as a result, since Next.js redacts thrown action messages (playa-0i3qp.11.109)", async () => {
  vi.mocked(readRenderedOnboarding).mockRejectedValueOnce(new StaleScopeError());
  await expect(loadMemberOnboarding(RENDERED)).resolves.toEqual({ ok: false, reason: "stale_scope" });
  vi.mocked(readRenderedOnboarding).mockRejectedValueOnce(new Error("API down"));
  await expect(loadMemberOnboarding(RENDERED)).rejects.toThrow("API down");
  const snapshot = { year: 2027 } as never;
  vi.mocked(readRenderedOnboarding).mockResolvedValueOnce({ snapshot, scope: RENDERED });
  await expect(loadMemberOnboarding(RENDERED)).resolves.toEqual({ ok: true, data: snapshot });
});
