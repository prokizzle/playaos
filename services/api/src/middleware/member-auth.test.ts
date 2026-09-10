import type { ApiKeyContext } from "@playa-os/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted above every other statement, so anything they
// reference must be hoisted too (CLAUDE.md: use vi.hoisted for these).
const { mockVerifySupabaseJwt, mockGetMemberProfile } = vi.hoisted(() => ({
  mockVerifySupabaseJwt: vi.fn(),
  mockGetMemberProfile: vi.fn(),
}));
vi.mock("@playa-os/auth", () => ({ verifySupabaseJwt: mockVerifySupabaseJwt }));
vi.mock("@playa-os/db", () => ({ getMemberProfileForSupabaseUser: mockGetMemberProfile }));

import { errorHandler } from "./error-handler";
import { getMember, MEMBER_TOKEN_HEADER, memberAuth, requireMember } from "./member-auth";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const SUB = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";

const apiKeyCtx: ApiKeyContext = { orgId: ORG_ID, scopes: ["dues:read"], keyId: "key-1", plan: "free" };

function buildApp({ withApiKey = true }: { withApiKey?: boolean } = {}) {
  const app = new Hono();
  app.onError(errorHandler);
  if (withApiKey) {
    // Stand in for apiKeyAuth: memberAuth reads the org from this context.
    app.use("*", async (c, next) => {
      c.set("apiKey", apiKeyCtx);
      await next();
    });
  }
  app.use("*", memberAuth());
  // Org-level endpoint: member context is optional.
  app.get("/org", (c) => c.json({ member: getMember(c) }));
  // Member-scoped endpoint: fail closed without a member token.
  app.get("/me", (c) => c.json(requireMember(c)));
  return app;
}

const withToken = (token: string) => ({ headers: { [MEMBER_TOKEN_HEADER]: token } });

function validClaims(overrides: Record<string, unknown> = {}) {
  return {
    sub: SUB,
    aud: "authenticated",
    iss: "https://supabase.test/auth/v1",
    exp: 2_000_000_000,
    iat: 1_700_000_000,
    role: "authenticated",
    email: "member@example.com",
    ...overrides,
  };
}

describe("memberAuth", () => {
  beforeEach(() => {
    mockVerifySupabaseJwt.mockReset();
    mockGetMemberProfile.mockReset();
  });

  it("passes through with no member context when the header is absent", async () => {
    const res = await buildApp().request("/org");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ member: null });
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("treats a whitespace-only header as absent", async () => {
    const res = await buildApp().request("/org", withToken("   "));
    expect(res.status).toBe(200);
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("resolves the member by (orgId from the key, sub from the token)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "member", status: "active" });

    const res = await buildApp().request("/me", withToken("jwt"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      profileId: PROFILE_ID,
      supabaseUserId: SUB,
      role: "member",
      status: "active",
      email: "member@example.com",
    });
    expect(mockVerifySupabaseJwt).toHaveBeenCalledWith("jwt");
    expect(mockGetMemberProfile).toHaveBeenCalledWith(SUB, ORG_ID);
  });

  it("returns 403 when the token is valid but the user has no profile in the key's org", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue(null);

    const res = await buildApp().request("/me", withToken("jwt"));

    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("FORBIDDEN");
  });

  it("returns 403 when the profile exists but has no role (fails closed rather than scoping to a roleless row)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: null, status: "active" });

    const res = await buildApp().request("/me", withToken("jwt"));

    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe("FORBIDDEN");
  });

  it("returns 401 for a token that fails verification, without touching the database", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "expired" });

    const res = await buildApp().request("/org", withToken("bad"));

    // A presented-but-bad token must not silently downgrade to an org-level call.
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe("AUTH_REQUIRED");
    expect(mockGetMemberProfile).not.toHaveBeenCalled();
  });

  it("returns 401 for a verified token whose subject is not a UUID, without touching the database", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims({ sub: "not-a-uuid" }) });

    const res = await buildApp().request("/org", withToken("jwt"));

    expect(res.status).toBe(401);
    expect(mockGetMemberProfile).not.toHaveBeenCalled();
  });

  it("returns 401 when a member token is presented but no API key context exists (ordering guard)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });

    const res = await buildApp({ withApiKey: false }).request("/org", withToken("jwt"));

    expect(res.status).toBe(401);
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });
});

describe("requireMember", () => {
  it("throws 401 AUTH_REQUIRED naming the header when no member token was presented", async () => {
    const res = await buildApp().request("/me");
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe("AUTH_REQUIRED");
    expect(body.error).toContain(MEMBER_TOKEN_HEADER);
  });
});
