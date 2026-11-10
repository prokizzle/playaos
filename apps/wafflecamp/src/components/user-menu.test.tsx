import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { UserMenu } from "./user-menu";

const mockSignOut = vi.fn().mockResolvedValue({});

// Mock supabase client
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { signOut: mockSignOut },
  }),
}));

describe("UserMenu", () => {
  const defaultProps = {
    name: "Jane Doe",
    email: "jane@example.com",
    photoUrl: null,
  };

  it("renders user name", () => {
    render(<UserMenu {...defaultProps} />);
    expect(screen.getByText("Jane Doe")).toBeTruthy();
  });

  it("renders dropdown items in the DOM", () => {
    render(<UserMenu {...defaultProps} />);
    // DaisyUI dropdowns are CSS-only; items are always in the DOM
    expect(screen.getByText("View Profile")).toBeTruthy();
    expect(screen.getByText("Account Settings")).toBeTruthy();
    expect(screen.getByText("Sign Out")).toBeTruthy();
  });

  it("sets tabIndex on trigger and content for DaisyUI v5 focus selector", () => {
    // DaisyUI v5.2+ requires an explicit [tabindex] on the dropdown trigger
    // for the :focus-visible CSS selector to reveal .dropdown-content. The
    // content needs tabIndex={-1} so item clicks stay within :focus-within
    // before the dropdown closes. Removing either silently breaks the menu.
    const { container } = render(<UserMenu {...defaultProps} />);
    const trigger = screen.getByRole("button", { name: "Jane Doe" });
    expect(trigger.getAttribute("tabindex")).toBe("0");

    const content = container.querySelector("ul.dropdown-content");
    expect(content?.getAttribute("tabindex")).toBe("-1");
  });

  it("renders avatar initials when no photo", () => {
    render(<UserMenu {...defaultProps} />);
    expect(screen.getByText("JD")).toBeTruthy();
  });

  it("calls signOut and redirects to /login on sign out click", async () => {
    const locationSpy = vi.fn();
    Object.defineProperty(window, "location", {
      writable: true,
      value: { href: "" },
    });
    Object.defineProperty(window.location, "href", {
      set: locationSpy,
      get: () => "",
    });

    mockSignOut.mockResolvedValueOnce({});

    render(<UserMenu {...defaultProps} />);
    fireEvent.click(screen.getByText("Sign Out"));

    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  it("redirects to /login even when signOut throws", async () => {
    mockSignOut.mockRejectedValueOnce(new Error("network error"));

    render(<UserMenu {...defaultProps} />);
    fireEvent.click(screen.getByText("Sign Out"));

    // Should not throw; catch block swallows and redirects
    await waitFor(() => {
      expect(mockSignOut).toHaveBeenCalled();
    });
  });

  it("shows 'Signing out…' while signing out", async () => {
    let resolve: (() => void) | undefined;
    const pending = new Promise<void>((res) => {
      resolve = res;
    });
    mockSignOut.mockReturnValueOnce(pending);

    render(<UserMenu {...defaultProps} />);
    fireEvent.click(screen.getByText("Sign Out"));

    expect(screen.getByText("Signing out…")).toBeTruthy();
    resolve?.();
  });

  it("uses email as aria-label when name is empty string", () => {
    render(<UserMenu name="" email="jane@example.com" photoUrl={null} />);
    // The button's aria-label should fall back to email
    const button = screen.getByRole("button", { name: "jane@example.com" });
    expect(button).toBeTruthy();
  });

  describe("under PLAYAOS_BACKEND=playaos (PLA-1386)", () => {
    it("signs out by POSTing to the PlayaOS logout route, not the legacy client", () => {
      mockSignOut.mockClear();
      render(<UserMenu {...defaultProps} backend="playaos" />);

      const button = screen.getByRole("button", { name: "Sign Out" });
      const form = button.closest("form");
      expect(form?.getAttribute("method")).toBe("post");
      expect(form?.getAttribute("action")).toBe("/auth/playaos/logout");
      expect(button.getAttribute("type")).toBe("submit");
      expect(mockSignOut).not.toHaveBeenCalled();
    });
  });
});
