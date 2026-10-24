import { beforeEach, expect, it, vi } from "vitest";

const { requireMember, get, update, invalidate, track } = vi.hoisted(() => ({
  requireMember: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  invalidate: vi.fn(),
  track: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: requireMember }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: invalidate } }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track, EVENTS: { COMMUNICATION_PREFERENCES_UPDATED: "preferences" } }));

import { loadMemberPreferences, saveMemberPreferences } from "./preferences-actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireMember
    .mockReset()
    .mockResolvedValue({ member: { id: "verified-self" }, domains: { preferences: { get, update } } });
  update.mockReset().mockResolvedValue(undefined);
  get.mockReset().mockResolvedValue({ emailMarketingOptIn: false });
});
it("uses the verified actor for reads and returns canonical preferences", async () => {
  expect(await loadMemberPreferences()).toEqual({ success: true, data: { emailMarketingOptIn: false } });
  expect(get).toHaveBeenCalledWith("verified-self");
});
it("separates a consent write from canonical reload and records only successful mutation", async () => {
  await saveMemberPreferences({ emailMarketingOptIn: true });
  expect(update).toHaveBeenCalledWith("verified-self", { emailMarketingOptIn: true });
  expect(get).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(track).toHaveBeenCalledWith("verified-self", "preferences", { emailMarketingOptIn: true });
});
it("propagates API admin refusal without invalidating or recording consent", async () => {
  update.mockRejectedValue(new Error("Forbidden"));
  expect(await saveMemberPreferences({ adminNotifications: { applications: false } })).toMatchObject({
    success: false,
    error: "Forbidden",
  });
  expect(invalidate).not.toHaveBeenCalled();
  expect(track).not.toHaveBeenCalled();
});
it("does not stamp marketing analytics for an admin-only partial update", async () => {
  await saveMemberPreferences({ adminNotifications: { shiftCoverageAlerts: true } });
  expect(update).toHaveBeenCalledWith("verified-self", { adminNotifications: { shiftCoverageAlerts: true } });
  expect(track).not.toHaveBeenCalled();
});
it("rejects invalid patches before calling the API", async () => {
  expect(
    await saveMemberPreferences({ emailMarketingOptIn: "yes" } as unknown as { emailMarketingOptIn: boolean }),
  ).toMatchObject({ success: false, code: "VALIDATION" });
  expect(update).not.toHaveBeenCalled();
});
it("fails closed when actor resolution fails", async () => {
  requireMember.mockRejectedValue(new Error("Unauthenticated"));
  expect(await saveMemberPreferences({ emailMarketingOptIn: true })).toMatchObject({
    success: false,
    error: "Unauthenticated",
  });
  expect(update).not.toHaveBeenCalled();
});
