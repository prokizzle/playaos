import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/auth", () => ({
  extractBearerToken: (h: string | null | undefined) => (h?.startsWith("Bearer ") ? h.slice(7) : null),
  looksLikeSupabaseJwt: (t: string) => t.startsWith("ey"),
  verifySupabaseJwt: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  verifyPublicApiKey: vi.fn(),
  getGlobalAccountById: vi.fn(),
  isAccountDeletionPending: vi.fn(),
}));

import { verifySupabaseJwt } from "@playa-os/auth";
import { getGlobalAccountById, isAccountDeletionPending, verifyPublicApiKey } from "@playa-os/db";

import { getPublicAccount } from "./public-account-auth";

type VerifyResult = Awaited<ReturnType<typeof verifySupabaseJwt>>;

describe("getPublicAccount", () => {
  it.each(["jwt", "personal-key"])("rejects pending deletion through %s authentication", async (kind) => {
    vi.mocked(isAccountDeletionPending).mockResolvedValue(true);
    vi.mocked(verifySupabaseJwt).mockResolvedValue({ ok: true, claims: { sub: "account-id" } } as VerifyResult);
    vi.mocked(verifyPublicApiKey).mockResolvedValue({ supabaseUserId: "account-id", email: "a@b.com", keyId: "key" });
    expect(await getPublicAccount(kind === "jwt" ? "Bearer eyABC" : "Bearer pk_user_test")).toMatchObject({
      account: null,
      status: 401,
    });
    expect(getGlobalAccountById).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isAccountDeletionPending).mockReset().mockResolvedValue(false);
    vi.mocked(getGlobalAccountById).mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
      email: "a@b.com",
      firstName: null,
      lastName: null,
      status: "active",
    });
  });

  it("401 when there is no bearer token", async () => {
    const r = await getPublicAccount(null);
    expect(r).toMatchObject({ account: null, error: expect.any(String), status: 401 });
  });

  it("401 when the token is not a Supabase JWT", async () => {
    const r = await getPublicAccount("Bearer notajwt");
    expect(r).toMatchObject({ account: null, error: expect.any(String), status: 401 });
  });

  it("401 when verification fails", async () => {
    vi.mocked(verifySupabaseJwt).mockResolvedValue({ ok: false, reason: "expired" } as VerifyResult);
    const r = await getPublicAccount("Bearer eyABC");
    expect(r).toMatchObject({ account: null, error: expect.any(String), status: 401 });
  });

  it("returns the account (sub + email) on a valid JWT", async () => {
    vi.mocked(verifySupabaseJwt).mockResolvedValue({
      ok: true,
      claims: { sub: "22222222-2222-4222-8222-222222222222", email: "a@b.com" },
    } as VerifyResult);
    const r = await getPublicAccount("Bearer eyABC");
    expect(r.account).toEqual({ supabaseUserId: "22222222-2222-4222-8222-222222222222", email: "a@b.com" });
  });

  it("401 when the global account is inactive (PLA-1184)", async () => {
    vi.mocked(verifySupabaseJwt).mockResolvedValue({
      ok: true,
      claims: { sub: "22222222-2222-4222-8222-222222222222", email: "a@b.com" },
    } as VerifyResult);
    vi.mocked(getGlobalAccountById).mockResolvedValue({
      id: "22222222-2222-4222-8222-222222222222",
      email: "a@b.com",
      firstName: null,
      lastName: null,
      status: "inactive",
    });
    const r = await getPublicAccount("Bearer eyABC");
    expect(r).toMatchObject({ account: null, status: 401 });
  });

  it("resolves the account from a valid pk_user_* key (no JWT verification)", async () => {
    vi.mocked(verifyPublicApiKey).mockResolvedValue({
      supabaseUserId: "33333333-3333-4333-8333-333333333333",
      keyId: "k1",
      email: "owner@example.com",
    });
    const r = await getPublicAccount("Bearer pk_user_abc123");
    expect(r.account).toEqual({ supabaseUserId: "33333333-3333-4333-8333-333333333333", email: "owner@example.com" });
    expect(vi.mocked(verifySupabaseJwt)).not.toHaveBeenCalled();
  });

  it("401 on an invalid/revoked pk_user_* key", async () => {
    vi.mocked(verifyPublicApiKey).mockResolvedValue(null);
    const r = await getPublicAccount("Bearer pk_user_revoked");
    expect(r).toMatchObject({ account: null, status: 401 });
  });
});
