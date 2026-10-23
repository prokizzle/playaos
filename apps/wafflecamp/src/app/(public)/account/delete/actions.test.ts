import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAuth, mockDelete, mockDeleteUser, mockAdminProfiles } = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockDelete: vi.fn(),
  mockDeleteUser: vi.fn(),
  mockAdminProfiles: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

vi.mock("@/lib/errors/helpers", () => ({ requireAuth: () => mockRequireAuth() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/cache", () => ({ invalidate: { adminProfiles: () => mockAdminProfiles() } }));
vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({
    from: (table: string) => ({ delete: () => ({ eq: (...args: unknown[]) => mockDelete(table, ...args) }) }),
    auth: { admin: { deleteUser: (...args: unknown[]) => mockDeleteUser(...args) } },
  }),
}));

import { deleteAccountAction } from "./actions";

describe("deleteAccountAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ id: "user-1" });
    mockDelete.mockResolvedValue({ error: null });
    mockDeleteUser.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
  });

  it("legacy: cleans up related rows and deletes the auth user", async () => {
    const result = await deleteAccountAction();

    expect(result).toEqual({ success: true, data: undefined });
    expect(mockDelete).toHaveBeenCalledWith("applications", "user_id", "user-1");
    expect(mockDelete).toHaveBeenCalledWith("shift_signups", "user_id", "user-1");
    expect(mockDeleteUser).toHaveBeenCalledWith("user-1");
    expect(mockAdminProfiles).toHaveBeenCalled();
  });

  it("playaos: fails with the deferred error and never touches the legacy database", async () => {
    backendFlag.backend = "playaos";

    const result = await deleteAccountAction();

    expect(result.success).toBe(false);
    expect(!result.success && result.error).toMatch(/Account deletion .*PLAYAOS_BACKEND=playaos/);
    expect(mockRequireAuth).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(mockDeleteUser).not.toHaveBeenCalled();
    expect(mockAdminProfiles).not.toHaveBeenCalled();
  });
});
