// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AuthSignInToggles } from "./auth-sign-in-toggles";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("./actions", () => ({
  updateAuthSignInSettings: vi.fn(),
}));

describe("AuthSignInToggles", () => {
  it("uses Supabase provider guidance instead of Clerk copy", () => {
    render(
      <AuthSignInToggles
        settings={{
          googleEnabled: false,
          appleEnabled: false,
          passkeysEnabled: false,
        }}
      />,
    );

    expect(screen.getByText(/Supabase Dashboard/i)).toBeInTheDocument();
    expect(screen.queryByText(/Clerk/i)).not.toBeInTheDocument();
  });
});
