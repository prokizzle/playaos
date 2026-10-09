// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));
vi.mock("../../../lib/supabase/server", () => ({ getSupabaseUser: mocks.getUser }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./actions", () => ({ deleteAccount: vi.fn() }));

import DeleteAccountPage from "./page";

beforeEach(() => vi.resetAllMocks());
describe("independent account deletion page", () => {
  it("renders for a verified identity without any camp membership", async () => {
    mocks.getUser.mockResolvedValue({ id: "verified-user" });
    render(await DeleteAccountPage());
    expect(screen.getByRole("heading", { name: "Delete your PlayaOS account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete my account permanently" })).toBeTruthy();
  });
  it("requires login and preserves the independent retry destination", async () => {
    mocks.getUser.mockResolvedValue(null);
    mocks.redirect.mockImplementation((path: string) => {
      throw new Error(`REDIRECT:${path}`);
    });
    await expect(DeleteAccountPage()).rejects.toThrow("REDIRECT:/login?return_to=%2Faccount%2Fdelete");
  });
});
