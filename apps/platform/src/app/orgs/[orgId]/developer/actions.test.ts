import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() => vi.fn());
const mockRequireOrgAccess = vi.hoisted(() => vi.fn());
const mockCreateApiKey = vi.hoisted(() => vi.fn());
const mockRevokeApiKey = vi.hoisted(() => vi.fn());
const mockListApiKeys = vi.hoisted(() => vi.fn());
const mockGetOrgConfig = vi.hoisted(() => vi.fn());
const mockGetProfileIdBySupabaseUser = vi.hoisted(() => vi.fn());
const mockRevalidatePath = vi.hoisted(() => vi.fn());
const mockFindManyOauthClients = vi.hoisted(() => vi.fn());
const mockFindManyCampKeys = vi.hoisted(() => vi.fn());
const mockProvisionOAuthClient = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth-admin-client", () => ({ provisionOAuthClient: mockProvisionOAuthClient }));

const mockDbUpdate = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: mockGetPlatformUser,
  requirePlatformUser: mockGetPlatformUser,
  requireOrgAccess: (...args: unknown[]) => mockRequireOrgAccess(...args),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    dbAdmin: {
      query: {
        oauthClients: { findMany: (...args: unknown[]) => mockFindManyOauthClients(...args) },
        campKeys: { findMany: (...args: unknown[]) => mockFindManyCampKeys(...args) },
      },
      update: (...args: unknown[]) => mockDbUpdate(...args),
    },
    createApiKey: (...args: unknown[]) => mockCreateApiKey(...args),
    revokeApiKey: (...args: unknown[]) => mockRevokeApiKey(...args),
    listApiKeys: (...args: unknown[]) => mockListApiKeys(...args),
    getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
    getProfileIdBySupabaseUser: (...args: unknown[]) => mockGetProfileIdBySupabaseUser(...args),
  };
});

vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));

import {
  createApiKeyAction,
  loadDeveloperPageData,
  loadSdkConfig,
  provisionSdkClientSecret,
  revokeApiKeyAction,
  updateAllowedEmbedOriginsAction,
} from "./actions";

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

  it("tells the admin to revoke a key when the org is at the active-key cap", async () => {
    const { ApiKeyLimitError } = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
    mockCreateApiKey.mockRejectedValueOnce(new ApiKeyLimitError());
    const result = await createApiKeyAction({ orgId: ORG_ID, name: "Test", scopes: ["members:read"], expiresAt: null });
    expect(result).toEqual({
      success: false,
      error: "You can have at most 10 active API keys. Revoke one first.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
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
    mockFindManyCampKeys.mockResolvedValue([]);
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

  it("maps embed camp keys with a masked key and its allowlist", async () => {
    mockFindManyCampKeys.mockResolvedValueOnce([
      {
        id: "ck1",
        name: "Default",
        key: "pk_live_0123456789abcdef",
        allowedEmbedOrigins: ["https://mycamp.org"],
        createdAt: "2026-04-01T12:00:00.000Z",
      },
    ]);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.embedKeys).toEqual([
      {
        id: "ck1",
        name: "Default",
        keyMasked: "pk_live_…cdef",
        allowedEmbedOrigins: ["https://mycamp.org"],
        createdAt: "2026-04-01T12:00:00.000Z",
      },
    ]);
  });

  it("defaults a null allowlist to an empty array", async () => {
    mockFindManyCampKeys.mockResolvedValueOnce([
      { id: "ck1", name: "Default", key: "pk_live_0123456789abcdef", allowedEmbedOrigins: null, createdAt: null },
    ]);
    const data = await loadDeveloperPageData(ORG_ID);
    expect(data?.embedKeys[0]?.allowedEmbedOrigins).toEqual([]);
  });
});

describe("updateAllowedEmbedOriginsAction", () => {
  const CAMP_KEY_ID = "00000000-0000-4000-8000-000000000040";
  let captured: { allowedEmbedOrigins: string[] | null } | null;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    captured = null;
    // dbAdmin.update(campKeys).set(values).where(...).returning(...) → [{ id }]
    mockDbUpdate.mockReturnValue({
      set: (values: { allowedEmbedOrigins: string[] | null }) => {
        captured = values;
        return { where: () => ({ returning: () => Promise.resolve([{ id: CAMP_KEY_ID }]) }) };
      },
    });
  });

  it("normalizes, de-duplicates, and persists valid origins", async () => {
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://mycamp.org/", "https://mycamp.org", "*.Mycamp.org", "https://book.mycamp.org/*"],
    });
    expect(result.success).toBe(true);
    expect(result.origins).toEqual(["https://mycamp.org", "*.mycamp.org", "https://book.mycamp.org/*"]);
    expect(captured?.allowedEmbedOrigins).toEqual(["https://mycamp.org", "*.mycamp.org", "https://book.mycamp.org/*"]);
  });

  it("canonicalizes a scheme-prefixed wildcard and a mixed-case host", async () => {
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://*.other.org", "https://UPPER.example.com"],
    });
    expect(result.success).toBe(true);
    expect(result.origins).toEqual(["*.other.org", "https://upper.example.com"]);
  });

  it("rejects a non-http(s) scheme", async () => {
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["ftp://mycamp.org"],
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Invalid origin");
  });

  it("stores NULL when the list is empty", async () => {
    const result = await updateAllowedEmbedOriginsAction({ orgId: ORG_ID, campKeyId: CAMP_KEY_ID, origins: ["  "] });
    expect(result.success).toBe(true);
    expect(captured?.allowedEmbedOrigins).toBeNull();
  });

  it("rejects an invalid origin without writing", async () => {
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://ok.org", "notaurl"],
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Invalid origin");
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it("rejects an origin carrying a path", async () => {
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://mycamp.org/apply"],
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Invalid origin");
  });

  it("returns not_authorized when the key is not in the org (no row updated)", async () => {
    mockDbUpdate.mockReturnValueOnce({
      set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }),
    });
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://mycamp.org"],
    });
    expect(result.success).toBe(false);
    expect(result.error).toBe("not_authorized");
  });

  it("blocks a caller without org access", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);
    const result = await updateAllowedEmbedOriginsAction({
      orgId: ORG_ID,
      campKeyId: CAMP_KEY_ID,
      origins: ["https://mycamp.org"],
    });
    expect(result.success).toBe(false);
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });
});

describe("loadSdkConfig", () => {
  const ORIGINAL_BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID, name: "Camp", slug: "camp" });
    mockGetProfileIdBySupabaseUser.mockResolvedValue(PROFILE_ID);
    mockGetOrgConfig.mockResolvedValue({ id: ORG_ID, slug: "test-camp", customDomain: null });
    mockFindManyOauthClients.mockResolvedValue([
      { name: "Camp portal", supabaseClientId: "sb-client-123", clientId: "raw-client-123", revokedAt: null },
    ]);
    delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  afterEach(() => {
    if (ORIGINAL_BASE_DOMAIN !== undefined) process.env.NEXT_PUBLIC_BASE_DOMAIN = ORIGINAL_BASE_DOMAIN;
    else delete process.env.NEXT_PUBLIC_BASE_DOMAIN;
  });

  it("resolves all seven connection fields for an authorized admin with a Camp portal client", async () => {
    const config = await loadSdkConfig(ORG_ID);
    expect(config).toEqual({
      orgId: ORG_ID,
      orgSlug: "test-camp",
      clientId: "sb-client-123",
      hasConfidentialClient: false,
      confidentialClientId: null,
      apiBaseUrl: "https://api.playaos.app",
      embedBaseUrl: "https://test-camp.playaos.app",
      authBaseUrl: "https://auth.playaos.app",
      skillUrl: "https://playaos.app/skills/playaos-sdk-setup.md",
    });
  });

  it("falls back to the raw clientId when the Camp portal client has no supabaseClientId", async () => {
    mockFindManyOauthClients.mockResolvedValueOnce([
      { name: "Camp portal", supabaseClientId: null, clientId: "raw-client-123", revokedAt: null },
    ]);
    const config = await loadSdkConfig(ORG_ID);
    expect(config?.clientId).toBe("raw-client-123");
  });

  it("prefers customDomain over slug-based URL for embedBaseUrl", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "camp.example.com" });
    const config = await loadSdkConfig(ORG_ID);
    expect(config?.embedBaseUrl).toBe("https://camp.example.com");
  });

  it("uses http:// for local dev hosts in embedBaseUrl", async () => {
    mockGetOrgConfig.mockResolvedValueOnce({ id: ORG_ID, slug: "test-camp", customDomain: "localhost:3000" });
    const config = await loadSdkConfig(ORG_ID);
    expect(config?.embedBaseUrl).toBe("http://localhost:3000");
  });

  it("flows NEXT_PUBLIC_BASE_DOMAIN into apiBaseUrl host, authBaseUrl, and skillUrl", async () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "staging.example.com";
    const config = await loadSdkConfig(ORG_ID);
    expect(config?.apiBaseUrl).toBe("https://api.staging.example.com");
    expect(config?.embedBaseUrl).toBe("https://test-camp.staging.example.com");
    expect(config?.authBaseUrl).toBe("https://auth.staging.example.com");
    expect(config?.skillUrl).toBe("https://staging.example.com/skills/playaos-sdk-setup.md");
  });

  it("returns null clientId when no active Camp portal client exists, other fields still resolve", async () => {
    mockFindManyOauthClients.mockResolvedValueOnce([
      {
        name: "Camp portal",
        supabaseClientId: "sb-revoked",
        clientId: "raw-revoked",
        revokedAt: "2026-01-01T00:00:00Z",
      },
      { name: "Some other client", supabaseClientId: "sb-other", clientId: "raw-other", revokedAt: null },
    ]);
    const config = await loadSdkConfig(ORG_ID);
    expect(config?.clientId).toBeNull();
    expect(config?.orgSlug).toBe("test-camp");
    expect(config?.embedBaseUrl).toBe("https://test-camp.playaos.app");
  });

  it("returns null when the caller is not super_admin of the org", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);
    const config = await loadSdkConfig(ORG_ID);
    expect(config).toBeNull();
    expect(mockFindManyOauthClients).not.toHaveBeenCalled();
  });
});

describe("provisionSdkClientSecret", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPlatformUser.mockResolvedValue(USER);
    mockRequireOrgAccess.mockResolvedValue({ id: ORG_ID });
    mockGetOrgConfig.mockResolvedValue({ id: ORG_ID, slug: "camp", customDomain: null });
    mockFindManyOauthClients.mockReset().mockResolvedValue([]);
  });

  it.each(["supabase-sdk-client", null])(
    "returns the matching newly provisioned client ID (%s) alongside the one-time secret",
    async (supabaseClientId) => {
      mockProvisionOAuthClient.mockResolvedValue({
        clientId: "local-sdk-client",
        supabaseClientId,
        clientSecret: "fresh-sdk-secret",
      });
      expect(await provisionSdkClientSecret(ORG_ID, { success: false }, new FormData())).toEqual({
        success: true,
        clientSecret: "fresh-sdk-secret",
        confidentialClientId: supabaseClientId ?? "local-sdk-client",
      });
    },
  );

  it("does not provision another client or return credentials when an active SDK client exists", async () => {
    mockFindManyOauthClients.mockResolvedValue([{ name: "Camp portal SDK", revokedAt: null }]);
    expect(await provisionSdkClientSecret(ORG_ID, { success: false }, new FormData())).toEqual({
      success: false,
      error: expect.stringContaining("already exists"),
    });
    expect(mockProvisionOAuthClient).not.toHaveBeenCalled();
  });
});
