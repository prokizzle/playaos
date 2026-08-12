import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, setCronRemindersEnabled, settingsCron } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  setCronRemindersEnabled: vi.fn(),
  settingsCron: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/cron-reminders", () => ({ setCronRemindersEnabled }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsCron } }));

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

const { updateCronRemindersEnabled } = await import("./actions");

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
  setCronRemindersEnabled.mockResolvedValue({});
});

describe("updateCronRemindersEnabled", () => {
  it("saves and invalidates for a super admin", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });

    const result = await updateCronRemindersEnabled(true);

    expect(setCronRemindersEnabled).toHaveBeenCalledWith(true);
    expect(settingsCron).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("surfaces a user-safe message when a plain admin toggles cron reminders", async () => {
    const result = await updateCronRemindersEnabled(false);

    expect(result).toEqual({
      success: false,
      error: "Only super admins can change this setting",
    });
    expect(setCronRemindersEnabled).not.toHaveBeenCalled();
    expect(settingsCron).not.toHaveBeenCalled();
  });
});
