import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, setReminderSetting, settingsCron } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  setReminderSetting: vi.fn(),
  settingsCron: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/reminder-settings", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/settings/reminder-settings")>(
    "@playa-os/portal-data/settings/reminder-settings",
  );
  return { ...actual, setReminderSetting };
});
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

const { updateReminderSetting } = await import("./actions");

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
  setReminderSetting.mockResolvedValue({});
});

describe("updateReminderSetting", () => {
  it("saves and invalidates for a super admin", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });

    const result = await updateReminderSetting("payment", true);

    expect(setReminderSetting).toHaveBeenCalledWith("org-1", "payment", true);
    expect(settingsCron).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("rejects unknown reminder types", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });

    const result = await updateReminderSetting("not-a-type", true);

    expect(result.success).toBe(false);
    expect(setReminderSetting).not.toHaveBeenCalled();
  });

  it("surfaces a user-safe message when a plain admin toggles reminders", async () => {
    const result = await updateReminderSetting("payment", false);

    expect(result).toEqual({
      success: false,
      error: "Only super admins can change reminder settings",
    });
    expect(setReminderSetting).not.toHaveBeenCalled();
    expect(settingsCron).not.toHaveBeenCalled();
  });
});
