import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, setAuthSignInSettings, settingsAuth } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  setAuthSignInSettings: vi.fn(),
  settingsAuth: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/auth-sign-in", () => ({ setAuthSignInSettings }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsAuth } }));

const USER_SAFE_CODES = new Set(["AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND", "VALIDATION", "CONFLICT", "PLAN_LIMIT"]);
const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  // Mirrors the real signature (fn, ctx) from portal-infra/errors/handler: the
  // action under test passes a logging context; ignoring it here would let a
  // signature drift between action and handler hide.
  withErrorHandling: async (fn: () => Promise<void>, _ctx: { action: string }) => {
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

const { updateAuthSignInSettings } = await import("./actions");

const adminCtx = {
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  supabaseUserId: "sb-1",
  role: "admin" as const,
  email: "admin@test.com",
};

beforeEach(() => {
  vi.clearAllMocks();
  requireAdminContext.mockResolvedValue(adminCtx);
  setAuthSignInSettings.mockResolvedValue({});
});

describe("updateAuthSignInSettings", () => {
  it("saves and invalidates for a super admin", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });
    const settings = { googleEnabled: true, appleEnabled: false, passkeysEnabled: true };

    const result = await updateAuthSignInSettings(settings);

    expect(setAuthSignInSettings).toHaveBeenCalledWith("org-1", settings);
    expect(settingsAuth).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("surfaces a user-safe message when a plain admin tries to change sign-in options", async () => {
    const result = await updateAuthSignInSettings({
      googleEnabled: true,
      appleEnabled: false,
      passkeysEnabled: true,
    });

    expect(result).toEqual({
      success: false,
      error: "Only super admins can change sign-in options",
    });
    expect(setAuthSignInSettings).not.toHaveBeenCalled();
    expect(settingsAuth).not.toHaveBeenCalled();
  });
});
