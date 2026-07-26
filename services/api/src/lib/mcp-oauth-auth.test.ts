import type { SupabaseJwtClaims } from "@playa-os/auth";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bindMcpPersonalToken, mcpAuthServerIssuer, mcpPersonalClientId } from "./mcp-oauth-auth";

const EXPECTED_CLIENT = "mcp-personal-client-1";

function claims(overrides: Partial<SupabaseJwtClaims> = {}): SupabaseJwtClaims {
  return {
    sub: "11111111-1111-4111-8111-111111111111",
    aud: "authenticated",
    iss: "https://project.supabase.co/auth/v1",
    exp: 9999999999,
    iat: 1000000000,
    role: "authenticated",
    email: "gifter@example.com",
    client_id: EXPECTED_CLIENT,
    ...overrides,
  };
}

describe("bindMcpPersonalToken", () => {
  it("accepts a token minted for the org-less mcp_personal client and grants write scope", () => {
    const info = bindMcpPersonalToken("jwt-token", claims(), EXPECTED_CLIENT);
    expect(info).toEqual({
      token: "jwt-token",
      clientId: EXPECTED_CLIENT,
      scopes: ["public:write"],
      extra: { supabaseUserId: "11111111-1111-4111-8111-111111111111", email: "gifter@example.com" },
    });
  });

  it("rejects a Supabase session token (no client_id) — audience binding", () => {
    expect(bindMcpPersonalToken("jwt", claims({ client_id: undefined }), EXPECTED_CLIENT)).toBeUndefined();
  });

  it("rejects a token from a different OAuth client — audience binding", () => {
    expect(bindMcpPersonalToken("jwt", claims({ client_id: "some-camp-client" }), EXPECTED_CLIENT)).toBeUndefined();
  });

  it("rejects a token with no subject", () => {
    expect(bindMcpPersonalToken("jwt", claims({ sub: "" }), EXPECTED_CLIENT)).toBeUndefined();
  });

  it("omits email when the claim is absent", () => {
    const info = bindMcpPersonalToken("jwt", claims({ email: undefined }), EXPECTED_CLIENT);
    expect(info?.extra).toEqual({ supabaseUserId: "11111111-1111-4111-8111-111111111111", email: undefined });
  });
});

describe("mcpAuthServerIssuer", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("derives the Supabase /auth/v1 issuer from NEXT_PUBLIC_SUPABASE_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_URL", "");
    expect(mcpAuthServerIssuer()).toBe("https://project.supabase.co/auth/v1");
  });

  it("strips a trailing slash before appending /auth/v1", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co/");
    vi.stubEnv("SUPABASE_URL", "");
    expect(mcpAuthServerIssuer()).toBe("https://project.supabase.co/auth/v1");
  });

  it("returns undefined when no Supabase URL is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_URL", "");
    expect(mcpAuthServerIssuer()).toBeUndefined();
  });
});

describe("mcpPersonalClientId", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the configured client id, trimmed", () => {
    vi.stubEnv("MCP_PERSONAL_CLIENT_ID", "  mcp-personal-client-1  ");
    expect(mcpPersonalClientId()).toBe("mcp-personal-client-1");
  });

  it("returns undefined when unset", () => {
    vi.stubEnv("MCP_PERSONAL_CLIENT_ID", "");
    expect(mcpPersonalClientId()).toBeUndefined();
  });
});
