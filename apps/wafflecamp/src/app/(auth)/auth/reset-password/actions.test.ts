import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/auth/post-auth", () => ({
  resolvePostAuthRedirect: vi.fn(() => Promise.resolve("/member/dashboard")),
}));

const mockGetUser = vi.fn();
const mockUpdateUser = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser, updateUser: mockUpdateUser },
    }),
  ),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { updatePassword } from "./actions";

function passwordForm(password = "Sup3rSecret!") {
  const formData = new FormData();
  formData.set("password", password);
  formData.set("confirmPassword", password);
  return formData;
}

describe("updatePassword", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  });

  it("warns rather than paging Sentry when the password is too weak", async () => {
    // Supabase enforces character-class rules the form doesn't preview, so the
    // rejection is ordinary user input (WAFFLES-ADMIN-7Z).
    const message = "Password should contain at least one character of each: abcdefghijklmnopqrstuvwxyz, 0123456789.";
    mockUpdateUser.mockResolvedValue({ data: { user: null }, error: { code: "weak_password", status: 422, message } });

    const result = await updatePassword(passwordForm());

    expect(result).toEqual({ error: message });
    expect(logWarning).toHaveBeenCalledWith(message, expect.objectContaining({ action: "updatePassword" }));
    expect(logError).not.toHaveBeenCalled();
  });

  it("warns rather than paging Sentry when the new password matches the old one", async () => {
    const message = "New password should be different from the old password.";
    mockUpdateUser.mockResolvedValue({ data: { user: null }, error: { code: "same_password", status: 422, message } });

    const result = await updatePassword(passwordForm());

    expect(result).toEqual({ error: message });
    expect(logWarning).toHaveBeenCalledWith(message, expect.objectContaining({ action: "updatePassword" }));
    expect(logError).not.toHaveBeenCalled();
  });

  it("still reports an unexpected failure as an error", async () => {
    mockUpdateUser.mockResolvedValue({
      data: { user: null },
      error: { code: "unexpected_failure", status: 500, message: "Database error" },
    });

    await updatePassword(passwordForm());

    expect(logError).toHaveBeenCalled();
  });

  it("rejects a short password before calling Supabase", async () => {
    const result = await updatePassword(passwordForm("short"));

    expect(result).toEqual({ error: "Password must be at least 8 characters" });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});
