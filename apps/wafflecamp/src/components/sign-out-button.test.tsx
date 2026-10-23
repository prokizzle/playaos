import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSignOut = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: mockSignOut } }) }));

import { SignOutButton } from "./sign-out-button";

describe("SignOutButton", () => {
  beforeEach(() => {
    mockSignOut.mockClear();
    Object.defineProperty(window, "location", { value: { href: "" }, writable: true });
  });

  it("legacy: signs out of the legacy Supabase session and redirects", async () => {
    render(<SignOutButton redirectTo="/goodbye" />);
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));

    await waitFor(() => expect(window.location.href).toBe("/goodbye"));
    expect(mockSignOut).toHaveBeenCalled();
  });

  it("playaos: POSTs to the PlayaOS logout route without the legacy client (PLA-1386)", () => {
    render(<SignOutButton backend="playaos" className="btn" />);

    const button = screen.getByRole("button", { name: "Sign Out" });
    const form = button.closest("form");
    expect(form?.getAttribute("action")).toBe("/auth/playaos/logout");
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.className).toBe("btn");
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});
