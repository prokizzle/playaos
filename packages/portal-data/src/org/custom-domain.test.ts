import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.hoisted(() => vi.fn());
const mockCheckPlanLimit = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockListVerifiedOrigins = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const mockReadVercelConfig = vi.hoisted(() => vi.fn());
const mockAddProjectDomain = vi.hoisted(() => vi.fn());
const mockGetProjectDomain = vi.hoisted(() => vi.fn());
const mockRemoveProjectDomain = vi.hoisted(() => vi.fn());
const mockUpdateSet = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockUpdateReturning = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db", () => ({
  checkPlanLimit: (...args: unknown[]) => mockCheckPlanLimit(...args),
  listVerifiedCustomDomainOrigins: (...args: unknown[]) => mockListVerifiedOrigins(...args),
  // Re-exported by custom-domain.ts — stub so the module can load under this mock.
  getVerifiedCustomDomainForSlug: vi.fn(),
  organizations: {},
  dbAdmin: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    update: () => ({
      set: (values: unknown) => {
        mockUpdateSet(values);
        return {
          where: (...args: unknown[]) => {
            mockUpdateWhere(...args);
            return { returning: mockUpdateReturning };
          },
        };
      },
    }),
  },
}));

vi.mock("@playa-os/portal-infra/vercel/domains", () => ({
  readVercelDomainsConfig: () => mockReadVercelConfig(),
  addProjectDomain: (...args: unknown[]) => mockAddProjectDomain(...args),
  getProjectDomain: (...args: unknown[]) => mockGetProjectDomain(...args),
  removeProjectDomain: (...args: unknown[]) => mockRemoveProjectDomain(...args),
  normalizeHostname: (input: string) => {
    const trimmed = input.trim().toLowerCase();
    if (!trimmed || trimmed.includes(" ")) return null;
    return trimmed.replace(/\.$/, "");
  },
  dnsInstructions: (domain: string) => ({
    cname: { type: "CNAME", name: domain.split(".")[0], value: "cname.vercel-dns.com" },
    apexHint: null,
    vercelRecords: null,
  }),
  VercelDomainsError: class VercelDomainsError extends Error {},
}));

vi.mock("drizzle-orm", () => ({
  and: (...conditions: unknown[]) => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown) => ({ type: "eq", left, right }),
  sql: Object.assign((strings: TemplateStringsArray) => ({ type: "sql", strings }), {
    raw: (s: string) => s,
  }),
}));

import {
  getValidExternalRedirectUrlWithVerifiedDomains,
  refreshOrgCustomDomainVerification,
  saveOrgCustomDomain,
} from "./custom-domain";

const ORG_ID = "org-1";

describe("saveOrgCustomDomain", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockCheckPlanLimit.mockClear();
    mockReadVercelConfig.mockReturnValue(null);
    mockUpdateSet.mockClear();
    mockUpdateWhere.mockClear();
    mockUpdateReturning.mockResolvedValue([]);
    mockAddProjectDomain.mockReset();
    mockGetProjectDomain.mockReset();
    mockRemoveProjectDomain.mockReset();
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("rejects invalid portal hostnames before writing", async () => {
    await expect(saveOrgCustomDomain(ORG_ID, { customDomain: "not a host", authCustomDomain: null })).rejects.toThrow(
      /valid domain/i,
    );
    expect(mockCheckPlanLimit).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("warns when Vercel is not configured but still persists the domain", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        customDomain: null,
        authCustomDomain: null,
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      })
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      });

    const result = await saveOrgCustomDomain(ORG_ID, {
      customDomain: "camp.example.com",
      authCustomDomain: null,
    });

    expect(result.warning).toMatch(/Vercel is not configured/i);
    expect(result.state.customDomain).toBe("camp.example.com");
    expect(mockAddProjectDomain).not.toHaveBeenCalled();
    expect(mockUpdateSet).toHaveBeenCalled();
  });

  it("preserves verification when the portal domain is unchanged", async () => {
    const verifiedAt = "2026-09-14T00:00:00.000Z";
    mockReadVercelConfig.mockReturnValue({
      token: "token",
      portalProjectId: "prj_portal",
      authProjectId: "prj_auth",
    });
    mockFindFirst
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: verifiedAt,
        authCustomDomainVerifiedAt: null,
      })
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: verifiedAt,
        authCustomDomainVerifiedAt: null,
      });

    const result = await saveOrgCustomDomain(ORG_ID, {
      customDomain: "camp.example.com",
      authCustomDomain: null,
    });

    expect(mockAddProjectDomain).not.toHaveBeenCalled();
    expect(result.state.customDomainVerifiedAt).toBe(verifiedAt);
  });
});

describe("refreshOrgCustomDomainVerification", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockReadVercelConfig.mockReturnValue(null);
    mockUpdateSet.mockClear();
    mockUpdateWhere.mockClear();
    mockUpdateReturning.mockResolvedValue([]);
    mockGetProjectDomain.mockReset();
  });

  it("fail-closed: clears verification timestamps when Vercel cannot confirm", async () => {
    mockFindFirst
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: "2026-09-14T00:00:00.000Z",
        authCustomDomainVerifiedAt: null,
      })
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      });

    const result = await refreshOrgCustomDomainVerification(ORG_ID);

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      }),
    );
    expect(result.customDomainVerifiedAt).toBeNull();
    expect(result.vercelConfigured).toBe(false);
  });

  it("re-reads state when the domain changes mid-refresh", async () => {
    mockReadVercelConfig.mockReturnValue({
      token: "token",
      portalProjectId: "prj_portal",
      authProjectId: "prj_auth",
    });
    mockGetProjectDomain.mockResolvedValue({ verified: true, verification: [] });
    mockUpdateReturning.mockResolvedValueOnce([]);

    mockFindFirst
      .mockResolvedValueOnce({
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      })
      .mockResolvedValueOnce({
        customDomain: "other.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: null,
      });

    const result = await refreshOrgCustomDomainVerification(ORG_ID);

    expect(mockUpdateWhere).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "and",
        conditions: expect.arrayContaining([expect.objectContaining({ type: "eq", right: "camp.example.com" })]),
      }),
    );
    expect(mockFindFirst).toHaveBeenCalledTimes(2);
    expect(result.customDomain).toBe("other.example.com");
  });
});

describe("getValidExternalRedirectUrlWithVerifiedDomains", () => {
  beforeEach(() => {
    mockListVerifiedOrigins.mockReset();
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.ALLOWED_REDIRECT_ORIGINS;
  });

  it("allows verified custom-domain origins from the database", async () => {
    mockListVerifiedOrigins.mockResolvedValue(["https://wafflecamp.com"]);
    const encoded = encodeURIComponent("https://wafflecamp.com/member");
    const url = await getValidExternalRedirectUrlWithVerifiedDomains(`auth_redirect=${encoded}`);
    expect(url).toBe("https://wafflecamp.com/member");
  });

  it("still rejects unverified hosts even when other camps are verified", async () => {
    mockListVerifiedOrigins.mockResolvedValue(["https://wafflecamp.com"]);
    const encoded = encodeURIComponent("https://evil.com/phish");
    const url = await getValidExternalRedirectUrlWithVerifiedDomains(`auth_redirect=${encoded}`);
    expect(url).toBeNull();
  });
});
