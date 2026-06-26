// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSupabaseUser, resolveNeutralLoginRedirect, activateAdminInvitesForSupabaseUser } = vi.hoisted(() => ({
  getSupabaseUser: vi.fn(),
  resolveNeutralLoginRedirect: vi.fn(),
  activateAdminInvitesForSupabaseUser: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseUser }));
vi.mock("../login/actions", () => ({ resolveNeutralLoginRedirect }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@playa-os/db", () => ({
  activateAdminInvitesForSupabaseUser,
}));

const { completeInviteAcceptance } = await import("./actions");

beforeEach(() => {
  vi.clearAllMocks();
  resolveNeutralLoginRedirect.mockResolvedValue({ ok: true, redirectTo: "/dest" });
  activateAdminInvitesForSupabaseUser.mockResolvedValue([]);
});

describe("completeInviteAcceptance", () => {
  it("returns not_signed_in without touching the DB when there is no session", async () => {
    getSupabaseUser.mockResolvedValue(null);
    const result = await completeInviteAcceptance();
    expect(result).toEqual({ ok: false, error: "not_signed_in" });
    expect(activateAdminInvitesForSupabaseUser).not.toHaveBeenCalled();
  });

  it("activates admin invites through the shared helper, then resolves the redirect", async () => {
    getSupabaseUser.mockResolvedValue({ id: "supa-1" });
    const result = await completeInviteAcceptance();
    expect(activateAdminInvitesForSupabaseUser).toHaveBeenCalledWith({ supabaseUserId: "supa-1" });
    expect(result).toEqual({ ok: true, redirectTo: "/dest" });
  });

  it("still resolves the redirect when the shared activation gate rejects", async () => {
    getSupabaseUser.mockResolvedValue({ id: "supa-1" });
    activateAdminInvitesForSupabaseUser.mockRejectedValue(new Error("plan limit"));
    const result = await completeInviteAcceptance();
    expect(result).toEqual({ ok: true, redirectTo: "/dest" });
    expect(resolveNeutralLoginRedirect).toHaveBeenCalled();
  });
});
