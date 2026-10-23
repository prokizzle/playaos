import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, mockSignOut, mockProfileMaybeSingle, mockApplicationMaybeSingle, replaceMock } = vi.hoisted(
  () => ({
    mockGetUser: vi.fn(),
    mockSignOut: vi.fn(),
    mockProfileMaybeSingle: vi.fn(),
    mockApplicationMaybeSingle: vi.fn(),
    replaceMock: vi.fn(),
  }),
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(() => ({
    auth: {
      getUser: mockGetUser,
      signOut: mockSignOut,
    },
    from: vi.fn((table: string) => {
      if (table === "applications") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              limit: vi.fn(() => ({ maybeSingle: mockApplicationMaybeSingle })),
            })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: mockProfileMaybeSingle })),
        })),
      };
    }),
  })),
}));

import { NotRegisteredContent } from "./not-registered-content";

describe("NotRegisteredContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: a genuine orphan — no profile row (null role), no application on file.
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "stranger@gmail.com" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("signs a genuine orphan out on mount", async () => {
    render(<NotRegisteredContent />);
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("shows the signed-in email, captured before sign-out", async () => {
    render(<NotRegisteredContent />);
    expect(await screen.findByText("stranger@gmail.com")).toBeInTheDocument();
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled());
  });

  it("renders apply, different-account, and support actions", async () => {
    render(<NotRegisteredContent />);

    const apply = await screen.findByRole("link", { name: /apply to join/i });
    const differentAccount = screen.getByRole("link", { name: /use a different account/i });
    const support = screen.getByRole("link", { name: /info@wafflecamp\.com/i });

    expect(apply).toHaveAttribute("href", "/apply");
    expect(differentAccount).toHaveAttribute("href", "/login");
    expect(support).toHaveAttribute("href", "mailto:info@wafflecamp.com");
  });

  it("routes an applicant (any real role) to /login WITHOUT signing them out", async () => {
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: "applicant" }, error: null });

    render(<NotRegisteredContent />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("redirects a registered member to /login WITHOUT signing them out (logout-CSRF guard)", async () => {
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: "member" }, error: null });

    render(<NotRegisteredContent />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("redirects a super_admin to /login WITHOUT signing them out", async () => {
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: "super_admin" }, error: null });

    render(<NotRegisteredContent />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith("/login"));
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("does not sign out when there is no session", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    render(<NotRegisteredContent />);

    expect(await screen.findByText(/that account isn't linked to a waffles & house membership/i)).toBeInTheDocument();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("does NOT sign out when the profile lookup errors (transient failure ≠ orphan)", async () => {
    mockProfileMaybeSingle.mockResolvedValue({ data: null, error: { message: "rls denied" } });

    render(<NotRegisteredContent />);

    await waitFor(() => expect(screen.getByRole("link", { name: /apply to join/i })).toBeInTheDocument());
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("does NOT sign out when the application lookup errors", async () => {
    mockApplicationMaybeSingle.mockResolvedValue({ data: null, error: { message: "timeout" } });

    render(<NotRegisteredContent />);

    await waitFor(() => expect(screen.getByRole("link", { name: /apply to join/i })).toBeInTheDocument());
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("still renders (no throw) when getUser rejects", async () => {
    mockGetUser.mockRejectedValue(new Error("network"));

    render(<NotRegisteredContent />);

    expect(await screen.findByRole("link", { name: /apply to join/i })).toBeInTheDocument();
  });
});
