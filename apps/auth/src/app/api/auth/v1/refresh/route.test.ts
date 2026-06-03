// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIDENTIAL_OAUTH_CLIENT, makeAuthApiPostRequest } from "../auth-api-route.test-helpers";

vi.mock("../../../../../lib/issue-session-tokens", () => ({
  issueSessionTokens: vi.fn(),
}));
vi.mock("../../../../../lib/oauth-client", () => ({
  lookupClient: vi.fn(),
}));
vi.mock("../../../../../lib/rate-limit", () => ({
  checkAuthApiRateLimit: vi.fn().mockReturnValue(true),
}));
vi.mock("../../../../../lib/refresh", () => ({
  redeemRefreshToken: vi.fn(),
}));

const { issueSessionTokens } = await import("../../../../../lib/issue-session-tokens");
const { lookupClient } = await import("../../../../../lib/oauth-client");
const { redeemRefreshToken } = await import("../../../../../lib/refresh");
const { POST } = await import("./route");

const REFRESH_URL = "https://auth.playaos.app/api/auth/v1/refresh";

interface RequestBody {
  refresh_token?: string;
  client_id?: string;
  client_secret?: string;
}

function makeRequest(body: RequestBody | string): Request {
  return makeAuthApiPostRequest(REFRESH_URL, typeof body === "string" ? body : (body as Record<string, unknown>));
}

beforeEach(() => {
  vi.mocked(issueSessionTokens).mockResolvedValue({
    idToken: "new-id-token",
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
    refreshToken: "new-refresh-token",
  });
  vi.mocked(redeemRefreshToken).mockResolvedValue({
    ok: true,
    value: { id: "rt-1", orgId: "org-1", profileId: "p-1" },
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/auth/v1/refresh", () => {
  it("happy path: confidential + valid refresh → 200 + new idToken + new refreshToken", async () => {
    vi.mocked(lookupClient).mockResolvedValue(CONFIDENTIAL_OAUTH_CLIENT);

    const res = await POST(
      makeRequest({
        refresh_token: "rt-raw",
        client_id: "pk_test",
        client_secret: "sek",
      }) as never,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.idToken).toBe("new-id-token");
    expect(body.refreshToken).toBe("new-refresh-token");
    expect(body.refreshToken).not.toBe("rt-raw");
    expect(issueSessionTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        refreshParentId: "rt-1",
        clientId: "canonical-confidential-client",
        withRefreshToken: true,
      }),
    );
    expect(redeemRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ clientId: "canonical-confidential-client" }),
    );
  });

  it("public client with secret → 401 invalid_client", async () => {
    vi.mocked(lookupClient).mockResolvedValue({ ok: false, reason: "unexpected_secret" });

    const res = await POST(
      makeRequest({
        refresh_token: "rt-raw",
        client_id: "pk_test",
        client_secret: "sek",
      }) as never,
    );
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("invalid_client");
    expect(redeemRefreshToken).not.toHaveBeenCalled();
  });

  it("missing client_secret → 400 (Zod rejection)", async () => {
    const res = await POST(
      makeRequest({
        refresh_token: "rt-raw",
        client_id: "pk_test",
      }) as never,
    );
    expect(res.status).toBe(400);
    expect(lookupClient).not.toHaveBeenCalled();
  });

  it("bad client_secret → 401 invalid_client", async () => {
    vi.mocked(lookupClient).mockResolvedValue({ ok: false, reason: "bad_secret" });

    const res = await POST(
      makeRequest({
        refresh_token: "rt-raw",
        client_id: "pk_test",
        client_secret: "wrong",
      }) as never,
    );
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("invalid_client");
    expect(redeemRefreshToken).not.toHaveBeenCalled();
  });

  it.each([
    ["reuse_detected", "rt-stolen"],
    ["expired", "rt-old"],
  ] as const)("redeem failure %s → 400 invalid_grant", async (code, token) => {
    vi.mocked(lookupClient).mockResolvedValue(CONFIDENTIAL_OAUTH_CLIENT);
    vi.mocked(redeemRefreshToken).mockResolvedValue({ ok: false, code });

    const res = await POST(
      makeRequest({
        refresh_token: token,
        client_id: "pk_test",
        client_secret: "sek",
      }) as never,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_grant");
    expect(issueSessionTokens).not.toHaveBeenCalled();
  });
});
