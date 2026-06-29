import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ListingActions } from "./listing-actions";

const { mockReply, mockFlag, sessionState } = vi.hoisted(() => ({
  mockReply: vi.fn().mockResolvedValue({ ok: true }),
  mockFlag: vi.fn().mockResolvedValue({ ok: true }),
  sessionState: { session: null as null | { user: { email: string } } },
}));

vi.mock("@/lib/marketplace/supabase-browser", () => ({
  createMarketplaceSupabaseClient: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: sessionState.session }, error: null }) },
  }),
}));

vi.mock("@/lib/marketplace/client", () => ({
  getMarketplaceClient: () => ({ replyToListing: mockReply, flagListing: mockFlag }),
  marketplaceSignInUrl: () => "https://auth.example/login",
}));

afterEach(() => {
  vi.clearAllMocks();
  sessionState.session = null;
});

describe("ListingActions", () => {
  it("shows a sign-in link when signed out", async () => {
    sessionState.session = null;
    render(<ListingActions listingId="l1" />);
    const link = await screen.findByRole("link", { name: /sign in/i });
    expect(link).toHaveAttribute("href", "https://auth.example/login");
    expect(screen.queryByRole("button", { name: /send reply/i })).toBeNull();
  });

  it("submits a reply when signed in and confirms it sent", async () => {
    sessionState.session = { user: { email: "a@b.com" } };
    render(<ListingActions listingId="l1" />);
    const send = await screen.findByRole("button", { name: /send reply/i });
    fireEvent.change(screen.getByPlaceholderText(/still available/i), { target: { value: "Hi!" } });
    fireEvent.click(send);
    await waitFor(() => expect(mockReply).toHaveBeenCalledWith("l1", "Hi!"));
    expect(await screen.findByText(/the seller will get your message/i)).toBeInTheDocument();
  });

  it("reports the listing with a reason when signed in", async () => {
    sessionState.session = { user: { email: "a@b.com" } };
    render(<ListingActions listingId="l1" />);
    const report = await screen.findByRole("button", { name: /^report$/i });
    fireEvent.click(report);
    await waitFor(() => expect(mockFlag).toHaveBeenCalledWith("l1", "spam"));
    expect(await screen.findByText(/thanks for keeping the marketplace safe/i)).toBeInTheDocument();
  });
});
