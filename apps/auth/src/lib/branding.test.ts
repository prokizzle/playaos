// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockUnstableCache: vi.fn(<T extends (...args: unknown[]) => unknown>(fn: T) => fn),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      organizations: {
        findFirst: mocks.mockFindFirst,
      },
    },
  },
  organizations: { slug: "slug" },
}));

vi.mock("drizzle-orm", () => ({
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
}));

vi.mock("next/cache", () => ({
  unstable_cache: mocks.mockUnstableCache,
}));

import { getBrandingForSlug } from "./branding";

describe("branding cache wiring", () => {
  it("registers org branding in unstable_cache at module load with a 60s TTL (PLA-1158)", () => {
    expect(mocks.mockUnstableCache).toHaveBeenCalledWith(expect.any(Function), ["org_branding"], {
      revalidate: 60,
    });
  });
});

describe("getBrandingForSlug", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockUnstableCache.mockClear();
    mocks.mockUnstableCache.mockImplementation(<T extends (...args: unknown[]) => unknown>(fn: T) => fn);
  });

  it("returns null when the slug does not match an org", async () => {
    mocks.mockFindFirst.mockResolvedValue(undefined);

    await expect(getBrandingForSlug("unknown-camp")).resolves.toBeNull();
    expect(mocks.mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { _eq: ["slug", "unknown-camp"] },
      }),
    );
  });

  it("maps org auth branding columns into BrandingProps", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      id: "org-1",
      name: "Test Camp",
      authLogoUrl: "https://cdn.example/logo.png",
      authPrimaryColor: "#E85D04",
      authLegalCopy: "By signing in you agree to our terms.",
      authShowPoweredBy: false,
    });

    await expect(getBrandingForSlug("test-camp")).resolves.toEqual({
      orgId: "org-1",
      name: "Test Camp",
      logoUrl: "https://cdn.example/logo.png",
      primaryColor: "#E85D04",
      legalCopy: "By signing in you agree to our terms.",
      showPoweredBy: false,
    });
  });

  it("defaults showPoweredBy to true when the DB value is null (PLA-1158 regression guard)", async () => {
    mocks.mockFindFirst.mockResolvedValue({
      id: "org-2",
      name: "Legacy Camp",
      authLogoUrl: null,
      authPrimaryColor: null,
      authLegalCopy: null,
      authShowPoweredBy: null,
    });

    const branding = await getBrandingForSlug("legacy-camp");
    expect(branding?.showPoweredBy).toBe(true);
  });

  it("requests only the auth branding columns needed for login rendering", async () => {
    mocks.mockFindFirst.mockResolvedValue(undefined);

    await getBrandingForSlug("any-slug");

    expect(mocks.mockFindFirst).toHaveBeenCalledWith({
      columns: {
        id: true,
        name: true,
        authLogoUrl: true,
        authPrimaryColor: true,
        authLegalCopy: true,
        authShowPoweredBy: true,
      },
      where: { _eq: ["slug", "any-slug"] },
    });
  });
});
