// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSupabaseUser, resolveNeutralLoginRedirect, whereFn, setArg, eqMock, inArrayMock } = vi.hoisted(() => ({
  getSupabaseUser: vi.fn(),
  resolveNeutralLoginRedirect: vi.fn(),
  whereFn: vi.fn(),
  setArg: { value: undefined as unknown },
  eqMock: vi.fn((col: unknown, val: unknown) => ({ eq: [col, val] })),
  inArrayMock: vi.fn((col: unknown, vals: unknown) => ({ inArray: [col, vals] })),
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseUser }));
vi.mock("../login/actions", () => ({ resolveNeutralLoginRedirect }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ and: a }),
  eq: eqMock,
  inArray: inArrayMock,
}));
vi.mock("@playa-os/db", () => ({
  db: {
    update: () => ({
      set: (v: unknown) => {
        setArg.value = v;
        return { where: whereFn };
      },
    }),
  },
  profiles: { status: "STATUS", role: "ROLE", supabaseUserId: "SUPA" },
}));

const { completeInviteAcceptance } = await import("./actions");

beforeEach(() => {
  vi.clearAllMocks();
  setArg.value = undefined;
  resolveNeutralLoginRedirect.mockResolvedValue({ ok: true, redirectTo: "/dest" });
  whereFn.mockResolvedValue(undefined);
});

describe("completeInviteAcceptance", () => {
  it("returns not_signed_in without touching the DB when there is no session", async () => {
    getSupabaseUser.mockResolvedValue(null);
    const result = await completeInviteAcceptance();
    expect(result).toEqual({ ok: false, error: "not_signed_in" });
    expect(whereFn).not.toHaveBeenCalled();
  });

  it("activates only invite_sent admin/super_admin rows, then resolves the redirect", async () => {
    getSupabaseUser.mockResolvedValue({ id: "supa-1" });
    const result = await completeInviteAcceptance();
    expect(setArg.value).toEqual({ status: "active" });
    expect(eqMock).toHaveBeenCalledWith("SUPA", "supa-1");
    expect(eqMock).toHaveBeenCalledWith("STATUS", "invite_sent");
    expect(inArrayMock).toHaveBeenCalledWith("ROLE", ["admin", "super_admin"]);
    expect(whereFn).toHaveBeenCalled();
    expect(result).toEqual({ ok: true, redirectTo: "/dest" });
  });

  it("still resolves the redirect when the activation update throws (best-effort)", async () => {
    getSupabaseUser.mockResolvedValue({ id: "supa-1" });
    whereFn.mockRejectedValue(new Error("db down"));
    const result = await completeInviteAcceptance();
    expect(result).toEqual({ ok: true, redirectTo: "/dest" });
  });
});
