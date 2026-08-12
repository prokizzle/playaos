import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminContext, createServerSupabaseClient } = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  createServerSupabaseClient: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext }));
vi.mock("@playa-os/portal-infra/supabase/server", () => ({ createServerSupabaseClient }));

const USER_SAFE_CODES = new Set(["AUTH_REQUIRED", "FORBIDDEN", "NOT_FOUND", "VALIDATION", "CONFLICT", "PLAN_LIMIT"]);
const GENERIC_ERROR_MESSAGE = "Something went wrong. Please try again.";
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async <T>(fn: () => Promise<T>) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (e) {
      const code = typeof e === "object" && e !== null && "code" in e ? (e as { code: string }).code : "UNKNOWN";
      const raw = e instanceof Error ? e.message : "error";
      return { success: false, error: USER_SAFE_CODES.has(code) ? raw : GENERIC_ERROR_MESSAGE };
    }
  },
}));

const { getQueueMetrics, retryDlqMessage } = await import("./actions");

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
  createServerSupabaseClient.mockReturnValue({
    rpc: vi.fn().mockResolvedValue({ data: [{ queue_length: 0 }], error: null }),
  });
});

describe("getQueueMetrics", () => {
  it("returns metrics for a super admin", async () => {
    requireAdminContext.mockResolvedValue({ ...adminCtx, role: "super_admin" });

    const result = await getQueueMetrics();

    expect(result.success).toBe(true);
    expect(result.data?.length).toBeGreaterThan(0);
    expect(createServerSupabaseClient).toHaveBeenCalled();
  });

  it("surfaces a user-safe message when a plain admin reads queue metrics", async () => {
    const result = await getQueueMetrics();

    expect(result).toEqual({
      success: false,
      error: "Unauthorized: super_admin required",
    });
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });
});

describe("retryDlqMessage", () => {
  it("surfaces a user-safe message when a plain admin retries a DLQ message", async () => {
    const result = await retryDlqMessage("email", 42);

    expect(result).toEqual({
      success: false,
      error: "Unauthorized: super_admin required",
    });
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });
});
