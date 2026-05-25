import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetPlatformUser, mockFindFirst, mockGetOrCreate, mockSessionCreate, mockGetAppUrl } = vi.hoisted(() => ({
  mockGetPlatformUser: vi.fn(),
  mockFindFirst: vi.fn(),
  mockGetOrCreate: vi.fn(),
  mockSessionCreate: vi.fn(),
  mockGetAppUrl: vi.fn(),
}));

vi.mock("@/lib/auth/platform", () => ({ getPlatformUser: mockGetPlatformUser }));

vi.mock("@/lib/drizzle", () => ({
  db: { query: { organizations: { findFirst: mockFindFirst } } },
}));

vi.mock("@/lib/billing/get-or-create-stripe-customer", () => ({
  getOrCreateStripeCustomer: mockGetOrCreate,
}));

vi.mock("@/lib/stripe", () => ({
  getStripe: () => ({ checkout: { sessions: { create: mockSessionCreate } } }),
}));

vi.mock("@/lib/app-url", () => ({ getAppUrl: mockGetAppUrl }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { POST } from "./route";

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/billing/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as Parameters<typeof POST>[0];
}

const VALID_BODY = { planId: "camp", interval: "monthly", orgId: "00000000-0000-4000-8000-000000000001" };

describe("POST /api/billing/checkout", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    mockGetPlatformUser.mockReset();
    mockFindFirst.mockReset();
    mockGetOrCreate.mockReset();
    mockSessionCreate.mockReset();
    mockGetAppUrl.mockReturnValue("http://localhost:3100");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 401 when not authenticated", async () => {
    mockGetPlatformUser.mockResolvedValue(null);

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid body", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });

    const res = await POST(makeRequest({ planId: "invalid", interval: "monthly", orgId: "not-a-uuid" }));

    expect(res.status).toBe(400);
  });

  it("returns 503 when price env var is not configured", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "");

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(503);
  });

  it("returns 503 when app URL is not configured", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    mockFindFirst.mockResolvedValue({ ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010" });
    mockGetAppUrl.mockReturnValue("");
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_monthly");

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(503);
  });

  it("returns 404 when org does not belong to user", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    mockFindFirst.mockResolvedValue({ ownerSupabaseUserId: "00000000-0000-4000-8000-000000000011" });
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_monthly");

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(404);
  });

  it("returns checkout session URL for valid request", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    mockFindFirst.mockResolvedValue({ ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010" });
    mockGetOrCreate.mockResolvedValue("cus_test");
    mockSessionCreate.mockResolvedValue({ url: "https://checkout.stripe.com/session/abc" });
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_monthly");

    const res = await POST(makeRequest(VALID_BODY));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.url).toBe("https://checkout.stripe.com/session/abc");
    expect(mockSessionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_test",
        mode: "subscription",
        line_items: [{ price: "price_camp_monthly", quantity: 1 }],
      }),
    );
  });

  it("returns 502 when Stripe session has no URL", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    mockFindFirst.mockResolvedValue({ ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010" });
    mockGetOrCreate.mockResolvedValue("cus_test");
    mockSessionCreate.mockResolvedValue({ url: null });
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_monthly");

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(502);
  });

  it("returns 500 when Stripe throws", async () => {
    mockGetPlatformUser.mockResolvedValue({ id: "00000000-0000-4000-8000-000000000010" });
    mockFindFirst.mockResolvedValue({ ownerSupabaseUserId: "00000000-0000-4000-8000-000000000010" });
    mockGetOrCreate.mockRejectedValue(new Error("Stripe error"));
    vi.stubEnv("STRIPE_PRICE_CAMP_MONTHLY", "price_camp_monthly");

    const res = await POST(makeRequest(VALID_BODY));

    expect(res.status).toBe(500);
  });
});
