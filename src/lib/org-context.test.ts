import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { db } from "@/lib/drizzle";

import { extractSubdomain, resolveOrgFromHost } from "./org-context";

describe("extractSubdomain", () => {
  it("extracts subdomain from playaos.app host", () => {
    expect(extractSubdomain("waffles.playaos.app")).toBe("waffles");
  });

  it("returns null for base domain", () => {
    expect(extractSubdomain("playaos.app")).toBeNull();
  });

  it("returns null for www", () => {
    expect(extractSubdomain("www.playaos.app")).toBeNull();
  });

  it("returns null for reserved subdomains", () => {
    expect(extractSubdomain("app.playaos.app")).toBeNull();
    expect(extractSubdomain("api.playaos.app")).toBeNull();
    expect(extractSubdomain("www.playaos.app")).toBeNull();
  });

  it("strips port from host", () => {
    expect(extractSubdomain("waffles.playaos.app:3000")).toBe("waffles");
  });
});

describe("resolveOrgFromHost", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves org by slug subdomain", async () => {
    const mockOrg = {
      id: "org-1",
      slug: "waffles",
      customDomain: null,
      name: "Waffles Camp",
      features: {},
      preset: "theme_camp",
      plan: "free",
    };
    // biome-ignore lint/suspicious/noExplicitAny: mock partial org shape
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("waffles.playaos.app");
    expect(result).toEqual(mockOrg);
  });

  it("resolves org by custom domain", async () => {
    const mockOrg = {
      id: "org-2",
      slug: "waffles",
      customDomain: "portal.waffles.camp",
      name: "Waffles Camp",
      features: {},
      preset: "theme_camp",
      plan: "free",
    };
    // biome-ignore lint/suspicious/noExplicitAny: mock partial org shape
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("portal.waffles.camp");
    expect(result).toEqual(mockOrg);
  });

  it("returns null for app subdomain", async () => {
    const result = await resolveOrgFromHost("app.playaos.app");
    expect(result).toBeNull();
    expect(db.query.organizations.findFirst).not.toHaveBeenCalled();
  });

  it("returns null for www", async () => {
    const result = await resolveOrgFromHost("www.playaos.app");
    expect(result).toBeNull();
  });

  it("returns null for base domain (no subdomain)", async () => {
    const result = await resolveOrgFromHost("playaos.app");
    expect(result).toBeNull();
  });

  it("returns null when subdomain slug not found in DB", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(undefined);

    const result = await resolveOrgFromHost("unknown.playaos.app");
    expect(result).toBeNull();
  });

  it("returns null when custom domain not found in DB", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(undefined);

    const result = await resolveOrgFromHost("custom.example.com");
    expect(result).toBeNull();
  });

  it("defaults features to {} when null", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce({
      id: "org-3",
      slug: "test",
      customDomain: null,
      name: "Test",
      features: null,
      preset: null,
      plan: "free",
      // biome-ignore lint/suspicious/noExplicitAny: mock
    } as any);

    const result = await resolveOrgFromHost("test.playaos.app");
    expect(result?.features).toEqual({});
  });

  it("defaults plan to 'free' when null", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce({
      id: "org-4",
      slug: "test2",
      customDomain: null,
      name: "Test2",
      features: { foo: true },
      preset: null,
      plan: null,
      // biome-ignore lint/suspicious/noExplicitAny: mock
    } as any);

    const result = await resolveOrgFromHost("test2.playaos.app");
    expect(result?.plan).toBe("free");
  });

  it("defaults plan and features for custom domain lookup", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce({
      id: "org-5",
      slug: "custom",
      customDomain: "my.domain.com",
      name: "Custom",
      features: null,
      preset: null,
      plan: null,
      // biome-ignore lint/suspicious/noExplicitAny: mock
    } as any);

    const result = await resolveOrgFromHost("my.domain.com");
    expect(result?.features).toEqual({});
    expect(result?.plan).toBe("free");
  });

  it("returns branding fields when present", async () => {
    const mockOrg = {
      id: "org-brand",
      slug: "branded",
      customDomain: null,
      name: "Branded Camp",
      features: {},
      preset: "theme_camp",
      plan: "pro",
      logoUrl: "https://cdn.example.com/logo.png",
      heroUrl: "https://cdn.example.com/hero.jpg",
      tagline: "The best camp ever",
      description: "A wonderful camp in the desert",
    };
    // biome-ignore lint/suspicious/noExplicitAny: mock partial org shape
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("branded.playaos.app");
    expect(result).toEqual(mockOrg);
    expect(result?.logoUrl).toBe("https://cdn.example.com/logo.png");
    expect(result?.heroUrl).toBe("https://cdn.example.com/hero.jpg");
    expect(result?.tagline).toBe("The best camp ever");
    expect(result?.description).toBe("A wonderful camp in the desert");
  });

  it("returns null branding fields when not set", async () => {
    const mockOrg = {
      id: "org-no-brand",
      slug: "plain",
      customDomain: null,
      name: "Plain Camp",
      features: {},
      preset: null,
      plan: "free",
      logoUrl: null,
      heroUrl: null,
      tagline: null,
      description: null,
    };
    // biome-ignore lint/suspicious/noExplicitAny: mock partial org shape
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("plain.playaos.app");
    expect(result?.logoUrl).toBeNull();
    expect(result?.heroUrl).toBeNull();
    expect(result?.tagline).toBeNull();
    expect(result?.description).toBeNull();
  });

  it("returns branding fields via custom domain lookup", async () => {
    const mockOrg = {
      id: "org-custom-brand",
      slug: "fancy",
      customDomain: "fancy.camp",
      name: "Fancy Camp",
      features: {},
      preset: null,
      plan: "pro",
      logoUrl: "https://cdn.example.com/fancy-logo.png",
      heroUrl: null,
      tagline: "Stay fancy",
      description: null,
    };
    // biome-ignore lint/suspicious/noExplicitAny: mock partial org shape
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce(mockOrg as any);

    const result = await resolveOrgFromHost("fancy.camp");
    expect(result?.logoUrl).toBe("https://cdn.example.com/fancy-logo.png");
    expect(result?.heroUrl).toBeNull();
    expect(result?.tagline).toBe("Stay fancy");
    expect(result?.description).toBeNull();
  });

  it("strips port from host in resolveOrgFromHost", async () => {
    vi.mocked(db.query.organizations.findFirst).mockResolvedValueOnce({
      id: "org-1",
      slug: "waffles",
      customDomain: null,
      name: "Waffles",
      features: {},
      preset: null,
      plan: "camp",
      // biome-ignore lint/suspicious/noExplicitAny: mock
    } as any);

    const result = await resolveOrgFromHost("waffles.playaos.app:3000");
    expect(result?.slug).toBe("waffles");
  });
});
