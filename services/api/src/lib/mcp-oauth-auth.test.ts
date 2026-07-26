import type { SupabaseJwtClaims } from "@playa-os/auth";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bindMcpOAuthToken, mcpAuthServerIssuer } from "./mcp-oauth-auth";

function claims(overrides: Partial<SupabaseJwtClaims> = {}): SupabaseJwtClaims {
  return {
    sub: "11111111-1111-4111-8111-111111111111",
    aud: "authenticated",
    iss: "https://project.supabase.co/auth/v1",
    exp: 9999999999,
    iat: 1000000000,
    role: "authenticated",
    email: "gifter@example.com",
    client_id: "some-oauth-client",
    ...overrides,
  };
}

describe("bindMcpOAuthToken", () => {
  it("accepts a token carrying a client_id and grants write scope", () => {
    const info = bindMcpOAuthToken("jwt-token", claims({ client_id: "chatgpt-dcr-client" }));
    expect(info).toEqual({
      token: "jwt-token",
      clientId: "chatgpt-dcr-client",
      scopes: ["public:write"],
      extra: { supabaseUserId: "11111111-1111-4111-8111-111111111111", email: "gifter@example.com" },
    });
  });

  it("accepts a token from any OAuth client (DCR client_ids are dynamic)", () => {
    expect(bindMcpOAuthToken("jwt", claims({ client_id: "another-client" }))?.clientId).toBe("another-client");
  });

  it("rejects a Supabase session token (no client_id)", () => {
    expect(bindMcpOAuthToken("jwt", claims({ client_id: undefined }))).toBeUndefined();
  });

  it("rejects a token with an empty client_id", () => {
    expect(bindMcpOAuthToken("jwt", claims({ client_id: "" }))).toBeUndefined();
  });

  it("rejects a token with no subject", () => {
    expect(bindMcpOAuthToken("jwt", claims({ sub: "" }))).toBeUndefined();
  });

  it("rejects whitespace-only client_id or sub", () => {
    expect(bindMcpOAuthToken("jwt", claims({ client_id: "   " }))).toBeUndefined();
    expect(bindMcpOAuthToken("jwt", claims({ sub: "  " }))).toBeUndefined();
  });

  it("omits email when the claim is absent", () => {
    const info = bindMcpOAuthToken("jwt", claims({ email: undefined }));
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
