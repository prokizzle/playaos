import type { ApiKeyContext } from "@playa-os/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted above every other statement, so anything they
// reference must be hoisted too (CLAUDE.md: use vi.hoisted for these).
const { mockVerifySupabaseJwt, mockGetMemberProfile, mockIsOAuthClientBoundToOrg, mockIsAccountDeletionPending } =
  vi.hoisted(() => ({
    mockVerifySupabaseJwt: vi.fn(),
    mockGetMemberProfile: vi.fn(),
    mockIsOAuthClientBoundToOrg: vi.fn(),
    mockIsAccountDeletionPending: vi.fn(),
  }));
vi.mock("@playa-os/auth", () => ({ verifySupabaseJwt: mockVerifySupabaseJwt }));
vi.mock("@playa-os/db", () => ({
  getMemberProfileForSupabaseUser: mockGetMemberProfile,
  isOAuthClientBoundToOrg: mockIsOAuthClientBoundToOrg,
  isAccountDeletionPending: mockIsAccountDeletionPending,
}));

import { errorHandler } from "./error-handler";
import {
  canAccessMemberRow,
  getMember,
  MEMBER_TOKEN_HEADER,
  memberAuth,
  requireMember,
  resolveMemberTarget,
  scopeToMember,
} from "./member-auth";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const SUB = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";

const apiKeyCtx: ApiKeyContext = { orgId: ORG_ID, scopes: ["dues:read"], keyId: "key-1", rateLimitPerMinute: null };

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
  it("rejects a pending or completed deletion even with a valid JWT and active profile", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "member", status: "active" });
    mockIsAccountDeletionPending.mockResolvedValue(true);
    const res = await buildApp().request("/me", withToken("valid-session"));
    expect(res.status).toBe(403);
    expect(mockGetMemberProfile).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    mockVerifySupabaseJwt.mockReset();
    mockGetMemberProfile.mockReset();
    mockIsOAuthClientBoundToOrg.mockReset();
    mockIsAccountDeletionPending.mockReset().mockResolvedValue(false);
  });

  it("passes through with no member context when the header is absent", async () => {
    const res = await buildApp().request("/org");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ member: null });
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("verifies the member JWT at most once when memberAuth is stacked (PLA-1207)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({
      id: PROFILE_ID,
      role: "member",
      status: "active",
    });
    const app = new Hono();
    app.onError(errorHandler);
    app.use("*", async (c, next) => {
      c.set("apiKey", apiKeyCtx);
      await next();
    });
    app.use("*", memberAuth());
    app.use("*", memberAuth());
    app.use("*", memberAuth());
    app.get("/me", (c) => c.json(requireMember(c)));

    const res = await app.request("/me", withToken("good.jwt"));
    expect(res.status).toBe(200);
    expect(mockVerifySupabaseJwt).toHaveBeenCalledTimes(1);
    expect(mockGetMemberProfile).toHaveBeenCalledTimes(1);
  });

  it("403 when the member profile is inactive (PLA-1184)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({
      id: PROFILE_ID,
      role: "member",
      status: "inactive",
    });
    const res = await buildApp().request("/me", withToken("good.jwt"));
    expect(res.status).toBe(403);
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

  describe("OAuth client binding (PLA-1381)", () => {
    const CLIENT_ID = "waffles-admin-client";

    it("does not look up a client for a plain session token", async () => {
      mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
      mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "member", status: "active" });

      const res = await buildApp().request("/me", withToken("jwt"));

      expect(res.status).toBe(200);
      expect(mockIsOAuthClientBoundToOrg).not.toHaveBeenCalled();
    });

    it("accepts a token whose client is registered for the key's org", async () => {
      mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims({ client_id: CLIENT_ID }) });
      mockIsOAuthClientBoundToOrg.mockResolvedValue(true);
      mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "member", status: "active" });

      const res = await buildApp().request("/me", withToken("jwt"));

      expect(res.status).toBe(200);
      expect(mockIsOAuthClientBoundToOrg).toHaveBeenCalledWith(CLIENT_ID, ORG_ID);
    });

    it("returns 403 for a token from a client not registered for the key's org, before resolving a profile", async () => {
      mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims({ client_id: "rogue-dcr-client" }) });
      mockIsOAuthClientBoundToOrg.mockResolvedValue(false);

      const res = await buildApp().request("/org", withToken("jwt"));

      expect(res.status).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe("FORBIDDEN");
      expect(mockGetMemberProfile).not.toHaveBeenCalled();
    });

    it("returns 403 for a non-string client_id without a lookup", async () => {
      mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims({ client_id: 42 }) });

      const res = await buildApp().request("/org", withToken("jwt"));

      expect(res.status).toBe(403);
      expect(mockIsOAuthClientBoundToOrg).not.toHaveBeenCalled();
      expect(mockGetMemberProfile).not.toHaveBeenCalled();
    });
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

describe("scopeToMember / canAccessMemberRow (PLA-1195)", () => {
  const OTHER = "44444444-4444-4444-8444-444444444444";

  function scopedApp() {
    const app = buildApp();
    // Echo what a handler would use as its filter.
    app.get("/scope", (c) => c.json({ scoped: scopeToMember(c, c.req.query("id")) ?? null }));
    app.get("/row/:owner", (c) => c.json({ ok: canAccessMemberRow(requireMember(c), c.req.param("owner")) }));
    return app;
  }

  function primed(role: string) {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role, status: "active" });
  }

  it("throws 401 when no member token was presented", async () => {
    const res = await scopedApp().request("/scope");
    expect(res.status).toBe(401);
  });

  it("pins a non-admin to their own profile id, with or without a requested id", async () => {
    primed("member");
    expect(await (await scopedApp().request("/scope", withToken("jwt"))).json()).toEqual({ scoped: PROFILE_ID });
    expect(await (await scopedApp().request(`/scope?id=${PROFILE_ID}`, withToken("jwt"))).json()).toEqual({
      scoped: PROFILE_ID,
    });
  });

  it("returns 403 when a non-admin names someone else", async () => {
    primed("applicant");
    const res = await scopedApp().request(`/scope?id=${OTHER}`, withToken("jwt"));
    expect(res.status).toBe(403);
  });

  it.each(["admin", "super_admin"])("lets a %s name anyone, or nobody (whole camp)", async (role) => {
    primed(role);
    expect(await (await scopedApp().request(`/scope?id=${OTHER}`, withToken("jwt"))).json()).toEqual({ scoped: OTHER });
    expect(await (await scopedApp().request("/scope", withToken("jwt"))).json()).toEqual({ scoped: null });
  });

  it("403 when a non-active admin scopes camp-wide or to another member", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "admin", status: "registered" });
    expect((await scopedApp().request(`/scope?id=${OTHER}`, withToken("jwt"))).status).toBe(403);
    expect((await scopedApp().request("/scope", withToken("jwt"))).status).toBe(403);
  });

  it("lets a non-active admin scope to their own profile id", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "admin", status: "registered" });
    expect(await (await scopedApp().request(`/scope?id=${PROFILE_ID}`, withToken("jwt"))).json()).toEqual({
      scoped: PROFILE_ID,
    });
  });

  it("canAccessMemberRow: own row only for members, every row for admins", async () => {
    primed("member");
    expect(await (await scopedApp().request(`/row/${PROFILE_ID}`, withToken("jwt"))).json()).toEqual({ ok: true });
    expect(await (await scopedApp().request(`/row/${OTHER}`, withToken("jwt"))).json()).toEqual({ ok: false });
    primed("admin");
    expect(await (await scopedApp().request(`/row/${OTHER}`, withToken("jwt"))).json()).toEqual({ ok: true });
  });

  it("canAccessMemberRow: non-active admin may read own row only", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "admin", status: "pending" });
    expect(await (await scopedApp().request(`/row/${PROFILE_ID}`, withToken("jwt"))).json()).toEqual({ ok: true });
    expect(await (await scopedApp().request(`/row/${OTHER}`, withToken("jwt"))).json()).toEqual({ ok: false });
  });
});

describe("resolveMemberTarget (PLA-1195)", () => {
  const OTHER = "44444444-4444-4444-8444-444444444444";

  function targetApp() {
    const app = buildApp();
    app.get("/target", (c) => c.json({ target: resolveMemberTarget(c, c.req.query("id")) }));
    return app;
  }

  function primed(role: string) {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role, status: "active" });
  }

  it('resolves "me" to the acting member for any role', async () => {
    primed("member");
    expect(await (await targetApp().request("/target?id=me", withToken("jwt"))).json()).toEqual({ target: PROFILE_ID });
    primed("admin");
    expect(await (await targetApp().request("/target?id=me", withToken("jwt"))).json()).toEqual({ target: PROFILE_ID });
  });

  it("defaults an omitted id to the acting member for a non-admin", async () => {
    primed("applicant");
    expect(await (await targetApp().request("/target", withToken("jwt"))).json()).toEqual({ target: PROFILE_ID });
  });

  it("returns 400 when an admin omits the id — there is no whole-camp target", async () => {
    primed("admin");
    const res = await targetApp().request("/target", withToken("jwt"));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("VALIDATION");
  });

  it("returns 403 when a non-admin names someone else, and honours an admin's id", async () => {
    primed("member");
    expect((await targetApp().request(`/target?id=${OTHER}`, withToken("jwt"))).status).toBe(403);
    primed("super_admin");
    expect(await (await targetApp().request(`/target?id=${OTHER}`, withToken("jwt"))).json()).toEqual({
      target: OTHER,
    });
  });

  it("returns 403 when a non-active admin names someone else but allows self", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
    mockGetMemberProfile.mockResolvedValue({ id: PROFILE_ID, role: "admin", status: "registered" });
    expect((await targetApp().request(`/target?id=${OTHER}`, withToken("jwt"))).status).toBe(403);
    expect(await (await targetApp().request("/target?id=me", withToken("jwt"))).json()).toEqual({
      target: PROFILE_ID,
    });
  });

  it("returns 401 without a member token", async () => {
    expect((await targetApp().request("/target?id=me")).status).toBe(401);
  });
});
