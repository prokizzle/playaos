import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, setKitchenBriefingSetting, adminKitchen } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  setKitchenBriefingSetting: vi.fn(),
  adminKitchen: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-data/settings/kitchen-briefing-settings", () => ({ setKitchenBriefingSetting }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminKitchen } }));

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

const { updateKitchenBriefingSetting } = await import("./actions");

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
  setKitchenBriefingSetting.mockResolvedValue({});
});

describe("updateKitchenBriefingSetting", () => {
  it("saves and invalidates for a super admin", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });

    const result = await updateKitchenBriefingSetting({
      enabled: true,
      recipientEmail: "kitchen@camp.test",
    });

    expect(setKitchenBriefingSetting).toHaveBeenCalledWith("org-1", {
      enabled: true,
      recipientEmail: "kitchen@camp.test",
    });
    expect(adminKitchen).toHaveBeenCalled();
    expect(result).toEqual({ success: true });
  });

  it("surfaces validation errors from the settings helper", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });
    setKitchenBriefingSetting.mockResolvedValue({ error: "Invalid recipient email" });

    const result = await updateKitchenBriefingSetting({
      enabled: true,
      recipientEmail: "not-an-email",
    });

    expect(result).toEqual({ success: false, error: "Invalid recipient email" });
    expect(adminKitchen).not.toHaveBeenCalled();
  });

  it("rejects plain admins who are not super_admin", async () => {
    const result = await updateKitchenBriefingSetting({
      enabled: false,
      recipientEmail: null,
    });

    expect(result).toEqual({
      success: false,
      error: "Only super admins can change kitchen briefing schedule settings",
    });
    expect(setKitchenBriefingSetting).not.toHaveBeenCalled();
    expect(adminKitchen).not.toHaveBeenCalled();
  });
});
