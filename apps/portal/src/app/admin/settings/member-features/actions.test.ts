import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, setMemberFeatureAccess, settingsMemberFeatures } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  setMemberFeatureAccess: vi.fn(),
  settingsMemberFeatures: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/member-features-store", () => ({ setMemberFeatureAccess }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsMemberFeatures } }));
// Mirror real withErrorHandling sanitization: USER_SAFE codes surface raw messages;
// UNKNOWN (plain Error, db error) surfaces GENERIC_ERROR_MESSAGE.
const USER_SAFE_CODES = new Set(["AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND", "VALIDATION", "CONFLICT", "PLAN_LIMIT"]);
const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<void>) => {
    try {
      await fn();
      return { success: true };
    } catch (e) {
      const code = typeof e === "object" && e !== null && "code" in e ? (e as { code: string }).code : "UNKNOWN";
      const raw = e instanceof Error ? e.message : "error";
      return { success: false, error: USER_SAFE_CODES.has(code) ? raw : GENERIC_ERROR_MESSAGE };
    }
  },
}));

const { updateMemberFeatureAccess } = await import("./actions");

beforeEach(() => {
  vi.clearAllMocks();
  requireAdminContext.mockResolvedValue({ orgId: "org-1" });
  setMemberFeatureAccess.mockResolvedValue({});
});

describe("updateMemberFeatureAccess", () => {
  it("saves and invalidates for an admin", async () => {
    const result = await updateMemberFeatureAccess({ shifts: false });
    expect(setMemberFeatureAccess).toHaveBeenCalledWith("org-1", { shifts: false });
    expect(settingsMemberFeatures).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("rejects when the caller is not an admin", async () => {
    // requireAdminContext throws ForbiddenError (code: FORBIDDEN) — user-safe, message surfaces.
    requireAdminContext.mockRejectedValue(Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" }));
    const result = await updateMemberFeatureAccess({ shifts: false });
    expect(result).toEqual({ success: false, error: "Forbidden" });
    expect(setMemberFeatureAccess).not.toHaveBeenCalled();
  });

  it("surfaces a generic error for unexpected store failures", async () => {
    // Plain Error has no ActionError code → categorized as UNKNOWN → sanitized to GENERIC_ERROR_MESSAGE.
    setMemberFeatureAccess.mockResolvedValue({ error: "db down" });
    const result = await updateMemberFeatureAccess({ shifts: false });
    expect(result).toEqual({ success: false, error: GENERIC_ERROR_MESSAGE });
    expect(settingsMemberFeatures).not.toHaveBeenCalled();
  });
});
