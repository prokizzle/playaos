import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: {
        findFirst: mockFindFirst,
      },
    },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  organizations: { customDomain: "customDomain", slug: "slug" },
}));

let extractSubdomain: typeof import("./org-context").extractSubdomain;
let resolveOrgFromHost: typeof import("./org-context").resolveOrgFromHost;

const SAVED_BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN;

beforeEach(async () => {
  process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
  vi.resetModules();
  ({ extractSubdomain, resolveOrgFromHost } = await import("./org-context"));
  mockFindFirst.mockReset();
});

afterEach(() => {
  if (SAVED_BASE_DOMAIN === undefined) delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  else process.env.NEXT_PUBLIC_BASE_DOMAIN = SAVED_BASE_DOMAIN;
});

const ORG_ROW = {
  id: "org-1",
  slug: "camp",
  name: "Camp",
  customDomain: null,
  features: null,
  preset: null,
  plan: null,
  logoUrl: null,
  heroUrl: null,
  tagline: null,
  description: null,
};

describe("extractSubdomain", () => {
  it("returns the subdomain for a normal wildcard base-domain host", () => {
    expect(extractSubdomain("camp.playaos.app")).toBe("camp");
  });

  it("strips port", () => {
    expect(extractSubdomain("camp.playaos.app:443")).toBe("camp");
  });

  it("returns null for reserved subdomains", () => {
    expect(extractSubdomain("app.playaos.app")).toBeNull();
    expect(extractSubdomain("www.playaos.app")).toBeNull();
    expect(extractSubdomain("api.playaos.app")).toBeNull();
  });

  it("returns null for custom (non-base) domains", () => {
    expect(extractSubdomain("other-camp.example.com")).toBeNull();
  });

  it("returns null for the bare base domain", () => {
    expect(extractSubdomain("playaos.app")).toBeNull();
  });
});

describe("resolveOrgFromHost", () => {
  it("returns null for the base domain", async () => {
    await expect(resolveOrgFromHost("playaos.app")).resolves.toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("returns null for the app subdomain", async () => {
    await expect(resolveOrgFromHost("app.playaos.app")).resolves.toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("looks up by slug for a subdomain host and defaults plan to 'free'", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...ORG_ROW, plan: null });
    const org = await resolveOrgFromHost("camp.playaos.app");
    expect(org?.id).toBe("org-1");
    expect(org?.plan).toBe("free");
  });

  it("retries once for transient database connection failures", async () => {
    mockFindFirst
      .mockRejectedValueOnce(new Error("Failed to connect to database: {:error, :db_connection_closed_in_auth}"))
      .mockResolvedValueOnce({ ...ORG_ROW, plan: null });

    const org = await resolveOrgFromHost("camp.playaos.app");

    expect(org?.id).toBe("org-1");
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("looks up by customDomain for a non-base hostname", async () => {
    mockFindFirst.mockResolvedValueOnce({ ...ORG_ROW, customDomain: "other.example.com", plan: "pro" });
    const org = await resolveOrgFromHost("other.example.com");
    expect(org?.customDomain).toBe("other.example.com");
    expect(org?.plan).toBe("pro");
  });
});
