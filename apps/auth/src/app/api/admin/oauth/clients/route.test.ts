// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../../../lib/supabase/oauth-admin", () => ({
  provisionSupabaseOAuthClient: vi.fn(),
}));

const { provisionSupabaseOAuthClient } = await import("../../../../../lib/supabase/oauth-admin");
const { POST } = await import("./route");

function makeRequest(body: unknown, token = "admin-token") {
  return new Request("https://auth.playaos.app/api/admin/oauth/clients", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("POST /api/admin/oauth/clients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("AUTH_ADMIN_API_TOKEN", "admin-token");
    vi.mocked(provisionSupabaseOAuthClient).mockResolvedValue({
      client: {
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
    });
  });

  it("provisions a client for authorized server callers", async () => {
    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        requiresShortSession: false,
      }) as never,
    );

    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Pragma")).toBe("no-cache");
    expect(await res.json()).toEqual({
      client: {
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
    });
    expect(provisionSupabaseOAuthClient).toHaveBeenCalledWith({
      orgId: "00000000-0000-4000-8000-000000000001",
      label: "Camp site",
      clientType: "public",
      redirectUris: ["https://camp.example.com/callback"],
      requiresShortSession: false,
      clientSecretRef: undefined,
    });
  });

  it("rejects invalid bearer token", async () => {
    const res = await POST(makeRequest({ orgId: "00000000-0000-4000-8000-000000000001" }, "wrong") as never);

    expect(res.status).toBe(401);
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("rejects missing bearer token", async () => {
    const request = new Request("https://auth.playaos.app/api/admin/oauth/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId: "00000000-0000-4000-8000-000000000001" }),
    });

    const res = await POST(request as never);

    expect(res.status).toBe(401);
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("validates request shape", async () => {
    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "",
        clientType: "public",
        redirectUris: [],
      }) as never,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "invalid_request" });
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("rejects public clients with secret refs before provisioning", async () => {
    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
        clientSecretRef: "secrets/public-client",
      }) as never,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: "clientSecretRef is only valid for confidential OAuth clients",
    });
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("requires a secret ref for confidential clients before provisioning", async () => {
    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Server app",
        clientType: "confidential",
        redirectUris: ["https://camp.example.com/callback"],
      }) as never,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: "clientSecretRef is required for confidential OAuth clients",
    });
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("rejects an mcp_personal client sent with an orgId", async () => {
    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "PlayaOS MCP (personal)",
        clientType: "mcp_personal",
        redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      }) as never,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: "mcp_personal OAuth clients must be org-less (omit orgId)",
    });
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("provisions an org-less mcp_personal client (orgId omitted → null)", async () => {
    const res = await POST(
      makeRequest({
        label: "PlayaOS MCP (personal)",
        clientType: "mcp_personal",
        redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      }) as never,
    );

    expect(res.status).toBe(201);
    expect(provisionSupabaseOAuthClient).toHaveBeenCalledWith({
      orgId: null,
      label: "PlayaOS MCP (personal)",
      clientType: "mcp_personal",
      redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
      requiresShortSession: false,
      clientSecretRef: undefined,
    });
  });

  it("rejects an org-less public/confidential client before provisioning", async () => {
    const res = await POST(
      makeRequest({
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
      }) as never,
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: "orgId is required for public and confidential OAuth clients",
    });
    expect(provisionSupabaseOAuthClient).not.toHaveBeenCalled();
  });

  it("returns structured no-store errors when provisioning fails", async () => {
    vi.mocked(provisionSupabaseOAuthClient).mockRejectedValueOnce(new Error("supabase unavailable"));

    const res = await POST(
      makeRequest({
        orgId: "00000000-0000-4000-8000-000000000001",
        label: "Camp site",
        clientType: "public",
        redirectUris: ["https://camp.example.com/callback"],
      }) as never,
    );

    expect(res.status).toBe(502);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Pragma")).toBe("no-cache");
    expect(await res.json()).toEqual({ error: "provisioning_failed" });
  });
});
