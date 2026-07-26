// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockInsertValues: vi.fn(),
  mockInsertReturning: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("bcryptjs", () => ({
  default: {
    hash: vi.fn().mockResolvedValue("hashed-secret"),
  },
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    insert: vi.fn().mockReturnValue({
      values: mocks.mockInsertValues.mockReturnValue({
        returning: mocks.mockInsertReturning,
      }),
    }),
  },
  oauthClients: {
    id: "id",
    clientId: "clientId",
    supabaseClientId: "supabaseClientId",
    clientSecretRef: "clientSecretRef",
    name: "name",
    type: "type",
    redirectUris: "redirectUris",
    requiresShortSession: "requiresShortSession",
    createdAt: "createdAt",
  },
}));

import bcrypt from "bcryptjs";

import { provisionSupabaseOAuthClient } from "./oauth-admin";

describe("provisionSupabaseOAuthClient", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    vi.stubGlobal("fetch", mocks.mockFetch);
    mocks.mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        client_id: "supabase-client-1",
        client_name: "Camp site",
        redirect_uris: ["https://camp.example.com/callback"],
      }),
    });
    mocks.mockInsertReturning.mockResolvedValue([
      {
        id: "row-1",
        clientId: "supabase-client-1",
        supabaseClientId: "supabase-client-1",
        clientSecret: null,
        clientSecretRef: null,
        name: "Camp site",
        type: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
        createdAt: "2026-05-24T00:00:00Z",
      },
    ]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("creates a Supabase OAuth client and persists the local mapping", async () => {
    const result = await provisionSupabaseOAuthClient({
      orgId: "org-1",
      label: "Camp site",
      clientType: "public",
      redirectUris: ["https://camp.example.com/callback"],
      requiresShortSession: false,
    });

    expect(mocks.mockFetch).toHaveBeenCalledWith("https://project.supabase.co/auth/v1/admin/oauth/clients", {
      method: "POST",
      headers: {
        Authorization: "Bearer sb_secret_test",
        apikey: "sb_secret_test",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_name: "Camp site",
        redirect_uris: ["https://camp.example.com/callback"],
        token_endpoint_auth_method: "none",
      }),
    });
    expect(mocks.mockInsertValues).toHaveBeenCalledWith({
      orgId: "org-1",
      clientId: "supabase-client-1",
      supabaseClientId: "supabase-client-1",
      clientSecretHash: null,
      clientSecretRef: null,
      type: "public",
      redirectUris: ["https://camp.example.com/callback"],
      name: "Camp site",
      requiresShortSession: false,
    });
    expect(result.client.clientId).toBe("supabase-client-1");
    expect(result.client.clientSecret).toBeNull();
  });

  it("returns the one-time secret for confidential clients", async () => {
    mocks.mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        client_id: "supabase-client-2",
        client_secret: "sb_secret_once",
        client_name: "Server app",
        redirect_uris: ["https://server.example.com/callback"],
      }),
    });
    mocks.mockInsertReturning.mockResolvedValueOnce([
      {
        id: "row-2",
        clientId: "supabase-client-2",
        supabaseClientId: "supabase-client-2",
        clientSecretRef: "secrets/server-app",
        name: "Server app",
        type: "confidential",
        redirectUris: ["https://server.example.com/callback"],
        requiresShortSession: true,
        createdAt: "2026-05-24T00:00:00Z",
      },
    ]);

    const result = await provisionSupabaseOAuthClient({
      orgId: "org-1",
      label: "Server app",
      clientType: "confidential",
      redirectUris: ["https://server.example.com/callback"],
      requiresShortSession: true,
      clientSecretRef: "secrets/server-app",
    });

    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        clientSecretHash: "hashed-secret",
        clientSecretRef: "secrets/server-app",
        type: "confidential",
      }),
    );
    expect(bcrypt.hash).toHaveBeenCalledWith("sb_secret_once", 12);
    expect(result.client.clientSecret).toBe("sb_secret_once");
  });

  it("requires a secret reference for confidential clients", async () => {
    await expect(
      provisionSupabaseOAuthClient({
        orgId: "org-1",
        label: "Server app",
        clientType: "confidential",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("clientSecretRef is required");
    expect(mocks.mockFetch).not.toHaveBeenCalled();
  });

  it("rejects secret references for public clients before creating in Supabase", async () => {
    await expect(
      provisionSupabaseOAuthClient({
        orgId: "org-1",
        label: "Browser app",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
        clientSecretRef: "secrets/browser-app",
      }),
    ).rejects.toThrow("clientSecretRef is only valid");
    expect(mocks.mockFetch).not.toHaveBeenCalled();
  });

  it("deletes the Supabase client when local persistence fails", async () => {
    mocks.mockInsertReturning.mockRejectedValueOnce(new Error("duplicate client"));
    mocks.mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          client_id: "supabase-client-1",
          client_name: "Camp site",
          redirect_uris: ["https://camp.example.com/callback"],
        }),
      })
      .mockResolvedValueOnce({ ok: true });

    await expect(
      provisionSupabaseOAuthClient({
        orgId: "org-1",
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("duplicate client");

    expect(mocks.mockFetch).toHaveBeenLastCalledWith(
      "https://project.supabase.co/auth/v1/admin/oauth/clients/supabase-client-1",
      {
        method: "DELETE",
        headers: {
          Authorization: "Bearer sb_secret_test",
          apikey: "sb_secret_test",
        },
      },
    );
  });

  it("deletes the Supabase client when confidential secret hashing fails", async () => {
    mocks.mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          client_id: "supabase-client-2",
          client_secret: "sb_secret_once",
          client_name: "Server app",
          redirect_uris: ["https://server.example.com/callback"],
        }),
      })
      .mockResolvedValueOnce({ ok: true });
    vi.mocked(bcrypt.hash).mockRejectedValueOnce(new Error("hash failed") as never);

    await expect(
      provisionSupabaseOAuthClient({
        orgId: "org-1",
        label: "Server app",
        clientType: "confidential",
        redirectUris: ["https://server.example.com/callback"],
        requiresShortSession: true,
        clientSecretRef: "secrets/server-app",
      }),
    ).rejects.toThrow("hash failed");

    expect(mocks.mockFetch).toHaveBeenLastCalledWith(
      "https://project.supabase.co/auth/v1/admin/oauth/clients/supabase-client-2",
      {
        method: "DELETE",
        headers: {
          Authorization: "Bearer sb_secret_test",
          apikey: "sb_secret_test",
        },
      },
    );
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("provisions an org-less mcp_personal client (secret-less, org_id null)", async () => {
    mocks.mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        client_id: "supabase-mcp-1",
        client_name: "PlayaOS MCP (personal)",
        redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      }),
    });
    mocks.mockInsertReturning.mockResolvedValueOnce([
      {
        id: "row-mcp",
        clientId: "supabase-mcp-1",
        supabaseClientId: "supabase-mcp-1",
        clientSecretRef: null,
        name: "PlayaOS MCP (personal)",
        type: "mcp_personal",
        redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
        requiresShortSession: false,
        createdAt: "2026-07-25T00:00:00Z",
      },
    ]);

    const result = await provisionSupabaseOAuthClient({
      orgId: null,
      label: "PlayaOS MCP (personal)",
      clientType: "mcp_personal",
      redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      requiresShortSession: false,
    });

    // Secret-less: token_endpoint_auth_method "none" like a public client.
    expect(mocks.mockFetch).toHaveBeenCalledWith(
      "https://project.supabase.co/auth/v1/admin/oauth/clients",
      expect.objectContaining({
        body: JSON.stringify({
          client_name: "PlayaOS MCP (personal)",
          redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: null, type: "mcp_personal", clientSecretHash: null, clientSecretRef: null }),
    );
    expect(result.client.type).toBe("mcp_personal");
    expect(result.client.clientSecret).toBeNull();
  });

  it("rejects an org-less non-personal client before creating in Supabase", async () => {
    await expect(
      provisionSupabaseOAuthClient({
        orgId: null,
        label: "Browser app",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("orgId is required");
    expect(mocks.mockFetch).not.toHaveBeenCalled();
  });

  it("rejects an mcp_personal client that carries an orgId", async () => {
    await expect(
      provisionSupabaseOAuthClient({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "PlayaOS MCP",
        clientType: "mcp_personal",
        redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("mcp_personal OAuth clients must be org-less");
    expect(mocks.mockFetch).not.toHaveBeenCalled();
  });

  it("rejects a secret reference for mcp_personal clients", async () => {
    await expect(
      provisionSupabaseOAuthClient({
        orgId: null,
        label: "PlayaOS MCP",
        clientType: "mcp_personal",
        redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
        requiresShortSession: false,
        clientSecretRef: "secrets/mcp",
      }),
    ).rejects.toThrow("clientSecretRef is only valid");
    expect(mocks.mockFetch).not.toHaveBeenCalled();
  });

  it("surfaces Supabase OAuth Admin API failures", async () => {
    mocks.mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: async () => "OAuth Server is not enabled",
    });

    await expect(
      provisionSupabaseOAuthClient({
        orgId: "org-1",
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
      }),
    ).rejects.toThrow("Supabase OAuth client creation failed");
  });
});
