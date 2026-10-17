import { describe, expect, it, vi } from "vitest";

import {
  type AppleWebhookSupabase,
  actionForEvent,
  findUserByAppleSub,
  parseAppleEvent,
  revokeAppleLinkedAccess,
  shouldRevokeAccess,
} from "./apply";

describe("parseAppleEvent", () => {
  it("parses a JSON-string events claim", () => {
    const event = parseAppleEvent(
      JSON.stringify({ type: "consent-revoked", sub: "apple-sub-1", event_time: 1_700_000_000 }),
    );
    expect(event).toEqual({ type: "consent-revoked", sub: "apple-sub-1", event_time: 1_700_000_000 });
  });

  it("parses an object events claim", () => {
    expect(parseAppleEvent({ type: "account-deleted", sub: "s", event_time: 2 })).toEqual({
      type: "account-deleted",
      sub: "s",
      event_time: 2,
    });
  });

  it("rejects missing type or sub", () => {
    expect(() => parseAppleEvent(JSON.stringify({ type: "consent-revoked", event_time: 1 }))).toThrow(/type or sub/);
  });
});

describe("shouldRevokeAccess / actionForEvent", () => {
  it("revokes on consent-revoked and both account-delete spellings", () => {
    expect(shouldRevokeAccess({ type: "consent-revoked", sub: "s", event_time: 1 })).toBe(true);
    expect(shouldRevokeAccess({ type: "account-deleted", sub: "s", event_time: 1 })).toBe(true);
    expect(shouldRevokeAccess({ type: "account-delete", sub: "s", event_time: 1 })).toBe(true);
    expect(shouldRevokeAccess({ type: "email-disabled", sub: "s", event_time: 1 })).toBe(false);
    expect(shouldRevokeAccess({ type: "email-enabled", sub: "s", event_time: 1 })).toBe(false);
  });

  it("maps known event types to action strings", () => {
    expect(actionForEvent({ type: "account-deleted", sub: "s", event_time: 1 })).toBe("account-deleted");
  });
});

describe("findUserByAppleSub", () => {
  it("pages until it finds an apple identity match", async () => {
    const listUsers = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          users: Array.from({ length: 1000 }, (_, i) => ({
            id: `u-${i}`,
            identities: [{ provider: "google", identity_data: { sub: `g-${i}` } }],
          })),
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          users: [
            {
              id: "apple-user",
              identities: [{ provider: "apple", identity_data: { sub: "target-sub" } }],
            },
          ],
        },
        error: null,
      });

    const supabase = { auth: { admin: { listUsers } } } as unknown as AppleWebhookSupabase;
    await expect(findUserByAppleSub(supabase, "target-sub")).resolves.toEqual({ id: "apple-user" });
    expect(listUsers).toHaveBeenCalledWith({ page: 1, perPage: 1000 });
    expect(listUsers).toHaveBeenCalledTimes(2);
  });

  it("returns null when no match exists", async () => {
    const supabase = {
      auth: {
        admin: {
          listUsers: vi.fn().mockResolvedValue({ data: { users: [] }, error: null }),
        },
      },
    } as unknown as AppleWebhookSupabase;
    await expect(findUserByAppleSub(supabase, "missing")).resolves.toBeNull();
  });
});

describe("revokeAppleLinkedAccess", () => {
  it("bans, deactivates profiles/global account, and revokes API keys", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ update });

    const supabase = {
      auth: { admin: { updateUserById, signOut } },
      rpc,
      from,
    } as unknown as AppleWebhookSupabase;

    await revokeAppleLinkedAccess(supabase, "sb-user-1");

    expect(updateUserById).toHaveBeenCalledWith("sb-user-1", { ban_duration: "876600h" });
    expect(signOut).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("revoke_apple_user_sessions", { p_supabase_user_id: "sb-user-1" });
    expect(updateUserById.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]);
    expect(from).toHaveBeenCalledWith("profiles");
    expect(from).toHaveBeenCalledWith("global_accounts");
    expect(from).toHaveBeenCalledWith("public_api_keys");
    expect(eq).toHaveBeenCalledWith("supabase_user_id", "sb-user-1");
    expect(eq).toHaveBeenCalledWith("id", "sb-user-1");
  });

  it.each(
    ["ban", "sessions", "profiles", "global_accounts", "public_api_keys"].flatMap((step) => [
      { step, rejects: false },
      { step, rejects: true },
    ]),
  )("attempts every revocation when $step fails (rejected promise: $rejects)", async ({ step, rejects }) => {
    const attempts: string[] = [];
    async function performStep(name: string) {
      attempts.push(name);
      if (name === step) {
        if (rejects) throw new Error(`${name} failed`);
        return { error: { message: `${name} failed` } };
      }
      return { error: null };
    }
    const supabase = {
      auth: { admin: { updateUserById: vi.fn(() => performStep("ban")) } },
      rpc: vi.fn(() => performStep("sessions")),
      from: vi.fn((table: string) => ({ update: vi.fn(() => ({ eq: vi.fn(() => performStep(table)) })) })),
    } as unknown as AppleWebhookSupabase;

    await expect(revokeAppleLinkedAccess(supabase, "sb-user-1")).rejects.toThrow(`${step} failed`);
    expect(attempts).toEqual(["ban", "sessions", "profiles", "global_accounts", "public_api_keys"]);
  });
});
