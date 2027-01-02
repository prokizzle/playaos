import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockIsAccountDeletionPending,
  mockHeaders,
  mockResolveOrgFromHost,
  mockProfilesFindFirst,
  mockOrgAbilitiesFindMany,
  mockBuildOrgAbility,
  mockIsPlainFeaturesObject,
  mockVerifySupabaseJwt,
  mockSupabaseClaimsToOrgContext,
} = vi.hoisted(() => {
  return {
    mockIsAccountDeletionPending: vi.fn(),
    mockHeaders: vi.fn(),
    mockResolveOrgFromHost: vi.fn(),
    mockProfilesFindFirst: vi.fn(),
    mockOrgAbilitiesFindMany: vi.fn().mockResolvedValue([]),
    mockBuildOrgAbility: vi.fn().mockReturnValue({ rules: [] }),
    mockIsPlainFeaturesObject: vi.fn().mockReturnValue(false),
    mockVerifySupabaseJwt: vi.fn(),
    mockSupabaseClaimsToOrgContext: vi.fn(),
  };
});

vi.mock("@playa-os/auth", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/auth")>("@playa-os/auth");
  return {
    ...actual,
    verifySupabaseJwt: (...args: unknown[]) => mockVerifySupabaseJwt(...args),
    supabaseClaimsToOrgContext: (...args: unknown[]) => mockSupabaseClaimsToOrgContext(...args),
  };
});

vi.mock("next/headers", () => ({ headers: () => mockHeaders() }));

vi.mock("./org-context", () => ({
  resolveOrgFromHost: (...args: unknown[]) => mockResolveOrgFromHost(...args),
}));

vi.mock("@playa-os/db", () => ({ isAccountDeletionPending: mockIsAccountDeletionPending }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: mockProfilesFindFirst },
      orgAbilities: { findMany: mockOrgAbilitiesFindMany },
    },
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@playa-os/casl", () => ({
  buildOrgAbility: (...args: unknown[]) => mockBuildOrgAbility(...args),
  isPlainFeaturesObject: (...args: unknown[]) => mockIsPlainFeaturesObject(...args),
}));

import { AuthError } from "@playa-os/portal-infra/errors/errors";

import { requirePortalAuth } from "./portal";

const ORG = {
  id: "org-1",
  slug: "waffles",
  name: "Waffles",
  features: null,
};

function jwtWithIssuer(issuer: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "ES256", typ: "JWT" })}.${encode({ iss: issuer })}.signature`;
}

beforeEach(() => {
  mockIsAccountDeletionPending.mockReset().mockResolvedValue(false);
  mockHeaders.mockReset();
  mockResolveOrgFromHost.mockReset();
  mockProfilesFindFirst.mockReset();
  mockOrgAbilitiesFindMany.mockReset();
  mockBuildOrgAbility.mockReset();
  mockIsPlainFeaturesObject.mockReset();
  mockVerifySupabaseJwt.mockReset();
  mockSupabaseClaimsToOrgContext.mockReset();
  mockOrgAbilitiesFindMany.mockResolvedValue([]);
  mockBuildOrgAbility.mockReturnValue({ rules: [] });
  mockIsPlainFeaturesObject.mockReturnValue(false);
  mockVerifySupabaseJwt.mockImplementation(async (token: string) =>
    token.startsWith("fwd:")
      ? { ok: true, claims: { sub: token.slice(4) } }
      : { ok: false, reason: "invalid_signature" },
  );
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("requirePortalAuth", () => {
  describe("forged identity headers (PORTAL-01)", () => {
    const USER_ID = "00000000-0000-4000-8000-000000000001";

    it("rejects forwarded identity headers that carry no token", async () => {
      mockHeaders.mockResolvedValue(
        new Headers({
          "x-org-host": "waffles.playaos.app",
          "x-playaos-auth-provider": "supabase",
          "x-playaos-supabase-user-id": USER_ID,
        }),
      );
      mockResolveOrgFromHost.mockResolvedValue(ORG);

      await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
      expect(mockProfilesFindFirst).not.toHaveBeenCalled();
    });

    it("rejects forwarded identity headers whose token fails verification", async () => {
      mockHeaders.mockResolvedValue(
        new Headers({
          "x-org-host": "waffles.playaos.app",
          "x-playaos-auth-provider": "supabase",
          "x-playaos-supabase-user-id": USER_ID,
          "x-playaos-supabase-token": "forged",
        }),
      );
      mockResolveOrgFromHost.mockResolvedValue(ORG);

      await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
      expect(mockProfilesFindFirst).not.toHaveBeenCalled();
    });

    it("rejects a valid token whose subject differs from the forwarded user id", async () => {
      mockHeaders.mockResolvedValue(
        new Headers({
          "x-org-host": "waffles.playaos.app",
          "x-playaos-auth-provider": "supabase",
          "x-playaos-supabase-user-id": USER_ID,
          "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-0000000000aa",
        }),
      );
      mockResolveOrgFromHost.mockResolvedValue(ORG);

      await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
      expect(mockProfilesFindFirst).not.toHaveBeenCalled();
    });
  });
  it("rejects a pending global deletion even before its active profile has been scrubbed", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockIsAccountDeletionPending.mockResolvedValue(true);
    await expect(requirePortalAuth()).rejects.toThrow("Account deletion is pending or completed");
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  describe("when the account deletion guard loses its database connection", () => {
    const stall = new Error("Failed query", {
      cause: Object.assign(new Error("write CONNECTION_STALLED"), { code: "CONNECTION_STALLED" }),
    });

    beforeEach(() => {
      mockHeaders.mockResolvedValue(
        new Headers({
          "x-org-host": "waffles.playaos.app",
          "x-playaos-auth-provider": "supabase",
          "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
          "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
        }),
      );
      mockResolveOrgFromHost.mockResolvedValue(ORG);
      mockProfilesFindFirst.mockResolvedValue({ id: "profile-1", status: "active", role: "member" });
    });

    it("checks again and continues", async () => {
      mockIsAccountDeletionPending.mockRejectedValueOnce(stall);
      await expect(requirePortalAuth()).resolves.toMatchObject({ profileId: "profile-1" });
      expect(mockIsAccountDeletionPending).toHaveBeenCalledTimes(2);
    });

    it("still rejects an account whose deletion the second check finds", async () => {
      mockIsAccountDeletionPending.mockRejectedValueOnce(stall).mockResolvedValueOnce(true);
      await expect(requirePortalAuth()).rejects.toThrow("Account deletion is pending or completed");
    });

    it("fails closed when the second check fails too", async () => {
      mockIsAccountDeletionPending.mockRejectedValue(stall);
      await expect(requirePortalAuth()).rejects.toBe(stall);
      expect(mockIsAccountDeletionPending).toHaveBeenCalledTimes(2);
      expect(mockProfilesFindFirst).not.toHaveBeenCalled();
    });
  });
  it("throws AuthError when no Supabase auth context is available", async () => {
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when x-org-host header is missing", async () => {
    mockHeaders.mockResolvedValue(new Headers());
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("throws AuthError when org cannot be resolved from host", async () => {
    mockHeaders.mockResolvedValue(new Headers({ "x-org-host": "unknown.example.com" }));
    mockResolveOrgFromHost.mockResolvedValue(null);
    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("resolves org + profile from verified Supabase claims", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
        org_id: "org-1",
        profile_id: "profile-1",
        profile_role: "member",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "org-1",
        profileId: "profile-1",
        role: "member",
        email: "test@example.com",
        clientId: "oauth-client-1",
      },
    });
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.supabaseUserId).toBe("00000000-0000-4000-8000-000000000001");
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
  });

  function bearerHeaders() {
    return new Headers({
      "x-org-host": "waffles.playaos.app",
      authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
    });
  }
  const baseClaims = {
    sub: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    iss: "https://project.supabase.co/auth/v1",
    exp: 1,
    iat: 1,
    role: "authenticated",
  };

  it("rejects a Bearer token from an OAuth client carrying no org claims (confused-deputy guard, ADR-058)", async () => {
    mockHeaders.mockResolvedValue(bearerHeaders());
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: { ...baseClaims, client_id: "rogue-dcr-client" } });
    mockSupabaseClaimsToOrgContext.mockReturnValue({ ok: false, reason: "missing_org_claims" });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a Bearer token with a present-but-empty client_id (fail closed)", async () => {
    mockHeaders.mockResolvedValue(bearerHeaders());
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: { ...baseClaims, client_id: "  " } });
    mockSupabaseClaimsToOrgContext.mockReturnValue({ ok: false, reason: "missing_org_claims" });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a Bearer token whose org claim does not match the host org", async () => {
    mockHeaders.mockResolvedValue(bearerHeaders());
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: { ...baseClaims, client_id: "camp-a-client", org_id: "org-2", profile_id: "p", profile_role: "member" },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: baseClaims.sub,
        orgId: "org-2",
        profileId: "p",
        role: "member",
        email: null,
        clientId: "camp-a-client",
      },
    });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("accepts a bare session Bearer token (no client_id), org from host (PLA-647 preserved)", async () => {
    mockHeaders.mockResolvedValue(bearerHeaders());
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: { ...baseClaims } });
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: baseClaims.sub,
    });

    const result = await requirePortalAuth();
    expect(result.orgId).toBe("org-1");
    expect(mockSupabaseClaimsToOrgContext).not.toHaveBeenCalled();
  });

  it("accepts a Bearer token from an org-scoped OAuth client when its org matches the host", async () => {
    mockHeaders.mockResolvedValue(bearerHeaders());
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        ...baseClaims,
        client_id: "camp-client",
        org_id: "org-1",
        profile_id: "profile-1",
        profile_role: "member",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: baseClaims.sub,
        orgId: "org-1",
        profileId: "profile-1",
        role: "member",
        email: "t@x.com",
        clientId: "camp-client",
      },
    });
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: baseClaims.sub,
    });

    const result = await requirePortalAuth();
    expect(result.orgId).toBe("org-1");
  });

  it("resolves org + profile from verified Supabase middleware headers", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-org-id": "org-1",
        "x-playaos-profile-id": "profile-1",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.supabaseUserId).toBe("00000000-0000-4000-8000-000000000001");
  });

  it("rejects forwarded headers from an OAuth client with no org claim (PLA-964 middleware bypass)", async () => {
    // The middleware verifies the JWT and forwards headers, short-circuiting the bearer branch —
    // so the ADR-058 guard must also run here or a DCR-client token acts as a portal session.
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-client-id": "rogue-dcr-client",
        // no x-playaos-org-id: an org-less connector token
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("rejects forwarded headers whose org claim does not match the host org (cross-org replay)", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-client-id": "camp-a-client",
        "x-playaos-org-id": "org-2",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });

  it("rejects forwarded headers with a present-but-empty client id (fail closed)", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-client-id": "",
        "x-playaos-org-id": "org-1",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("accepts forwarded headers from an OAuth client scoped to this host's org", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-client-id": "camp-client",
        "x-playaos-org-id": "org-1",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
  });

  it("rejects incomplete Supabase middleware headers without falling back to another provider", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-org-id": "org-1",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("rejects Supabase claims for a different org host", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
      },
    });
    mockSupabaseClaimsToOrgContext.mockReturnValue({
      ok: true,
      context: {
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
        orgId: "other-org",
        profileId: "profile-1",
        role: "member",
        email: null,
        clientId: "oauth-client-1",
      },
    });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("resolves profile from host + supabaseUserId when the session carries no org claims (PLA-647)", async () => {
    // Direct (session-mode) logins have no org_id/profile_id claims. Middleware
    // forwards only the verified supabaseUserId; org comes from the host. This is
    // the path whose absence caused the redirect loop.
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(result.supabaseUserId).toBe("00000000-0000-4000-8000-000000000001");
  });

  it("throws AuthError when a verified session has no profile in the host's org (no loop)", async () => {
    // Signed-in user with no profile in this camp → AuthError, not a redirect loop.
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000099",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000099",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce(undefined);

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("retries once when the profile lookup hits a transient database connection failure", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst
      .mockRejectedValueOnce(new Error("Failed to connect to database: {:error, :db_connection_closed_in_auth}"))
      .mockResolvedValueOnce({
        status: "active",
        id: "profile-1",
        email: "test@example.com",
        role: "member",
        supabaseUserId: "00000000-0000-4000-8000-000000000001",
      });

    const result = await requirePortalAuth();

    expect(result.profileId).toBe("profile-1");
    expect(mockProfilesFindFirst).toHaveBeenCalledTimes(2);
  });

  it("rejects an inactive membership after Apple revocation (PLA-1184)", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "inactive",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
  });

  it("retries once when the org ability lookup hits a transient database connection failure", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        "x-playaos-auth-provider": "supabase",
        "x-playaos-supabase-user-id": "00000000-0000-4000-8000-000000000001",
        "x-playaos-supabase-token": "fwd:00000000-0000-4000-8000-000000000001",
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });
    mockOrgAbilitiesFindMany
      .mockRejectedValueOnce(new Error("Failed to connect to database: {:error, :db_connection_closed_in_auth}"))
      .mockResolvedValueOnce([]);

    const result = await requirePortalAuth();

    expect(result.profileId).toBe("profile-1");
    expect(mockOrgAbilitiesFindMany).toHaveBeenCalledTimes(2);
  });

  it("resolves a session-mode bearer token (no org claims) by supabaseUserId + host", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({
      ok: true,
      claims: {
        sub: "00000000-0000-4000-8000-000000000001",
        aud: "authenticated",
        iss: "https://project.supabase.co/auth/v1",
        exp: 1,
        iat: 1,
        role: "authenticated",
      },
    });
    mockProfilesFindFirst.mockResolvedValueOnce({
      status: "active",
      id: "profile-1",
      email: "test@example.com",
      role: "member",
      supabaseUserId: "00000000-0000-4000-8000-000000000001",
    });

    const result = await requirePortalAuth();

    expect(result.orgId).toBe("org-1");
    expect(result.profileId).toBe("profile-1");
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid Supabase bearer tokens without falling back to another provider", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({
        "x-org-host": "waffles.playaos.app",
        authorization: `Bearer ${jwtWithIssuer("https://project.supabase.co/auth/v1")}`,
      }),
    );
    mockResolveOrgFromHost.mockResolvedValue(ORG);
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "expired" });

    await expect(requirePortalAuth()).rejects.toBeInstanceOf(AuthError);
    expect(mockProfilesFindFirst).not.toHaveBeenCalled();
  });
});
