import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSignInWithOAuth } = vi.hoisted(() => ({ mockSignInWithOAuth: vi.fn() }));

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(() => ({ auth: { signInWithOAuth: mockSignInWithOAuth } })),
}));

vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

import { ApplyGoogleButton } from "./apply-google-button";

describe("ApplyGoogleButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignInWithOAuth.mockResolvedValue({ error: null });
  });

  it("starts Google OAuth pointed at the auth callback on click", async () => {
    render(<ApplyGoogleButton />);

    fireEvent.click(screen.getByRole("button", { name: /continue with google/i }));

    await waitFor(() => expect(mockSignInWithOAuth).toHaveBeenCalled());
    const arg = mockSignInWithOAuth.mock.calls[0][0];
    expect(arg.provider).toBe("google");
    expect(arg.options.redirectTo).toMatch(/\/auth\/callback$/);
  });

  it("surfaces an error when OAuth fails to start", async () => {
    mockSignInWithOAuth.mockResolvedValue({ error: { message: "oauth down" } });

    render(<ApplyGoogleButton />);
    fireEvent.click(screen.getByRole("button", { name: /continue with google/i }));

    expect(await screen.findByText("oauth down")).toBeInTheDocument();
  });

  it("hands off to PlayaOS sign-in, returning to /apply, under the playaos backend", () => {
    render(<ApplyGoogleButton backend="playaos" />);

    expect(screen.getByRole("link", { name: /continue with playaos/i })).toHaveAttribute(
      "href",
      "/auth/playaos/start?next=%2Fapply",
    );
    expect(mockSignInWithOAuth).not.toHaveBeenCalled();
  });
});
