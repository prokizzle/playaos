// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mockGetSupabaseUser: vi.fn(),
  mockFindOrg: vi.fn(),
  mockFindClient: vi.fn(),
  mockFindProfile: vi.fn(),
  mockIssueExchangeCode: vi.fn(),
  mockIsRegisteredRedirectUri: vi.fn(),
  mockNormalizeOAuthReturnTo: vi.fn(),
}));

vi.mock("../../../../lib/supabase/server", () => ({
  getSupabaseUser: mocks.mockGetSupabaseUser,
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: mocks.mockFindOrg },
      oauthClients: { findFirst: mocks.mockFindClient },
      profiles: { findFirst: mocks.mockFindProfile },
    },
  },
  oauthClients: { clientId: "clientId", supabaseClientId: "supabaseClientId" },
  organizations: { slug: "slug" },
  profiles: { orgId: "orgId", supabaseUserId: "supabaseUserId" },
}));

vi.mock("drizzle-orm", () => ({
  and: (...args: unknown[]) => ({ _and: args }),
  eq: (a: unknown, b: unknown) => ({ _eq: [a, b] }),
  or: (...args: unknown[]) => ({ _or: args }),
}));

vi.mock("../../../../lib/exchange", () => ({
  issueExchangeCode: mocks.mockIssueExchangeCode,
}));

vi.mock("../../../../lib/oauth-redirect-uri", () => ({
  isRegisteredRedirectUri: mocks.mockIsRegisteredRedirectUri,
  normalizeOAuthReturnTo: mocks.mockNormalizeOAuthReturnTo,
}));

import { completeLogin } from "./actions";

describe("completeLogin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockGetSupabaseUser.mockResolvedValue({ id: "supabase-user-1" });
    mocks.mockFindOrg.mockResolvedValue({ id: "org-1" });
    mocks.mockFindClient.mockResolvedValue({
      clientId: "client-1",
      orgId: "org-1",
      redirectUris: ["https://sdk.example/callback"],
      revokedAt: null,
    });
    mocks.mockFindProfile.mockResolvedValue({ id: "profile-1" });
    mocks.mockNormalizeOAuthReturnTo.mockReturnValue("https://sdk.example/callback");
    mocks.mockIsRegisteredRedirectUri.mockReturnValue(true);
    mocks.mockIssueExchangeCode.mockResolvedValue("exchange-code-1");
  });

  it("accepts Supabase OAuth client ids and stores the canonical client id", async () => {
    mocks.mockFindClient.mockResolvedValueOnce({
      clientId: "legacy-client-1",
      orgId: "org-1",
      redirectUris: ["https://sdk.example/callback"],
      revokedAt: null,
    });

    const result = await completeLogin({
      slug: "camp-one",
      returnTo: "https://sdk.example/callback",
      state: null,
      codeChallenge: "challenge-1",
      clientId: "supabase-client-1",
    });

    expect(result).toEqual({ ok: true, redirectTo: "https://sdk.example/callback?code=exchange-code-1" });
    expect(mocks.mockFindClient).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          _or: [{ _eq: ["clientId", "supabase-client-1"] }, { _eq: ["supabaseClientId", "supabase-client-1"] }],
        },
      }),
    );
    expect(mocks.mockIssueExchangeCode).toHaveBeenCalledWith(expect.objectContaining({ clientId: "legacy-client-1" }));
  });

  it("issues an OAuth exchange code for the signed-in Supabase user profile", async () => {
    const result = await completeLogin({
      slug: "camp-one",
      returnTo: "https://sdk.example/callback",
      state: "state-1",
      codeChallenge: "challenge-1",
      clientId: "client-1",
    });

    expect(result).toEqual({
      ok: true,
      redirectTo: "https://sdk.example/callback?code=exchange-code-1&state=state-1",
    });
    expect(mocks.mockFindProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          _and: [{ _eq: ["supabaseUserId", "supabase-user-1"] }, { _eq: ["orgId", "org-1"] }],
        },
      }),
    );
    expect(mocks.mockIssueExchangeCode).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "profile-1",
      clientId: "client-1",
      codeChallenge: "challenge-1",
      returnTo: "https://sdk.example/callback",
    });
  });

  it("returns not_signed_in when Supabase has no authenticated user", async () => {
    mocks.mockGetSupabaseUser.mockResolvedValue(null);

    const result = await completeLogin({
      slug: "camp-one",
      returnTo: "https://sdk.example/callback",
      state: null,
      codeChallenge: "challenge-1",
      clientId: "client-1",
    });

    expect(result).toEqual({ ok: false, error: "not_signed_in" });
    expect(mocks.mockFindOrg).not.toHaveBeenCalled();
  });
});
