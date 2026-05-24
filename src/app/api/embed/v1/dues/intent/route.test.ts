import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/drizzle", () => ({
  db: { query: { feeTiers: { findFirst: vi.fn() } } },
}));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({ authenticateEmbedRequest: vi.fn() }));
vi.mock("@/lib/stripe", () => ({ getStripe: vi.fn() }));

const { db } = await import("@/lib/drizzle");
const { authenticateEmbedRequest } = await import("@playa-os/portal-infra/embed/auth");
const { getStripe } = await import("@/lib/stripe");
const { POST } = await import("./route");

import type { NextRequest } from "next/server";

const mockFindFirst = vi.mocked(db.query.feeTiers.findFirst);
const mockAuth = vi.mocked(authenticateEmbedRequest);
const mockGetStripe = vi.mocked(getStripe);

const AUTHED = { orgId: "org-1", profileId: "profile-1", error: null };
const TIER_ROW = { name: "base_dues", displayName: "Base", amount: "100.00" };
const STRIPE_INTENT = { client_secret: "pi_test_secret_xxx", id: "pi_test" };

const DEFAULT_BODY = { tierId: "base_dues" };

function makeRequest(body: unknown = DEFAULT_BODY) {
  return new Request("https://app.playaos.app/api/embed/v1/dues/intent", {
    method: "POST",
    headers: { "x-camp-key": "pk_live_abc", authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("POST /api/embed/v1/dues/intent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue(AUTHED);
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue(TIER_ROW as any);
    const stripeStub = { paymentIntents: { create: vi.fn().mockResolvedValue(STRIPE_INTENT) } };
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockGetStripe.mockReturnValue(stripeStub as any);
  });

  it("creates a PaymentIntent and returns client_secret", async () => {
    const res = await POST(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { clientSecret: string; amount: number; currency: string; tierId: string };
    expect(body.clientSecret).toBe("pi_test_secret_xxx");
    expect(body.amount).toBe(10000); // $100 in cents
    expect(body.currency).toBe("usd");
    expect(body.tierId).toBe("base_dues");
  });

  it("passes correct metadata to Stripe", async () => {
    const stripe = mockGetStripe();
    await POST(makeRequest());
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ orgId: "org-1", profileId: "profile-1", tierId: "base_dues" }),
      }),
    );
  });

  it("returns 401 when auth fails", async () => {
    mockAuth.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid camp key", status: 401 });
    const res = await POST(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 400 for missing tierId", async () => {
    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it("returns 400 for RV add-on tier IDs (rv_30amp, rv_50amp)", async () => {
    expect((await POST(makeRequest({ tierId: "rv_30amp" }))).status).toBe(400);
    expect((await POST(makeRequest({ tierId: "rv_50amp" }))).status).toBe(400);
  });

  it("returns 400 for invalid JSON body", async () => {
    const req = new Request("https://app.playaos.app/api/embed/v1/dues/intent", {
      method: "POST",
      headers: { "x-camp-key": "pk_live_abc", authorization: "Bearer tok" },
      body: "not-json",
    }) as unknown as NextRequest;
    const res = await POST(req);
    expect(res.status).toBe(400);
  });

  it("returns 404 when tier not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    const res = await POST(makeRequest());
    expect(res.status).toBe(404);
  });

  it("returns 422 for zero-amount tier", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    mockFindFirst.mockResolvedValue({ ...TIER_ROW, amount: "0.00" } as any);
    const res = await POST(makeRequest());
    expect(res.status).toBe(422);
  });

  it("includes CORS headers", async () => {
    const res = await POST(makeRequest());
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
