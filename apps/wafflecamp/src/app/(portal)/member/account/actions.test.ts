import { describe, expect, it, vi } from "vitest";

// Mock dependencies
const mockGetUser = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockUpdateUser = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: () => mockGetUser(),
      signInWithPassword: (args: unknown) => mockSignInWithPassword(args),
      updateUser: (args: unknown) => mockUpdateUser(args),
    },
  }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { memberProfile: vi.fn() },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { changeEmail, changePassword, setPassword } from "./actions";

describe("changePassword", () => {
  it("returns validation error when new password is too short", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });

    const result = await changePassword("current-pass", "short");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("at least 8 characters");
    }
  });

  it("returns validation error when user has no email", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: undefined } } });

    const result = await changePassword("current-pass", "new-pass-123");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("no email");
    }
  });

  it("returns error when current password is wrong", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });
    mockSignInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });

    const result = await changePassword("wrong-pass", "new-pass-123");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Current password is incorrect");
    }
  });

  it("updates password when current password is correct", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });
    mockSignInWithPassword.mockResolvedValue({ data: { user: {} }, error: null });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await changePassword("correct-pass", "new-pass-123");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "new-pass-123" });
  });

  it("returns validation error when updateUser fails (e.g. same password)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1", email: "test@example.com" } } });
    mockSignInWithPassword.mockResolvedValue({ data: { user: {} }, error: null });
    mockUpdateUser.mockResolvedValue({ error: { message: "New password should be different from the old password" } });

    const result = await changePassword("correct-pass", "same-pass-123");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("New password should be different");
    }
  });
});

describe("setPassword", () => {
  it("sets password for OAuth-only user", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await setPassword("new-pass-123");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "new-pass-123" });
  });

  it("returns validation error when new password is too short (line 43 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const result = await setPassword("weak");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("at least 8 characters");
    }
  });

  it("returns validation error when updateUser fails (line 51 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ error: { message: "Password is too weak" } });

    const result = await setPassword("long-enough-pass");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("Password is too weak");
    }
  });
});

describe("changeEmail", () => {
  it("sends confirmation to new email", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null });

    const result = await changeEmail("new@example.com");

    expect(result.success).toBe(true);
    expect(mockUpdateUser).toHaveBeenCalledWith({ email: "new@example.com" });
  });

  it("returns validation error when updateUser fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
    mockUpdateUser.mockResolvedValue({ error: { message: "Invalid email format" } });

    const result = await changeEmail("bad-email");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
      expect(result.error).toContain("Invalid email format");
    }
  });
});
