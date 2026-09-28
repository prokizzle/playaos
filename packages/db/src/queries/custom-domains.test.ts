import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.fn();
const mockFindFirst = vi.fn();

vi.mock("../client", () => ({
  dbAdmin: {
    select: () => ({
      from: () => ({
        where: (...args: unknown[]) => mockSelectWhere(...args),
      }),
    }),
    query: {
      organizations: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
  },
}));

import { getVerifiedCustomDomainForSlug, listVerifiedCustomDomainOrigins } from "./custom-domains";

describe("listVerifiedCustomDomainOrigins", () => {
  beforeEach(() => {
    mockSelectWhere.mockReset();
  });

  it("returns an empty list when no org has a verified domain", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await expect(listVerifiedCustomDomainOrigins()).resolves.toEqual([]);
  });

  it("includes https origins for portal and auth custom domains when both are verified", async () => {
    mockSelectWhere.mockResolvedValue([
      {
        customDomain: "members.example.com",
        authCustomDomain: "auth.example.com",
        customDomainVerifiedAt: new Date("2026-01-01"),
        authCustomDomainVerifiedAt: new Date("2026-01-02"),
      },
    ]);

    await expect(listVerifiedCustomDomainOrigins()).resolves.toEqual([
      "https://members.example.com",
      "https://auth.example.com",
    ]);
  });

  it("skips a domain column when its verified-at timestamp is null", async () => {
    mockSelectWhere.mockResolvedValue([
      {
        customDomain: "pending.example.com",
        authCustomDomain: "auth.example.com",
        customDomainVerifiedAt: null,
        authCustomDomainVerifiedAt: new Date("2026-01-02"),
      },
    ]);

    await expect(listVerifiedCustomDomainOrigins()).resolves.toEqual(["https://auth.example.com"]);
  });

  it("deduplicates identical origins across rows", async () => {
    mockSelectWhere.mockResolvedValue([
      {
        customDomain: "camp.example.com",
        authCustomDomain: null,
        customDomainVerifiedAt: new Date("2026-01-01"),
        authCustomDomainVerifiedAt: null,
      },
      {
        customDomain: "camp.example.com",
        authCustomDomain: "camp.example.com",
        customDomainVerifiedAt: new Date("2026-01-01"),
        authCustomDomainVerifiedAt: new Date("2026-01-01"),
      },
    ]);

    await expect(listVerifiedCustomDomainOrigins()).resolves.toEqual(["https://camp.example.com"]);
  });
});

describe("getVerifiedCustomDomainForSlug", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("returns the verified custom domain for a camp slug", async () => {
    mockFindFirst.mockResolvedValue({
      customDomain: "members.waffles.camp",
      customDomainVerifiedAt: new Date("2026-01-01"),
    });

    await expect(getVerifiedCustomDomainForSlug("waffles")).resolves.toBe("members.waffles.camp");
    expect(mockFindFirst).toHaveBeenCalled();
  });

  it("returns null when the slug has no verified custom domain", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    await expect(getVerifiedCustomDomainForSlug("unknown")).resolves.toBeNull();
  });

  it("returns null for a slug whose domain is saved but not DNS-verified (ADR-090 gate)", async () => {
    // The row exists — the verification gate, not the row lookup, must reject it.
    mockFindFirst.mockResolvedValue({ customDomain: "pending.example.com", customDomainVerifiedAt: null });

    await expect(getVerifiedCustomDomainForSlug("pending")).resolves.toBeNull();
  });
});
