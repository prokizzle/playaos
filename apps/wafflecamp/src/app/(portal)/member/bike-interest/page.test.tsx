import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ maybeSingle: mockMaybeSingle })),
          })),
        })),
      })),
    }),
  ),
}));

vi.mock("./actions", () => ({ submitBikeInterest: vi.fn() }));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import MemberBikeInterestPage from "./page";

describe("MemberBikeInterestPage", () => {
  it("redirects unauthenticated users via thrown auth error", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(MemberBikeInterestPage()).rejects.toThrow();
  });

  it("renders form with no initial values when no row exists", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    const ui = await MemberBikeInterestPage();
    render(ui);
    expect(screen.getByText(/bike interest/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
  });

  it("pre-fills form when row exists with answer", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike" },
      error: null,
    });

    const ui = await MemberBikeInterestPage();
    render(ui);
    expect(screen.getByLabelText(/yes, i.d like one/i)).toBeChecked();
    expect(screen.getByLabelText(/ebike/i)).toBeChecked();
  });

  it("renders an empty form if the bike-interest lookup fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom", code: "500" } });

    const ui = await MemberBikeInterestPage();
    render(ui);
    expect(screen.getByText(/bike interest/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/yes, i.d like one/i)).not.toBeChecked();
    expect(screen.getByLabelText(/no thanks/i)).not.toBeChecked();
  });
});
