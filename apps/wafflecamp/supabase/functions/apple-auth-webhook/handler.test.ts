// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { type AppleWebhookClient, AppleWebhookUnavailableError, createAppleWebhook } from "./handler";

function fixture(failure?: string) {
  const attempts: string[] = [];
  const step = async (name: string) => {
    attempts.push(name);
    return { error: name === failure ? { message: "temporary failure" } : null };
  };
  const updateUserById = vi.fn(() => step("ban"));
  const rpc = vi.fn(() => step("sessions"));
  const eq = vi.fn(() => step("profile"));
  const update = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ update }));
  const client = { auth: { admin: { updateUserById } }, rpc, from } as AppleWebhookClient;
  const verifyAppleJwt = vi
    .fn()
    .mockResolvedValue({ events: JSON.stringify({ type: "consent-revoked", sub: "apple-sub", event_time: 1 }) });
  const findUserByAppleSub = vi.fn().mockResolvedValue({ id: "user-1" });
  const options = {
    supabaseUrl: "https://example.supabase.co",
    supabaseServiceKey: "test",
    appleClientId: "camp",
    createClient: () => client,
    verifyAppleJwt,
    findUserByAppleSub,
  };
  return {
    attempts,
    rpc,
    update,
    eq,
    verifyAppleJwt,
    findUserByAppleSub,
    handler: createAppleWebhook(options),
    options,
  };
}
function request(json = true) {
  return new Request("https://example.test", {
    method: "POST",
    headers: { "Content-Type": json ? "application/json" : "application/x-www-form-urlencoded" },
    body: json ? JSON.stringify({ payload: "signed-token" }) : "payload=signed-token",
  });
}
describe("legacy Apple notification", () => {
  it("accepts Apple's JSON body, bans then deletes sessions and uses the valid profile status", async () => {
    const f = fixture();
    expect((await f.handler(request())).status).toBe(200);
    expect(f.attempts).toEqual(["ban", "sessions", "profile"]);
    expect(f.rpc).toHaveBeenCalledWith("revoke_apple_user_sessions", { p_supabase_user_id: "user-1" });
    expect(f.update).toHaveBeenCalledWith({ status: "inactive", updated_at: expect.any(String) });
    expect(f.eq).toHaveBeenCalledWith("id", "user-1");
  });
  it("keeps form bodies compatible", async () => {
    const f = fixture();
    expect((await f.handler(request(false))).status).toBe(200);
    expect(f.attempts).toEqual(["ban", "sessions", "profile"]);
  });
  it.each([
    "ban",
    "sessions",
    "profile",
  ])("retries %s failure after attempting independent cleanup", async (failure) => {
    const f = fixture(failure);
    expect((await f.handler(request(false))).status).toBe(500);
    expect(f.attempts).toEqual(["ban", "sessions", "profile"]);
  });
  it("retries lookup failures without claiming a missing user", async () => {
    const f = fixture();
    f.findUserByAppleSub.mockRejectedValue(new Error("DB down"));
    expect((await f.handler(request(false))).status).toBe(500);
  });
  it("returns 400 on missing signed payload before lookup", async () => {
    const f = fixture();
    expect((await f.handler(new Request("https://example.test", { method: "POST", body: "{}" }))).status).toBe(400);
    expect(f.findUserByAppleSub).not.toHaveBeenCalled();
  });
  it("does not mutate unmatched identities", async () => {
    const f = fixture();
    f.findUserByAppleSub.mockResolvedValue(null);
    expect((await f.handler(request(false))).status).toBe(200);
    expect(f.attempts).toEqual([]);
  });
  it("retries temporary Apple JWKS failures", async () => {
    const f = fixture();
    f.verifyAppleJwt.mockRejectedValue(new AppleWebhookUnavailableError("Apple down"));
    expect((await f.handler(request())).status).toBe(500);
    expect(f.attempts).toEqual([]);
  });
  it("rejects invalid signatures without looking up users", async () => {
    const f = fixture();
    f.verifyAppleJwt.mockRejectedValue(new Error("invalid signature"));
    expect((await f.handler(request())).status).toBe(400);
    expect(f.findUserByAppleSub).not.toHaveBeenCalled();
  });
  it.each(["account-delete", "account-deleted"])("revokes on %s object events", async (type) => {
    const f = fixture();
    f.verifyAppleJwt.mockResolvedValue({ events: { type, sub: "apple-sub", event_time: 1 } });
    expect((await f.handler(request())).status).toBe(200);
    expect(f.attempts).toEqual(["ban", "sessions", "profile"]);
  });
  it.each(["email-enabled", "email-disabled", "unknown"])("does not revoke on %s", async (type) => {
    const f = fixture();
    f.verifyAppleJwt.mockResolvedValue({ events: { type, sub: "apple-sub", event_time: 1 } });
    expect((await f.handler(request())).status).toBe(200);
    expect(f.attempts).toEqual([]);
  });
  it("retries rejected promises while continuing profile cleanup", async () => {
    const f = fixture();
    f.rpc.mockRejectedValue(new Error("network failure"));
    expect((await f.handler(request())).status).toBe(500);
    expect(f.update).toHaveBeenCalled();
  });
  it("fails missing configuration without looking up a member", async () => {
    const f = fixture();
    expect((await createAppleWebhook({ ...f.options, appleClientId: undefined })(request())).status).toBe(500);
    expect(f.findUserByAppleSub).not.toHaveBeenCalled();
  });
  it("rejects malformed events without mutations", async () => {
    const f = fixture();
    f.verifyAppleJwt.mockResolvedValue({ events: "{}" });
    expect((await f.handler(request())).status).toBe(400);
    expect(f.attempts).toEqual([]);
  });
});
