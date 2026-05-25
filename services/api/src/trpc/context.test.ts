import type { Context } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { dbExecute, profileFindFirst, validateTokenMock } = vi.hoisted(() => ({
  dbExecute: vi.fn(),
  profileFindFirst: vi.fn(),
  validateTokenMock: vi.fn(),
}));

vi.mock("../lib/db.js", () => ({
  db: {
    execute: dbExecute,
    query: {
      profiles: {
        findFirst: profileFindFirst,
      },
    },
  },
}));

vi.mock("../middleware/auth.js", () => ({
  validateToken: validateTokenMock,
}));

import { UnauthenticatedError } from "../lib/errors.js";
import { createContext } from "./context.js";

const supabaseUserId = "11111111-1111-4111-8111-111111111111";
const jwtOrgId = "22222222-2222-4222-8222-222222222222";
const hostOrgId = "99999999-9999-4999-8999-999999999999";
const profileId = "33333333-3333-4333-8333-333333333333";

function honoContext(headers: Record<string, string>): Context {
  return {
    req: {
      header: (name: string) => headers[name.toLowerCase()],
    },
  } as Context;
}

function mockAuthUser(overrides: Partial<Awaited<ReturnType<typeof validateTokenMock>>> = {}) {
  validateTokenMock.mockResolvedValue({
    sub: supabaseUserId,
    email: "token@example.com",
    orgId: jwtOrgId,
    role: "admin",
    profileId,
    ...overrides,
  });
}

describe("createContext", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuthUser();
    profileFindFirst.mockResolvedValue({
      id: profileId,
      orgId: jwtOrgId,
      supabaseUserId,
      email: "db@example.com",
      role: "member",
    });
  });

  it("returns an unauthenticated context when the Authorization header is missing", async () => {
    const ctx = await createContext({} as never, honoContext({}));

    expect(ctx).toMatchObject({ user: null, orgId: null, profileId: null });
    expect(validateTokenMock).not.toHaveBeenCalled();
  });

  it("cross-checks profile, org, and Supabase user before authenticating", async () => {
    const ctx = await createContext({} as never, honoContext({ authorization: "Bearer token" }));

    expect(profileFindFirst).toHaveBeenCalledTimes(1);
    expect(ctx).toMatchObject({
      orgId: jwtOrgId,
      profileId,
      user: {
        sub: supabaseUserId,
        email: "db@example.com",
        role: "member",
        profileId,
      },
    });
  });

  it("rejects a token when the claimed profile does not belong to the resolved org and Supabase user", async () => {
    profileFindFirst.mockResolvedValue(undefined);

    const ctx = await createContext({} as never, honoContext({ authorization: "Bearer token" }));

    expect(ctx).toMatchObject({ user: null, orgId: null, profileId: null });
  });

  it("resolves x-org-host and prefers it over the token org claim", async () => {
    dbExecute.mockResolvedValue([{ id: hostOrgId, slug: "camp" }]);
    profileFindFirst.mockResolvedValue({
      id: profileId,
      orgId: hostOrgId,
      supabaseUserId,
      email: "host-org@example.com",
      role: "super_admin",
    });

    const ctx = await createContext(
      {} as never,
      honoContext({ authorization: "Bearer token", "x-org-host": "camp.playaos.app" }),
    );

    expect(dbExecute).toHaveBeenCalledTimes(1);
    expect(ctx).toMatchObject({
      orgId: hostOrgId,
      profileId,
      user: {
        email: "host-org@example.com",
        role: "super_admin",
      },
    });
  });

  it("rejects authenticated requests when x-org-host cannot be resolved", async () => {
    dbExecute.mockResolvedValue([]);

    const ctx = await createContext(
      {} as never,
      honoContext({ authorization: "Bearer token", "x-org-host": "unknown.playaos.app" }),
    );

    expect(ctx).toMatchObject({ user: null, orgId: null, profileId: null });
    expect(profileFindFirst).not.toHaveBeenCalled();
  });

  it("falls back to the token role when the profile role is null or invalid", async () => {
    profileFindFirst.mockResolvedValueOnce({
      id: profileId,
      orgId: jwtOrgId,
      supabaseUserId,
      email: "db@example.com",
      role: null,
    });

    const nullRoleCtx = await createContext({} as never, honoContext({ authorization: "Bearer token" }));

    profileFindFirst.mockResolvedValueOnce({
      id: profileId,
      orgId: jwtOrgId,
      supabaseUserId,
      email: "db@example.com",
      role: "owner",
    });
    const invalidRoleCtx = await createContext({} as never, honoContext({ authorization: "Bearer token" }));

    expect(nullRoleCtx).toMatchObject({
      user: {
        role: "admin",
      },
    });
    expect(invalidRoleCtx).toMatchObject({
      user: {
        role: "admin",
      },
    });
  });

  it("returns unauthenticated context for expected auth failures", async () => {
    validateTokenMock.mockRejectedValue(new UnauthenticatedError("bad token"));

    const ctx = await createContext({} as never, honoContext({ authorization: "Bearer token" }));

    expect(ctx).toMatchObject({ user: null, orgId: null, profileId: null });
  });

  it("rethrows unexpected profile lookup failures", async () => {
    profileFindFirst.mockRejectedValue(new Error("database unavailable"));

    await expect(createContext({} as never, honoContext({ authorization: "Bearer token" }))).rejects.toThrow(
      "database unavailable",
    );
  });
});
