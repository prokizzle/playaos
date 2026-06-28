import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/auth", () => ({
  extractBearerToken: (h: string | null | undefined) => (h?.startsWith("Bearer ") ? h.slice(7) : null),
  looksLikeSupabaseJwt: (t: string) => t.startsWith("ey"),
  verifySupabaseJwt: vi.fn(),
}));

import { verifySupabaseJwt } from "@playa-os/auth";

import { getPublicAccount } from "./public-account-auth";

type VerifyResult = Awaited<ReturnType<typeof verifySupabaseJwt>>;

describe("getPublicAccount", () => {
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
});
