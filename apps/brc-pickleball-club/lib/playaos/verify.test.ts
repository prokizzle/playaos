import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { get, withMember } = vi.hoisted(() => ({ get: vi.fn(), withMember: vi.fn() }));
vi.mock("./client", () => ({ playaos: { withMember } }));
import { resolveMemberClaims, isBrcAdmin, isBrcMember, IdentityUnavailableError } from "./verify";

beforeEach(() => {
  vi.stubEnv("PLAYAOS_ORG_ID", "brc-org");
  withMember.mockReset().mockReturnValue({ members: { get } });
  get
    .mockReset()
    .mockResolvedValue({
      id: "profile-not-auth-sub",
      orgId: "brc-org",
      role: "member",
      email: "member@example.test",
      name: "Member",
    });
});
afterEach(() => vi.unstubAllEnvs());

describe("API-resolved BRC identity", () => {
  it("resolves the profile using the acting member token, not JWT sub", async () => {
    const claims = await resolveMemberClaims("current-access-token");
    expect(withMember).toHaveBeenCalledWith("current-access-token");
    expect(get).toHaveBeenCalledWith("me", { signal: expect.any(AbortSignal) });
    expect(claims).toMatchObject({ profileId: "profile-not-auth-sub", orgId: "brc-org", role: "member" });
    expect(isBrcMember(claims)).toBe(true);
    expect(isBrcAdmin(claims)).toBe(false);
  });
  it("rejects a response for another camp", async () => {
    get.mockResolvedValue({ id: "foreign", orgId: "other-org", role: "admin" });
    await expect(resolveMemberClaims("token")).rejects.toThrow(/camp/i);
  });
  it("rejects unknown roles", async () => {
    get.mockResolvedValue({ id: "profile", orgId: "brc-org", role: "owner" });
    await expect(resolveMemberClaims("token")).rejects.toThrow(/role/i);
  });
  it("propagates API rejection instead of decoding an unverified token", async () => {
    get.mockRejectedValue(Object.assign(new Error("Unauthorized"), { status: 401 }));
    await expect(resolveMemberClaims("token")).rejects.toThrow("Unauthorized");
  });
  it("refuses missing tenant configuration", async () => {
    vi.stubEnv("PLAYAOS_ORG_ID", "");
    await expect(resolveMemberClaims("token")).rejects.toThrow(/PLAYAOS_ORG_ID/);
    expect(withMember).not.toHaveBeenCalled();
  });
});

it.each([401, 403, 404])("keeps an explicit %s identity refusal distinct from an outage", async (status) => {
  const refusal = Object.assign(new Error("Refused"), { status });
  get.mockRejectedValue(refusal);
  await expect(resolveMemberClaims("token")).rejects.toBe(refusal);
});
it.each([new TypeError("fetch failed"), Object.assign(new Error("upstream"), { status: 503 })])(
  "marks network and upstream failures retryable", async (error) => {
    get.mockRejectedValue(error);
    await expect(resolveMemberClaims("token")).rejects.toBeInstanceOf(IdentityUnavailableError);
  },
);
it("aborts a hanging identity lookup after a bounded timeout", async () => {
  vi.useFakeTimers();
  const signal = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    setTimeout(() => signal.abort(new DOMException("Timed out", "TimeoutError")), ms);
    return signal.signal;
  });
  get.mockImplementation((_id, opts: { signal: AbortSignal }) => new Promise((_resolve, reject) => {
    opts.signal.addEventListener("abort", () => reject(opts.signal.reason), { once: true });
  }));
  try {
    const pending = expect(resolveMemberClaims("token")).rejects.toBeInstanceOf(IdentityUnavailableError);
    await vi.advanceTimersByTimeAsync(10000);
    await pending;
    expect(timeout).toHaveBeenCalledWith(10000);
    expect(signal.signal.aborted).toBe(true);
  } finally {
    timeout.mockRestore();
    vi.useRealTimers();
  }
});
