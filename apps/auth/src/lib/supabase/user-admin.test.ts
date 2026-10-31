// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const inviteUserByEmail = vi.fn();
const generateLink = vi.fn();
const signInWithOtp = vi.fn();
const createClient = vi.fn(() => ({ auth: { admin: { inviteUserByEmail, generateLink }, signInWithOtp } }));

vi.mock("server-only", () => ({}));

vi.mock("@supabase/supabase-js", () => ({
  createClient,
}));

const { inviteSupabaseUser } = await import("./user-admin");

describe("inviteSupabaseUser", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.PLAYAOS_DEMO_MODE;
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "secret-key");
    signInWithOtp.mockResolvedValue({ error: null });
  });

  it("blocks external Auth invites in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";

    await expect(inviteSupabaseUser({ email: "member@example.test" })).rejects.toThrow(
      "External Auth email is disabled in demo mode",
    );
    expect(createClient).not.toHaveBeenCalled();
    delete process.env.PLAYAOS_DEMO_MODE;
  });

  it("invites a brand-new user and returns the created userId (existed: false)", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-1" } }, error: null });
    const result = await inviteSupabaseUser({
      email: "new@example.com",
      redirectTo: "https://camp.playaos.app/welcome",
    });
    expect(inviteUserByEmail).toHaveBeenCalledWith("new@example.com", {
      redirectTo: "https://camp.playaos.app/welcome",
    });
    expect(result).toEqual({ userId: "supa-user-1", existed: false });
    expect(generateLink).not.toHaveBeenCalled();
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("omits redirectTo when not provided", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: { id: "supa-user-2" } }, error: null });
    await inviteSupabaseUser({ email: "x@example.com" });
    expect(inviteUserByEmail).toHaveBeenCalledWith("x@example.com", { redirectTo: undefined });
  });

  it("links an already-registered user and notifies them (existed: true)", async () => {
    inviteUserByEmail.mockResolvedValue({
      data: { user: null },
      error: { message: "A user with this email already exists" },
    });
    generateLink.mockResolvedValue({ data: { user: { id: "existing-1" } }, error: null });
    const result = await inviteSupabaseUser({ email: "dup@example.com", redirectTo: "https://camp.playaos.app/x" });
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "dup@example.com" });
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "dup@example.com",
      options: { shouldCreateUser: false, emailRedirectTo: "https://camp.playaos.app/x" },
    });
    expect(result).toEqual({ userId: "existing-1", existed: true });
  });

  it("still links when the best-effort notification fails", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "already registered" } });
    generateLink.mockResolvedValue({ data: { user: { id: "existing-2" } }, error: null });
    signInWithOtp.mockResolvedValue({ error: { message: "smtp down" } });
    const result = await inviteSupabaseUser({ email: "dup2@example.com" });
    expect(result).toEqual({ userId: "existing-2", existed: true });
  });

  it("throws when an already-registered user cannot be resolved", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "already registered" } });
    generateLink.mockResolvedValue({ data: { user: null }, error: { message: "nope" } });
    await expect(inviteSupabaseUser({ email: "dup3@example.com" })).rejects.toThrow(/could not be resolved/);
  });

  it("throws on a non-duplicate Supabase error", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: { message: "rate limited" } });
    await expect(inviteSupabaseUser({ email: "rl@example.com" })).rejects.toThrow(
      /Supabase invite failed: rate limited/,
    );
    expect(generateLink).not.toHaveBeenCalled();
  });

  it("throws when a new invite returns no user", async () => {
    inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: null });
    await expect(inviteSupabaseUser({ email: "weird@example.com" })).rejects.toThrow(/did not return a user/);
  });
});
