import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() => vi.fn());
const mockRequireOrgAccess = vi.hoisted(() => vi.fn());
const mockCreateApiKey = vi.hoisted(() => vi.fn());
const mockRevokeApiKey = vi.hoisted(() => vi.fn());
const mockListApiKeys = vi.hoisted(() => vi.fn());
const mockGetOrgConfig = vi.hoisted(() => vi.fn());
const mockGetProfileIdBySupabaseUser = vi.hoisted(() => vi.fn());
const mockRevalidatePath = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: mockGetPlatformUser,
  requirePlatformUser: mockGetPlatformUser,
  requireOrgAccess: (...args: unknown[]) => mockRequireOrgAccess(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    createApiKey: (...args: unknown[]) => mockCreateApiKey(...args),
    revokeApiKey: (...args: unknown[]) => mockRevokeApiKey(...args),
    listApiKeys: (...args: unknown[]) => mockListApiKeys(...args),
    getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
    getProfileIdBySupabaseUser: (...args: unknown[]) => mockGetProfileIdBySupabaseUser(...args),
  };
});

vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));

import { createApiKeyAction, loadDeveloperPageData, revokeApiKeyAction } from "./actions";

const ORG_ID = "00000000-0000-4000-8000-000000000010";
const USER = { id: "00000000-0000-4000-8000-000000000020", email: "owner@example.com" };
// The caller's profile.id in the org — distinct from USER.id (the Supabase auth
// user id). api_keys.created_by_user_id FKs profiles.id, so this is what must
// be recorded, NOT USER.id.
const PROFILE_ID = "00000000-0000-4000-8000-000000000030";

describe("createApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockGetProfileIdBySupabaseUser.mockResolvedValue(PROFILE_ID);
    mockCreateApiKey.mockResolvedValue({ rawKey: "pk_live_abc123", id: "key-uuid" });
  });

  it("creates a key for a super_admin and records the creator's profile id", async () => {
    const result = await createApiKeyAction({
      orgId: ORG_ID,
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      expiresAt: null,
    });

    expect(result.success).toBe(true);
    expect(result.rawKey).toBe("pk_live_abc123");
    expect(result.id).toBe("key-uuid");
    expect(mockRequireOrgAccess).toHaveBeenCalledWith(ORG_ID, USER.id);
    expect(mockGetProfileIdBySupabaseUser).toHaveBeenCalledWith(USER.id, ORG_ID);
    expect(mockCreateApiKey).toHaveBeenCalledWith({
      orgId: ORG_ID,
      name: "Test key",
      scopes: ["members:read", "applications:read"],
      createdByUserId: PROFILE_ID,
      expiresAt: null,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/orgs/${ORG_ID}/developer`);
  });

  it("records a null creator when the caller (a pure owner) has no profile in the org", async () => {
    mockGetProfileIdBySupabaseUser.mockResolvedValueOnce(null);
    const result = await createApiKeyAction({
      orgId: ORG_ID,
      name: "Owner key",
      scopes: ["members:read"],
      expiresAt: null,
    });

    expect(result.success).toBe(true);
    expect(mockCreateApiKey).toHaveBeenCalledWith(expect.objectContaining({ createdByUserId: undefined }));
  });

  it("validates input before authorization: invalid orgId is rejected without authz or DB calls", async () => {
    const result = await createApiKeyAction({
      orgId: "not-a-uuid",
      name: "Test",
      scopes: ["members:read"],
      expiresAt: null,
    });
    expect(result.success).toBe(false);
    expect(mockRequireOrgAccess).not.toHaveBeenCalled();
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("collapses unexpected errors to a generic message (no internal leak)", async () => {
    mockCreateApiKey.mockRejectedValueOnce(new Error("db exploded"));
    const result = await createApiKeyAction({
      orgId: ORG_ID,
      name: "Test",
      scopes: ["members:read"],
      expiresAt: null,
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe("Something went wrong");
    expect(result.error).not.toContain("db exploded");
  });

  it("rejects unauthenticated callers", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(result.error).toContain("not_authenticated");
    expect(mockRequireOrgAccess).not.toHaveBeenCalled();
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects callers who are not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(result.error).toContain("not_authorized");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects empty name", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "   ", scopes: ["members:read"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects when no scopes selected", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: [], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects unknown scopes", async () => {
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["bogus:scope"], expiresAt: null });
    expect(result.success).toBe(false);
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("rejects past expiration date", async () => {
    const past = new Date(Date.now() - 86400000).toISOString();
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: past });
    expect(result.success).toBe(false);
    expect(result.error).toContain("future");
    expect(mockCreateApiKey).not.toHaveBeenCalled();
  });

  it("accepts a future expiration and forwards it as a Date", async () => {
    const future = new Date(Date.now() + 30 * 86400000).toISOString();
    await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: future });
    expect(mockCreateApiKey).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: expect.any(Date) }));
    const arg = mockCreateApiKey.mock.calls[0]?.[0] as { expiresAt: Date };
    expect(arg.expiresAt.toISOString()).toBe(future);
  });
});

describe("revokeApiKeyAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockRevokeApiKey.mockResolvedValue(undefined);
  });

  it("revokes a key for a super_admin", async () => {
    const keyId = "00000000-0000-4000-8000-000000000099";
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId });
    expect(result.success).toBe(true);
    expect(mockRequireOrgAccess).toHaveBeenCalledWith(ORG_ID, USER.id);
    expect(mockRevokeApiKey).toHaveBeenCalledWith(ORG_ID, keyId);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/orgs/${ORG_ID}/developer`);
  });

  it("rejects callers who are not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId: "00000000-0000-4000-8000-000000000099" });
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("rejects a malformed key id", async () => {
    const result = await revokeApiKeyAction({ orgId: ORG_ID, keyId: "not-a-uuid" });
    expect(result.success).toBe(false);
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });

  it("validates input before authorization: invalid orgId is rejected without authz or DB calls", async () => {
    const result = await revokeApiKeyAction({ orgId: "not-a-uuid", keyId: "00000000-0000-4000-8000-000000000099" });
    expect(result.success).toBe(false);
    expect(mockRequireOrgAccess).not.toHaveBeenCalled();
    expect(mockRevokeApiKey).not.toHaveBeenCalled();
  });
});

describe("loadDeveloperPageData", () => {
  const ORIGINAL_BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockListApiKeys.mockResolvedValue([]);
    mockGetOrgConfig.mockResolvedValue({ id: ORG_ID, slug: "test-camp", customDomain: null });
    delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  afterEach(() => {
    if (ORIGINAL_BASE_DOMAIN !== undefined) process.env.NEXT_PUBLIC_BASE_DOMAIN = ORIGINAL_BASE_DOMAIN;
    else delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  it("returns null when the caller is not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data).toBeNull();
    expect(mockListApiKeys).not.toHaveBeenCalled();
  });

  it("returns empty key list and default mcpUrl when no customDomain", async () => {
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.keys).toEqual([]);
    expect(data?.mcpUrl).toBe("https://test-camp.playaos.app");
    expect(data?.availableScopes).toContain("members:read");
  });

  it("uses NEXT_PUBLIC_BASE_DOMAIN when set", async () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.test";
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("https://test-camp.playaos.test");
  });

  it("prefers customDomain over slug-based URL", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "camp.example.com" });
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("https://camp.example.com");
  });

  it("uses http:// scheme for localhost / local.* hosts", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "localhost:3000" });
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.mcpUrl).toBe("http://localhost:3000");
  });

  it("serializes key timestamps as nullable ISO strings", async () => {
    const createdAt = "2026-04-01T12:00:00.000Z";
    mockListApiKeys.mockResolvedValueOnce([
      { id: "k1", name: "Test", scopes: ["members:read"], lastUsedAt: null, expiresAt: null, createdAt },
    ]);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.keys).toEqual([
      { id: "k1", name: "Test", scopes: ["members:read"], lastUsedAt: null, expiresAt: null, createdAt },
    ]);
  });
});
