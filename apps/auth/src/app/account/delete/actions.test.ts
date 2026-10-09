import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), signOut: vi.fn(), deleteOwnAccount: vi.fn() }));
vi.mock("../../../lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ auth: mocks }) }));
vi.mock("@playa-os/portal-data/members/delete-account", () => ({ deleteOwnAccount: mocks.deleteOwnAccount }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { deleteAccount } from "./actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "verified-account" } }, error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.deleteOwnAccount.mockResolvedValue({ deleted: true, membershipsRemoved: 2 });
});
describe("confirmed global deletion action", () => {
  it("rejects missing cross-camp confirmation", async () => {
    expect((await deleteAccount({ confirmation: "DELETE", allCamps: false })).ok).toBe(false);
    expect(mocks.deleteOwnAccount).not.toHaveBeenCalled();
  });
  it("requires a verified current Auth user, even without camp membership", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
    expect((await deleteAccount({ confirmation: "DELETE MY ACCOUNT", allCamps: true })).ok).toBe(false);
    expect(mocks.deleteOwnAccount).not.toHaveBeenCalled();
  });
  it("uses only the verified session id and clears local cookies after successful deletion", async () => {
    expect((await deleteAccount({ confirmation: "DELETE MY ACCOUNT", allCamps: true })).ok).toBe(true);
    expect(mocks.deleteOwnAccount).toHaveBeenCalledWith("verified-account");
    expect(mocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("ignores a caller-asserted identity and uses the verified Auth session", async () => {
    await deleteAccount({ confirmation: "DELETE MY ACCOUNT", allCamps: true, supabaseUserId: "victim-account" });
    expect(mocks.deleteOwnAccount).toHaveBeenCalledWith("verified-account");
  });
  it("reports cookie clearing separately from actual account deletion", async () => {
    mocks.signOut.mockRejectedValue(new Error("Cookie transport failed"));
    const result = await deleteAccount({ confirmation: "DELETE MY ACCOUNT", allCamps: true });
    expect(result).toMatchObject({ ok: true, warning: expect.stringContaining("Your account was deleted") });
  });
  it("shows partial failure and leaves the verified session available to retry", async () => {
    mocks.deleteOwnAccount.mockRejectedValue({ code: "CONFLICT", message: "Auth deletion incomplete. Retry here." });
    expect(await deleteAccount({ confirmation: "DELETE MY ACCOUNT", allCamps: true })).toEqual({
      ok: false,
      error: "Auth deletion incomplete. Retry here.",
    });
    expect(mocks.signOut).not.toHaveBeenCalled();
  });
});
