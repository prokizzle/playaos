import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

const mockRequireOrgContext = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mockRequireOrgContext,
}));

const mockCreateApiKey = vi.fn();
const mockRevokeApiKey = vi.fn();
const mockListApiKeys = vi.fn();
const mockGetOrgConfig = vi.fn();

vi.mock("@playa-os/db", async () => {
  // Keep API_KEY_SCOPES real so the zod enum stays in sync with the DB module
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    createApiKey: (...args: unknown[]) => mockCreateApiKey(...args),
    revokeApiKey: (...args: unknown[]) => mockRevokeApiKey(...args),
    listApiKeys: (...args: unknown[]) => mockListApiKeys(...args),
    getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
  };
});

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsDeveloper: vi.fn() },
}));

import { invalidate } from "@playa-os/portal-infra/cache";

import { createApiKeyAction, loadDeveloperPageData, revokeApiKeyAction } from "./actions";

const SUPER_ADMIN_CTX = {
  orgId: "00000000-0000-4000-8000-000000000010",
  profileId: "p-1",
  userId: "00000000-0000-4000-8000-000000000020",
  clerkUserId: "clerk-1",
  clerkOrgId: "clerk-org-1",
  role: "super_admin" as const,
  email: "owner@example.com",
};

describe("createApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(SUPER_ADMIN_CTX);
    mockCreateApiKey.mockResolvedValue({ rawKey: "pk_live_abc123", id: "key-uuid" });
  });

  it("creates a key for super_admin and returns the raw key once", async () => {
    const result = await createApiKeyAction({
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      expiresAt: null,
    });

    expect(result.success).toBe(true);
    expect(result.rawKey).toBe("pk_live_abc123");
    expect(result.id).toBe("key-uuid");
    expect(mockCreateApiKey).toHaveBeenCalledWith({
      orgId: SUPER_ADMIN_CTX.orgId,
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      createdByUserId: SUPER_ADMIN_CTX.userId,
      expiresAt: null,
    });
    expect(invalidate.settingsDeveloper).toHaveBeenCalled();
  });

  it("rejects non-super-admin users", async () => {
    mockRequireOrgContext.mockResolvedValueOnce({ ...SUPER_ADMIN_CTX, role: "admin" });

    const result = await createApiKeyAction({
      name: "Test",
      scopes: ["members:read"],
      expiresAt: null,
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain("super admin");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects empty name", async () => {
    const result = await createApiKeyAction({ name: "   ", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects when no scopes selected", async () => {
    const result = await createApiKeyAction({ name: "Test", scopes: [], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects unknown scopes", async () => {
    const result = await createApiKeyAction({ name: "Test", scopes: ["bogus:scope"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects past expiration date", async () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    const result = await createApiKeyAction({
      name: "Test",
      scopes: ["members:read"],
      expiresAt: past,
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("future");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("accepts a future expiration and forwards it as a Date", async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString();
    await createApiKeyAction({
      name: "Test",
      scopes: ["members:read"],
      expiresAt: future,
    });
    expect(mockCreateApiKey).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: expect.any(Date) }));
    const arg = mockCreateApiKey.mock.calls[0]?.[0] as { expiresAt: Date };
    expect(arg.expiresAt.toISOString()).toBe(future);
  });
});

describe("revokeApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(SUPER_ADMIN_CTX);
    mockRevokeApiKey.mockResolvedValue(undefined);
  });

  it("revokes a key when called by super_admin", async () => {
    const keyId = "00000000-0000-4000-8000-000000000099";
    const result = await revokeApiKeyAction(keyId);
    expect(result.success).toBe(true);
    expect(mockRevokeApiKey).toHaveBeenCalledWith(SUPER_ADMIN_CTX.orgId, keyId);
    expect(invalidate.settingsDeveloper).toHaveBeenCalled();
  });

  it("rejects non-super-admin users", async () => {
    mockRequireOrgContext.mockResolvedValueOnce({ ...SUPER_ADMIN_CTX, role: "admin" });
    const result = await revokeApiKeyAction("00000000-0000-4000-8000-000000000099");
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("rejects malformed key id", async () => {
    const result = await revokeApiKeyAction("not-a-uuid");
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });
});

describe("loadDeveloperPageData", () => {
  const ORIGINAL_BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(SUPER_ADMIN_CTX);
    mockListApiKeys.mockResolvedValue([]);
    mockGetOrgConfig.mockResolvedValue({
      id: SUPER_ADMIN_CTX.orgId,
      name: "Test Camp",
      slug: "test-camp",
      customDomain: null,
      preset: null,
      plan: "free",
      logoUrl: null,
      settings: {},
      features: {},
    });
    delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  afterEach(() => {
    if (ORIGINAL_BASE_DOMAIN !== undefined) process.env.NEXT_PUBLIC_BASE_DOMAIN = ORIGINAL_BASE_DOMAIN;
    else delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  it("rejects non-super-admin users", async () => {
    mockRequireOrgContext.mockResolvedValueOnce({ ...SUPER_ADMIN_CTX, role: "admin" });
    await expect(loadDeveloperPageData()).rejects.toThrow(/super admin/);
    expect(mockListApiKeys).not.toHaveBeenCalled();
  });

  it("returns empty key list and default mcpUrl when no customDomain", async () => {
    const data = await loadDeveloperPageData();
    expect(data.keys).toEqual([]);
    expect(data.mcpUrl).toBe("https://test-camp.playaos.app");
    expect(data.availableScopes).toContain("members:read");
  });

  it("uses NEXT_PUBLIC_BASE_DOMAIN when set", async () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.test";
    const data = await loadDeveloperPageData();
    expect(data.mcpUrl).toBe("https://test-camp.playaos.test");
  });

  it("prefers customDomain over slug-based URL", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({
      id: SUPER_ADMIN_CTX.orgId,
      name: "Test Camp",
      slug: "test-camp",
      customDomain: "camp.example.com",
      preset: null,
      plan: "free",
      logoUrl: null,
      settings: {},
      features: {},
    });
    const data = await loadDeveloperPageData();
    expect(data.mcpUrl).toBe("https://camp.example.com");
  });

  it("uses http:// scheme for localhost / local.* hosts", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({
      id: SUPER_ADMIN_CTX.orgId,
      name: "Test Camp",
      slug: "test-camp",
      customDomain: "localhost:3000",
      preset: null,
      plan: "free",
      logoUrl: null,
      settings: {},
      features: {},
    });
    const data = await loadDeveloperPageData();
    expect(data.mcpUrl).toBe("http://localhost:3000");
  });

  it("serializes key timestamps as nullable ISO strings", async () => {
    const createdAt = "2026-04-01T12:00:00.000Z";
    mockListApiKeys.mockResolvedValueOnce([
      {
        id: "k1",
        name: "Test",
        scopes: ["members:read"],
        lastUsedAt: null,
        expiresAt: null,
        createdAt,
      },
    ]);
    const data = await loadDeveloperPageData();
    expect(data.keys).toEqual([
      {
        id: "k1",
        name: "Test",
        scopes: ["members:read"],
        lastUsedAt: null,
        expiresAt: null,
        createdAt,
      },
    ]);
  });
});
