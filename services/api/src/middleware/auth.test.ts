import { supabaseClaimsToOrgContext, verifySupabaseJwt } from "@playa-os/auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { validateToken } from "./auth.js";

vi.mock("@playa-os/auth", () => ({
  supabaseClaimsToOrgContext: vi.fn(),
  verifySupabaseJwt: vi.fn(),
}));

const verifySupabaseJwtMock = vi.mocked(verifySupabaseJwt);
const supabaseClaimsToOrgContextMock = vi.mocked(supabaseClaimsToOrgContext);

const supabaseUserId = "11111111-1111-4111-8111-111111111111";
const orgId = "22222222-2222-4222-8222-222222222222";
const profileId = "33333333-3333-4333-8333-333333333333";

describe("validateToken", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllEnvs();
  });

  it("maps verified Supabase org claims to the API auth user", async () => {
    const claims = {
      sub: supabaseUserId,
      aud: "authenticated",
      iss: "https://supabase.test/auth/v1",
      exp: 2_000_000_000,
      iat: 1_700_000_000,
      role: "authenticated",
      email: "member@example.com",
      org_id: orgId,
      profile_id: profileId,
      profile_role: "admin" as const,
      client_id: "client-1",
    };
    verifySupabaseJwtMock.mockResolvedValue({ ok: true, claims });
    supabaseClaimsToOrgContextMock.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId,
        orgId,
        profileId,
        role: "admin",
        email: "member@example.com",
        clientId: "client-1",
      },
    });

    await expect(validateToken("jwt")).resolves.toEqual({
      sub: supabaseUserId,
      email: "member@example.com",
      orgId,
      role: "admin",
      profileId,
    });
    expect(verifySupabaseJwtMock).toHaveBeenCalledWith("jwt");
    expect(supabaseClaimsToOrgContextMock).toHaveBeenCalledWith(claims);
  });

  it("rejects verified tokens without Supabase org context", async () => {
    verifySupabaseJwtMock.mockResolvedValue({
      ok: true,
      claims: {
        sub: supabaseUserId,
        aud: "authenticated",
        iss: "https://supabase.test/auth/v1",
        exp: 2_000_000_000,
        iat: 1_700_000_000,
        role: "authenticated",
      },
    });
    supabaseClaimsToOrgContextMock.mockReturnValue({ ok: false, reason: "missing_org_claims" });

    await expect(validateToken("jwt")).rejects.toThrow("missing_org_claims");
  });

  it("decodes Supabase profile_role locally when Supabase verifier config is missing outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    verifySupabaseJwtMock.mockResolvedValue({ ok: false, reason: "missing_config" });
    const payload = Buffer.from(
      JSON.stringify({
        sub: supabaseUserId,
        email: "member@example.com",
        org_id: orgId,
        profile_id: profileId,
        profile_role: "member",
      }),
      "utf8",
    ).toString("base64url");

    await expect(validateToken(`header.${payload}.signature`)).resolves.toEqual({
      sub: supabaseUserId,
      email: "member@example.com",
      orgId,
      role: "member",
      profileId,
    });
  });
});
