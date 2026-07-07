import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetPlatformUser = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010", email: "owner@example.com" }),
);
const mockRequireOrgAccess = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ id: "00000000-0000-4000-8000-000000000001", name: "Waffles", slug: "waffles" }),
);
const mockFindOAuthClient = vi.hoisted(() => vi.fn().mockResolvedValue(null));
const mockProvisionOAuthClient = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    id: "row-1",
    clientId: "supabase-client-1",
    supabaseClientId: "supabase-client-1",
    clientSecretRef: null,
    name: "Camp portal",
    type: "public",
    redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
    requiresShortSession: false,
    createdAt: "2026-05-24T00:00:00Z",
  }),
);
const mockRevalidatePath = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: mockGetPlatformUser,
  requirePlatformUser: mockGetPlatformUser,
  requireOrgAccess: mockRequireOrgAccess,
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      oauthClients: { findFirst: mockFindOAuthClient },
    },
  },
  oauthClients: {
    orgId: "oauthClients.orgId",
    name: "oauthClients.name",
    revokedAt: "oauthClients.revokedAt",
    createdAt: "oauthClients.createdAt",
  },
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ["and", ...args],
  desc: (arg: unknown) => ["desc", arg],
  eq: (left: unknown, right: unknown) => ["eq", left, right],
  isNull: (arg: unknown) => ["isNull", arg],
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth-admin-client", () => ({
  provisionOAuthClient: mockProvisionOAuthClient,
}));

const { provisionPortalOAuthClient, provisionPortalOAuthClientFormAction } = await import("./actions");

describe("provisionPortalOAuthClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010", email: "owner@example.com" });
    mockRequireOrgAccess.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000001",
      name: "Waffles",
      slug: "waffles",
    });
    mockFindOAuthClient.mockResolvedValue(null);
  });

  it("provisions a default public portal OAuth client for an owned org", async () => {
    const result = await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(result).toEqual({ success: true, clientId: "supabase-client-1" });
    expect(mockRequireOrgAccess).toHaveBeenCalledWith(
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000010",
    );
    expect(mockProvisionOAuthClient).toHaveBeenCalledWith({
      orgId: "00000000-0000-4000-8000-000000000001",
      label: "Camp portal",
      clientType: "public",
      redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
      requiresShortSession: false,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/orgs/00000000-0000-4000-8000-000000000001/integrations");
  });

  it("returns the existing active portal client without provisioning a duplicate", async () => {
    mockFindOAuthClient.mockResolvedValue({ clientId: "existing-client" });

    const result = await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(result).toEqual({ success: true, clientId: "existing-client" });
    expect(mockProvisionOAuthClient).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated callers", async () => {
    mockGetPlatformUser.mockResolvedValueOnce(null);

    const result = await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(result).toEqual({ success: false, error: "not_authenticated" });
    expect(mockProvisionOAuthClient).not.toHaveBeenCalled();
  });

  it("rejects orgs the caller cannot access", async () => {
    mockRequireOrgAccess.mockResolvedValueOnce(null);

    const result = await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(result).toEqual({ success: false, error: "not_found" });
    expect(mockProvisionOAuthClient).not.toHaveBeenCalled();
  });

  it("surfaces the real error message when auth app provisioning fails", async () => {
    mockProvisionOAuthClient.mockRejectedValueOnce(new Error("auth app down"));

    const result = await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(result).toEqual({ success: false, error: "auth app down" });
  });

  it("logs a tagged ops signal (without token values) when provisioning fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {
      // swallow output during the test
    });
    mockProvisionOAuthClient.mockRejectedValueOnce(new Error("AUTH_ADMIN_API_TOKEN is required"));

    await provisionPortalOAuthClient("00000000-0000-4000-8000-000000000001");

    expect(consoleSpy).toHaveBeenCalledWith(
      "[platform][oauth-provision]",
      expect.objectContaining({
        orgId: "00000000-0000-4000-8000-000000000001",
        userId: "00000000-0000-4000-8000-000000000010",
        error: "AUTH_ADMIN_API_TOKEN is required",
      }),
    );
    // Sanity: payload doesn't leak any token value field.
    const payload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("token");
    expect(payload).not.toHaveProperty("clientSecret");
    consoleSpy.mockRestore();
  });
});

describe("provisionPortalOAuthClientFormAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010", email: "owner@example.com" });
    mockRequireOrgAccess.mockResolvedValue({
      id: "00000000-0000-4000-8000-000000000001",
      name: "Waffles",
      slug: "waffles",
    });
    mockFindOAuthClient.mockResolvedValue(null);
  });

  it("returns the real error message when the auth-admin client throws", async () => {
    mockProvisionOAuthClient.mockRejectedValueOnce(new Error("AUTH_ADMIN_API_TOKEN is required"));

    const result = await provisionPortalOAuthClientFormAction(
      "00000000-0000-4000-8000-000000000001",
      { ok: false, error: "" },
      new FormData(),
    );

    expect(result).toEqual({ ok: false, error: "AUTH_ADMIN_API_TOKEN is required" });
  });

  it("returns { ok: true } when provisioning succeeds", async () => {
    const result = await provisionPortalOAuthClientFormAction(
      "00000000-0000-4000-8000-000000000001",
      { ok: false, error: "" },
      new FormData(),
    );

    expect(result).toEqual({ ok: true });
  });
});
