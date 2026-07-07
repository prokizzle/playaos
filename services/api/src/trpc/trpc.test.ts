import { beforeEach, describe, expect, it, vi } from "vitest";

const { profileFindFirst } = vi.hoisted(() => ({
  profileFindFirst: vi.fn(),
}));

vi.mock("../lib/db", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: profileFindFirst,
      },
    },
  },
}));

import { dbAdmin } from "../lib/db";
import type { ContextUser, TRPCContext } from "./context";
import { adminProcedure, protectedProcedure, router } from "./trpc";

const testRouter = router({
  gated: protectedProcedure.query(() => ({ ok: true })),
  adminOnly: adminProcedure.query(() => ({ ok: true })),
});

function makeCtx(overrides: Partial<TRPCContext> & Pick<TRPCContext, "user" | "orgId">): TRPCContext {
  return {
    dbAdmin,
    profileId: null,
    ...overrides,
  };
}

describe("tRPC auth middleware", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    profileFindFirst.mockResolvedValue({ role: "admin" });
  });

  it("protectedProcedure rejects when user is missing", async () => {
    const caller = testRouter.createCaller(makeCtx({ user: null, orgId: "org-1" }));
    await expect(caller.gated()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("protectedProcedure rejects when orgId is missing", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: "member", profileId: "p" };
    const caller = testRouter.createCaller(makeCtx({ user, orgId: null }));
    await expect(caller.gated()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("protectedProcedure succeeds for authenticated portal context", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: "member", profileId: "p" };
    const caller = testRouter.createCaller(makeCtx({ user, orgId: "org-1" }));
    await expect(caller.gated()).resolves.toEqual({ ok: true });
  });

  it("adminProcedure rejects when role is null", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: null, profileId: "p" };
    profileFindFirst.mockResolvedValue({ role: null });
    const caller = testRouter.createCaller(makeCtx({ user, orgId: "org-1" }));
    await expect(caller.adminOnly()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("adminProcedure rejects for member role", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: "member", profileId: "p" };
    profileFindFirst.mockResolvedValue({ role: "member" });
    const caller = testRouter.createCaller(makeCtx({ user, orgId: "org-1" }));
    await expect(caller.adminOnly()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("adminProcedure allows admin and super_admin", async () => {
    const adminUser: ContextUser = { sub: "a", email: "a@x.co", role: "admin", profileId: "p1" };
    const superUser: ContextUser = { sub: "b", email: "b@x.co", role: "super_admin", profileId: "p2" };

    profileFindFirst.mockResolvedValueOnce({ role: "admin" }).mockResolvedValueOnce({ role: "super_admin" });

    await expect(testRouter.createCaller(makeCtx({ user: adminUser, orgId: "o1" })).adminOnly()).resolves.toEqual({
      ok: true,
    });
    await expect(testRouter.createCaller(makeCtx({ user: superUser, orgId: "o1" })).adminOnly()).resolves.toEqual({
      ok: true,
    });
  });

  it("adminProcedure rejects a JWT admin when the DB role has been revoked", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: "super_admin", profileId: "p" };
    profileFindFirst.mockResolvedValue({ role: "member" });

    const caller = testRouter.createCaller(makeCtx({ user, orgId: "org-1", profileId: "p" }));

    await expect(caller.adminOnly()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("adminProcedure allows a JWT member when the DB role is super_admin", async () => {
    const user: ContextUser = { sub: "s", email: "e", role: "member", profileId: "p" };
    profileFindFirst.mockResolvedValue({ role: "super_admin" });

    const caller = testRouter.createCaller(makeCtx({ user, orgId: "org-1", profileId: "p" }));

    await expect(caller.adminOnly()).resolves.toEqual({ ok: true });
  });
});
