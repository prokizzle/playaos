import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockVerifyPublicApiKey = vi.fn();
const mockVerifySupabaseJwt = vi.fn();
const mockLooksLikeSupabaseJwt = vi.fn();
const mockGetGlobalAccountById = vi.fn();

vi.mock("@playa-os/db", () => ({
  verifyPublicApiKey: (...a: unknown[]) => mockVerifyPublicApiKey(...a),
  getGlobalAccountById: (...a: unknown[]) => mockGetGlobalAccountById(...a),
}));

vi.mock("@playa-os/auth", () => ({
  verifyPublicApiKey: undefined,
  verifySupabaseJwt: (...a: unknown[]) => mockVerifySupabaseJwt(...a),
  looksLikeSupabaseJwt: (...a: unknown[]) => mockLooksLikeSupabaseJwt(...a),
  extractBearerToken: (header: string | null | undefined) => header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null,
}));

import { verifyMcpBearer } from "./mcp-oauth-auth";

const CLIENT = "mcp-personal-client-1";
const USER = "11111111-1111-4111-8111-111111111111";

function jwtClaims(overrides: Record<string, unknown> = {}) {
  return {
    sub: USER,
    aud: "authenticated",
    iss: "https://project.supabase.co/auth/v1",
    exp: 9999999999,
    iat: 1000000000,
    role: "authenticated",
    email: "gifter@example.com",
    client_id: CLIENT,
    ...overrides,
  };
}

function req(auth?: string): Request {
  return new Request("https://api.playaos.app/mcp", auth ? { headers: { authorization: auth } } : undefined);
}

describe("verifyMcpBearer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLooksLikeSupabaseJwt.mockReturnValue(true);
    mockGetGlobalAccountById.mockResolvedValue({
      id: USER,
      email: "gifter@example.com",
      firstName: null,
      lastName: null,
      status: "active",
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("returns undefined when no bearer token is present", async () => {
    expect(await verifyMcpBearer(req())).toBeUndefined();
    expect(mockVerifyPublicApiKey).not.toHaveBeenCalled();
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("resolves a valid pk_user_* key without touching the JWT path", async () => {
    mockVerifyPublicApiKey.mockResolvedValue({ keyId: "key-1", supabaseUserId: USER, email: "k@x.com" });
    const info = await verifyMcpBearer(req(), "pk_user_abc");
    expect(info).toEqual({
      token: "pk_user_abc",
      clientId: "key-1",
      scopes: ["public:write"],
      extra: { supabaseUserId: USER, email: "k@x.com" },
    });
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });

  it("accepts a Supabase OAuth token carrying a client_id", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: jwtClaims() });
    const info = await verifyMcpBearer(req(), "eyJ.jwt.token");
    expect(info).toEqual({
      token: "eyJ.jwt.token",
      clientId: CLIENT,
      scopes: ["public:write"],
      extra: { supabaseUserId: USER, email: "gifter@example.com" },
    });
  });

  it("reads the bearer from the Authorization header when not passed explicitly", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: jwtClaims() });
    const info = await verifyMcpBearer(req("Bearer eyJ.jwt.token"));
    expect(info?.extra?.supabaseUserId).toBe(USER);
  });

  it("rejects a Supabase session token (no client_id)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: jwtClaims({ client_id: undefined }) });
    expect(await verifyMcpBearer(req(), "eyJ.jwt.token")).toBeUndefined();
  });

  it("accepts a token from any OAuth client (DCR client_ids are dynamic)", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: jwtClaims({ client_id: "chatgpt-dcr-client" }) });
    const info = await verifyMcpBearer(req(), "eyJ.jwt.token");
    expect(info?.clientId).toBe("chatgpt-dcr-client");
    expect(info?.extra?.supabaseUserId).toBe(USER);
  });

  it("rejects an expired / invalid Supabase token", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: false, reason: "expired" });
    expect(await verifyMcpBearer(req(), "eyJ.jwt.token")).toBeUndefined();
  });

  it("rejects a valid OAuth JWT when the global account is inactive", async () => {
    mockVerifySupabaseJwt.mockResolvedValue({ ok: true, claims: jwtClaims() });
    mockGetGlobalAccountById.mockResolvedValue({
      id: USER,
      email: "gifter@example.com",
      firstName: null,
      lastName: null,
      status: "inactive",
    });
    expect(await verifyMcpBearer(req(), "eyJ.jwt.token")).toBeUndefined();
  });

  it("ignores a non-Supabase, non-pk_user token", async () => {
    mockVerifyPublicApiKey.mockResolvedValue(null);
    mockLooksLikeSupabaseJwt.mockReturnValue(false);
    expect(await verifyMcpBearer(req(), "random-token")).toBeUndefined();
    expect(mockVerifySupabaseJwt).not.toHaveBeenCalled();
  });
});
