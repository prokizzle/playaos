// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest";

const verifyOtp = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({ auth: { verifyOtp } })),
}));

vi.mock("@sentry/nextjs", () => ({
  captureMessage: vi.fn(),
}));

const { GET } = await import("./route");

function makeRequest(query: string) {
  return new Request(`https://auth.playaos.app/auth/confirm${query}`);
}

function location(res: Response) {
  const url = new URL(res.headers.get("location") ?? "");
  return url.pathname + url.search;
}

describe("GET /auth/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyOtp.mockResolvedValue({ error: null });
  });

  it("redirects to the invalid-link page when token_hash is missing", async () => {
    const res = await GET(makeRequest("?type=invite") as never);
    expect(location(res)).toBe("/accept-invite?error=link_invalid");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("redirects to the invalid-link page for a disallowed type", async () => {
    const res = await GET(makeRequest("?token_hash=abc&type=bogus") as never);
    expect(location(res)).toBe("/accept-invite?error=link_invalid");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("verifies the invite token and forwards to the default next", async () => {
    const res = await GET(makeRequest("?token_hash=abc&type=invite") as never);
    expect(verifyOtp).toHaveBeenCalledWith({ type: "invite", token_hash: "abc" });
    expect(location(res)).toBe("/accept-invite");
  });

  it("forwards to an allowlisted relative next", async () => {
    const res = await GET(makeRequest("?token_hash=abc&type=invite&next=/welcome") as never);
    expect(location(res)).toBe("/welcome");
  });

  it("ignores an absolute next and falls back to /accept-invite", async () => {
    const res = await GET(makeRequest("?token_hash=abc&type=invite&next=https://evil.example.com") as never);
    expect(location(res)).toBe("/accept-invite");
  });

  // AUTH-01: backslash / dot-segment next values must never leave the auth origin.
  it.each(["/%5Cevil.com/login", "/%5C%2Fevil.com", "/x/..//evil.com", "/%5cevil.com"])(
    "keeps next=%s on the auth origin",
    async (next) => {
      const res = await GET(makeRequest(`?token_hash=abc&type=magiclink&next=${next}`) as never);
      expect(new URL(res.headers.get("location") ?? "").origin).toBe("https://auth.playaos.app");
    },
  );

  it("redirects to the invalid-link page when verifyOtp fails", async () => {
    verifyOtp.mockResolvedValue({ error: { code: "otp_expired", status: 401 } });
    const res = await GET(makeRequest("?token_hash=stale&type=invite") as never);
    expect(location(res)).toBe("/accept-invite?error=link_invalid");
  });

  // playa-0i3qp.11.92: the confirmation redirect sets the session cookies.
  it("marks every confirmation redirect private and no-store", async () => {
    for (const query of ["?type=invite", "?token_hash=abc&type=invite"]) {
      const res = await GET(makeRequest(query) as never);
      expect(res.headers.get("cache-control")).toBe("private, no-cache, no-store, max-age=0, must-revalidate");
      expect(res.headers.get("pragma")).toBe("no-cache");
      expect(res.headers.get("expires")).toBe("0");
    }
  });
});
