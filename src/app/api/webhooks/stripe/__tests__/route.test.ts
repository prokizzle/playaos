import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockConstructEvent = vi.fn();
const mockProcessStripeEvent = vi.fn();

vi.mock("@/lib/stripe", () => ({
  getStripe: vi.fn(() => ({ webhooks: { constructEvent: mockConstructEvent } })),
}));
vi.mock("@/lib/webhooks/stripe", () => ({ processStripeEvent: mockProcessStripeEvent }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

const WEBHOOK_SECRET = "whsec_test";

function makeRequest(rawBody: string, signature = "t=1,v1=valid") {
  return new NextRequest("http://localhost/api/webhooks/stripe", {
    method: "POST",
    body: rawBody,
    headers: {
      "stripe-signature": signature,
      "content-type": "application/json",
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", WEBHOOK_SECRET);
});

describe("POST /api/webhooks/stripe", () => {
  it("returns 500 when STRIPE_WEBHOOK_SECRET is not set", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    const { POST } = await import("../route");
    const res = await POST(makeRequest("{}"));
    expect(res.status).toBe(500);
  });

  it("returns 400 on invalid signature", async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error("Invalid signature");
    });
    const { POST } = await import("../route");
    const res = await POST(makeRequest("{}", "bad"));
    expect(res.status).toBe(400);
    expect(mockProcessStripeEvent).not.toHaveBeenCalled();
  });

  it("returns 200 and processes a verified event", async () => {
    const event = { id: "evt_1", type: "checkout.session.completed", data: { object: {} } };
    mockConstructEvent.mockReturnValue(event);
    mockProcessStripeEvent.mockResolvedValue({ processed: true });

    const { POST } = await import("../route");
    const res = await POST(makeRequest(JSON.stringify(event)));

    expect(res.status).toBe(200);
    expect(mockProcessStripeEvent).toHaveBeenCalledWith(event);
  });

  it("returns 500 if processing throws", async () => {
    mockConstructEvent.mockReturnValue({ id: "evt_2", type: "x", data: { object: {} } });
    mockProcessStripeEvent.mockRejectedValue(new Error("boom"));

    const { POST } = await import("../route");
    const res = await POST(makeRequest("{}"));
    expect(res.status).toBe(500);
  });

  it("uses raw body, not parsed JSON", async () => {
    const raw = '{"id":"evt_3","type":"x"}';
    mockConstructEvent.mockReturnValue({ id: "evt_3", type: "x", data: { object: {} } });
    mockProcessStripeEvent.mockResolvedValue({ processed: true });

    const { POST } = await import("../route");
    await POST(makeRequest(raw));

    expect(mockConstructEvent).toHaveBeenCalledWith(raw, expect.any(String), WEBHOOK_SECRET);
  });
});
