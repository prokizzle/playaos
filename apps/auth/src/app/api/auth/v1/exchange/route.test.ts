// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIDENTIAL_OAUTH_CLIENT, makeAuthApiPostRequest, PUBLIC_OAUTH_CLIENT } from "../auth-api-route.test-helpers";

vi.mock("../../../../../lib/exchange", () => ({
  redeemExchangeCode: vi.fn(),
}));
vi.mock("../../../../../lib/issue-session-tokens", () => ({
  issueSessionTokens: vi.fn(),
}));
vi.mock("../../../../../lib/oauth-client", () => ({
  lookupClient: vi.fn(),
}));
vi.mock("../../../../../lib/oauth-redirect-uri", () => ({
  isRegisteredRedirectUri: vi.fn(),
  redirectUrisEqual: vi.fn(),
}));
vi.mock("../../../../../lib/rate-limit", () => ({
  checkAuthApiRateLimit: vi.fn().mockReturnValue(true),
}));

const { redeemExchangeCode } = await import("../../../../../lib/exchange");
const { issueSessionTokens } = await import("../../../../../lib/issue-session-tokens");
const { lookupClient } = await import("../../../../../lib/oauth-client");
const { isRegisteredRedirectUri, redirectUrisEqual } = await import("../../../../../lib/oauth-redirect-uri");
const { POST } = await import("./route");

const EXCHANGE_URL = "https://auth.playaos.app/api/auth/v1/exchange";

interface RequestBody {
  code?: string;
  code_verifier?: string;
  client_id?: string;
  redirect_uri?: string;
  client_secret?: string;
}

function makeRequest(body: RequestBody | string): Request {
  return makeAuthApiPostRequest(EXCHANGE_URL, typeof body === "string" ? body : (body as Record<string, unknown>));
}

beforeEach(() => {
  vi.mocked(isRegisteredRedirectUri).mockReturnValue(true);
  vi.mocked(redirectUrisEqual).mockReturnValue(true);
  vi.mocked(issueSessionTokens).mockResolvedValue({
    idToken: "id-token-xyz",
    expiresAt: new Date(Date.now() + 900_000).toISOString(),
  });
  vi.mocked(redeemExchangeCode).mockResolvedValue({
    ok: true,
    value: { orgId: "org-1", profileId: "p-1", returnTo: "https://camp.example.com/cb" },
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/auth/v1/exchange", () => {
  it("happy path (public client) → 200 with idToken + expiresAt, no refreshToken", async () => {
    vi.mocked(lookupClient).mockResolvedValue(PUBLIC_OAUTH_CLIENT);

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/cb",
      }) as never,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.idToken).toBe("id-token-xyz");
    expect(body.expiresAt).toBeTruthy();
    expect(body.refreshToken).toBeUndefined();
    expect(issueSessionTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        profileId: "p-1",
        orgId: "org-1",
        clientId: "canonical-public-client",
        withRefreshToken: false,
      }),
    );
    expect(redeemExchangeCode).toHaveBeenCalledWith(expect.objectContaining({ clientId: "canonical-public-client" }));
  });

  it("missing client_secret on confidential client → 401", async () => {
    vi.mocked(lookupClient).mockResolvedValue({ ok: false, reason: "missing_secret" });

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/cb",
      }) as never,
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("invalid_client");
  });

  it("confidential client happy path → response includes refreshToken", async () => {
    vi.mocked(lookupClient).mockResolvedValue(CONFIDENTIAL_OAUTH_CLIENT);
    vi.mocked(issueSessionTokens).mockResolvedValue({
      idToken: "id-token-xyz",
      expiresAt: new Date(Date.now() + 900_000).toISOString(),
      refreshToken: "refresh-token-xyz",
    });

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/cb",
        client_secret: "sek",
      }) as never,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.idToken).toBe("id-token-xyz");
    expect(body.refreshToken).toBe("refresh-token-xyz");
    expect(issueSessionTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: "canonical-confidential-client",
        orgId: "org-1",
        profileId: "p-1",
        withRefreshToken: true,
      }),
    );
  });

  it.each([
    ["pkce_mismatch", "wrong"],
    ["code_already_redeemed", "v"],
  ] as const)("redeem failure %s → 400 invalid_grant", async (code, verifier) => {
    vi.mocked(lookupClient).mockResolvedValue(PUBLIC_OAUTH_CLIENT);
    vi.mocked(redeemExchangeCode).mockResolvedValue({ ok: false, code });

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: verifier,
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/cb",
      }) as never,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_grant");
  });

  it("redirect_uri does not match stored returnTo → 400 with invalid_grant", async () => {
    vi.mocked(lookupClient).mockResolvedValue({
      ...PUBLIC_OAUTH_CLIENT,
      clientId: "canonical-public-client",
      redirectUris: ["https://camp.example.com/cb", "https://camp.example.com/other"],
    });
    vi.mocked(redirectUrisEqual).mockReturnValue(false);

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/other",
      }) as never,
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_grant");
    expect(issueSessionTokens).not.toHaveBeenCalled();
  });

  it("requiresShortSession: true → issueSessionTokens called with requiresShortSession true", async () => {
    vi.mocked(lookupClient).mockResolvedValue({ ...PUBLIC_OAUTH_CLIENT, requiresShortSession: true });

    await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://camp.example.com/cb",
      }) as never,
    );
    expect(issueSessionTokens).toHaveBeenCalledWith(expect.objectContaining({ requiresShortSession: true }));
  });

  it("redirect_uri not allowlisted → 400 with redirect_uri_not_allowed; redeemExchangeCode NOT called", async () => {
    vi.mocked(lookupClient).mockResolvedValue(PUBLIC_OAUTH_CLIENT);
    vi.mocked(isRegisteredRedirectUri).mockReturnValue(false);

    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
        redirect_uri: "https://evil.example/cb",
      }) as never,
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("redirect_uri_not_allowed");
    expect(redeemExchangeCode).not.toHaveBeenCalled();
  });

  it("missing redirect_uri → 400 (Zod rejection)", async () => {
    const res = await POST(
      makeRequest({
        code: "c",
        code_verifier: "v",
        client_id: "pk_test",
      }) as never,
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();
    expect(lookupClient).not.toHaveBeenCalled();
  });
});
