// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockCampHostUrl: vi.fn(),
  mockPlatformAppUrl: vi.fn(),
  mockMarketingAppUrl: vi.fn(),
  mockResolveDirectLoginDestination: vi.fn(),
  mockGetSupabaseUser: vi.fn(),
}));

vi.mock("../../lib/host-url", () => ({
  campHostUrl: mocks.mockCampHostUrl,
  platformAppUrl: mocks.mockPlatformAppUrl,
  marketingAppUrl: mocks.mockMarketingAppUrl,
}));

vi.mock("../../lib/post-auth-destination", () => ({
  resolveDirectLoginDestination: mocks.mockResolveDirectLoginDestination,
}));

vi.mock("../../lib/supabase/server", () => ({
  getSupabaseUser: mocks.mockGetSupabaseUser,
}));

import { resolveNeutralLoginRedirect } from "./actions";

describe("resolveNeutralLoginRedirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockGetSupabaseUser.mockResolvedValue({ id: "supabase-user-1" });
    mocks.mockPlatformAppUrl.mockReturnValue("https://app.playaos.app/");
    mocks.mockCampHostUrl.mockReturnValue("https://camp-one.playaos.app/");
    mocks.mockMarketingAppUrl.mockReturnValue("https://playaos.app/dashboard");
  });

  it("returns not_signed_in when Supabase has no authenticated user", async () => {
    mocks.mockGetSupabaseUser.mockResolvedValue(null);

    await expect(resolveNeutralLoginRedirect()).resolves.toEqual({ ok: false, error: "not_signed_in" });
    expect(mocks.mockResolveDirectLoginDestination).not.toHaveBeenCalled();
  });

  it("routes all users to the dashboard", async () => {
    mocks.mockResolveDirectLoginDestination.mockResolvedValue({ type: "dashboard" });

    await expect(resolveNeutralLoginRedirect()).resolves.toEqual({
      ok: true,
      redirectTo: "https://playaos.app/dashboard",
    });
    expect(mocks.mockMarketingAppUrl).toHaveBeenCalledWith("/dashboard");
  });

  it("routes single-camp users to their camp host (legacy direct-camp path)", async () => {
    mocks.mockResolveDirectLoginDestination.mockResolvedValue({ type: "camp", camp: { slug: "camp-one" } });

    await expect(resolveNeutralLoginRedirect()).resolves.toEqual({
      ok: true,
      redirectTo: "https://camp-one.playaos.app/",
    });
    expect(mocks.mockCampHostUrl).toHaveBeenCalledWith("camp-one", "/");
  });

  it("routes multi-camp chooser users to /camps (legacy chooser path)", async () => {
    mocks.mockResolveDirectLoginDestination.mockResolvedValue({ type: "chooser" });

    await expect(resolveNeutralLoginRedirect()).resolves.toEqual({ ok: true, redirectTo: "/camps" });
  });

  it("returns invalid_base_domain when dashboard URL construction fails", async () => {
    mocks.mockResolveDirectLoginDestination.mockResolvedValue({ type: "dashboard" });
    mocks.mockMarketingAppUrl.mockReturnValue(null);

    await expect(resolveNeutralLoginRedirect()).resolves.toEqual({ ok: false, error: "invalid_base_domain" });
  });
});
