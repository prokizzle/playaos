import type { ApiKeyContext } from "@playa-os/db";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockVerifySupabaseJwt, mockGetMemberProfile } = vi.hoisted(() => ({
  mockVerifySupabaseJwt: vi.fn(),
  mockGetMemberProfile: vi.fn(),
}));
vi.mock("@playa-os/auth", () => ({ verifySupabaseJwt: mockVerifySupabaseJwt }));
vi.mock("@playa-os/db", () => ({
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: mockGetMemberProfile,
}));

import { errorHandler } from "./error-handler";
import { MEMBER_TOKEN_HEADER, memberAuth } from "./member-auth";
import { requireAdminMember } from "./require-admin-member";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const SUB = "11111111-1111-4111-8111-111111111111";
const PROFILE_ID = "33333333-3333-4333-8333-333333333333";

const apiKeyCtx: ApiKeyContext = { orgId: ORG_ID, scopes: ["dues:read"], keyId: "key-1", rateLimitPerMinute: null };

function buildApp() {
  const app = new Hono();
  app.onError(errorHandler);
  app.use("*", async (c, next) => {
    c.set("apiKey", apiKeyCtx);
    await next();
  });
  app.use("*", memberAuth());
  app.get("/admin-action", (c) => c.json(requireAdminMember(c)));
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
    email: "admin@example.com",
    ...overrides,
  };
}

function primeMember(role: string, status: string) {
  mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: validClaims() });
  mockGetMemberProfile.mockResolvedValue({
    id: PROFILE_ID,
    role,
    status,
    email: "admin@example.com",
  });
}

describe("requireAdminMember", () => {
  beforeEach(() => {
    mockVerifySupabaseJwt.mockReset();
    mockGetMemberProfile.mockReset();
  });

  it("401s when no member token was presented", async () => {
    const res = await buildApp().request("/admin-action");
    expect(res.status).toBe(401);
  });

  it.each(["admin", "super_admin"])("returns the member context for an active %s", async (role) => {
    primeMember(role, "active");

    const res = await buildApp().request("/admin-action", withToken("member-jwt"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      profileId: PROFILE_ID,
      supabaseUserId: SUB,
      role,
      status: "active",
      email: "admin@example.com",
    });
  });

  it("403s when the acting member is not an admin role", async () => {
    primeMember("member", "active");

    const res = await buildApp().request("/admin-action", withToken("member-jwt"));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: "Admin role required" });
  });

  it.each(["registered", "pending"])(
    "403s at requireAdminMember when an %s admin tries an elevated write route",
    async (status) => {
      primeMember("admin", status);

      const res = await buildApp().request("/admin-action", withToken("member-jwt"));
      expect(res.status).toBe(403);
      await expect(res.json()).resolves.toMatchObject({ error: "Admin profile is not active" });
    },
  );

  it.each(["inactive", "rejected"])("403s earlier in memberAuth when an %s admin presents a token", async (status) => {
    primeMember("admin", status);

    const res = await buildApp().request("/admin-action", withToken("member-jwt"));
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: "This membership is no longer active" });
  });
});
