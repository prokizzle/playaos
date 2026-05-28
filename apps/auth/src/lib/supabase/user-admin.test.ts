// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const inviteUserByEmail = vi.fn();

vi.mock("server-only", () => ({}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({ auth: { admin: { inviteUserByEmail } } })),
}));

const { inviteSupabaseUser } = await import("./user-admin");

describe("inviteSupabaseUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret-key");
  });

  it("calls inviteUserByEmail with the email and redirectTo and returns the created userId", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-1" } }, error: null });
    const result = await inviteSupabaseUser({
      email: "new@example.com",
      redirectTo: "https://camp.playaos.app/welcome",
    });
    expect(inviteUserByEmail).toHaveBeenCalledWith("new@example.com", {
      redirectTo: "https://camp.playaos.app/welcome",
    });
    expect(result).toEqual({ userId: "supa-user-1" });
  });

  it("omits redirectTo when not provided", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-2" } }, error: null });
    await inviteSupabaseUser({ email: "x@example.com" });
    expect(inviteUserByEmail).toHaveBeenCalledWith("x@example.com", { redirectTo: undefined });
  });

  it("throws when Supabase returns an error", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "already registered" } });
    await expect(inviteSupabaseUser({ email: "dup@example.com" })).rejects.toThrow(/already registered/);
  });

  it("throws when no user is returned", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: null });
    await expect(inviteSupabaseUser({ email: "weird@example.com" })).rejects.toThrow(/did not return a user/);
  });
});
