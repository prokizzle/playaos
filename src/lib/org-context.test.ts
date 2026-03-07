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
  it("extracts subdomain from playaos.com host", () => {
    expect(extractSubdomain("waffles.playaos.com")).toBe("waffles");
  });

  it("returns null for base domain", () => {
    expect(extractSubdomain("playaos.com")).toBeNull();
  });

  it("returns null for www", () => {
    expect(extractSubdomain("www.playaos.com")).toBeNull();
  });

  it("returns null for reserved subdomains", () => {
    expect(extractSubdomain("app.playaos.com")).toBeNull();
    expect(extractSubdomain("api.playaos.com")).toBeNull();
    expect(extractSubdomain("www.playaos.com")).toBeNull();
  });

  it("strips port from host", () => {
    expect(extractSubdomain("waffles.playaos.com:3000")).toBe("waffles");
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

    const result = await resolveOrgFromHost("waffles.playaos.com");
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
    const result = await resolveOrgFromHost("app.playaos.com");
    expect(result).toBeNull();
    expect(db.query.organizations.findFirst).not.toHaveBeenCalled();
  });

  it("returns null for www", async () => {
    const result = await resolveOrgFromHost("www.playaos.com");
    expect(result).toBeNull();
  });

  it("returns null for base domain (no subdomain)", async () => {
    const result = await resolveOrgFromHost("playaos.com");
    expect(result).toBeNull();
  });
});
