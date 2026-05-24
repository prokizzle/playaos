import { beforeEach, describe, expect, it, vi } from "vitest";

import { provisionOAuthClient } from "./auth-admin-client";

describe("provisionOAuthClient", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "admin-token");
    vi.stubEnv("AUTH_APP_INTERNAL_URL", "https://auth-internal.example.com");
  });

  it("calls the auth app provisioning endpoint with the internal bearer token", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        client: {
          id: "row-1",
          clientId: "client-1",
          supabaseClientId: "client-1",
          clientSecretRef: null,
          name: "Camp portal",
          type: "public",
          redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
          requiresShortSession: false,
          createdAt: "2026-05-24T00:00:00Z",
        },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const client = await provisionOAuthClient({
      orgId: "00000000-0000-4000-8000-000000000001",
      label: "Camp portal",
      clientType: "public",
      redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
      requiresShortSession: false,
    });

    expect(client.clientId).toBe("client-1");
    expect(mockFetch).toHaveBeenCalledWith("https://auth-internal.example.com/api/admin/oauth/clients", {
      method: "POST",
      headers: {
        Authorization: "Bearer admin-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp portal",
        clientType: "public",
        redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
        requiresShortSession: false,
      }),
    });
  });

  it("falls back to the public auth app URL when the internal URL is unset", async () => {
    vi.stubEnv("AUTH_APP_INTERNAL_URL", "");
    vi.stubEnv("NEXT_PUBLIC_BASE_DOMAIN", "playaos.app");
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({
        client: {
          id: "row-1",
          clientId: "client-1",
          supabaseClientId: "client-1",
          clientSecretRef: null,
          name: "Camp portal",
          type: "public",
          redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
          requiresShortSession: false,
          createdAt: "2026-05-24T00:00:00Z",
        },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    await provisionOAuthClient({
      orgId: "00000000-0000-4000-8000-000000000001",
      label: "Camp portal",
      clientType: "public",
      redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
      requiresShortSession: false,
    });

    expect(mockFetch).toHaveBeenCalledWith("https://auth.playaos.app/api/admin/oauth/clients", expect.any(Object));
  });

  it("requires the internal bearer token", async () => {
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "");

    await expect(
      provisionOAuthClient({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp portal",
        clientType: "public",
        redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("AUTH_ADMIN_API_TOKEN is required");
  });

  it("surfaces auth app provisioning errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: vi.fn().mockResolvedValue("upstream failed"),
      }),
    );

    await expect(
      provisionOAuthClient({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp portal",
        clientType: "public",
        redirectUris: ["https://waffles.playaos.app/login/sso-callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("Auth app OAuth client provisioning failed (500): upstream failed");
  });
});
