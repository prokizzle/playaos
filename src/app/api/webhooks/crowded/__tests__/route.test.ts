import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHmac } from "node:crypto";

vi.mock("@/lib/webhooks/crowded");
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

const WEBHOOK_SECRET = "test-crowded-secret";

function makeRequest(body: object, overrideSignature?: string) {
  const raw = JSON.stringify(body);
  const sig = overrideSignature ?? createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");
  return new NextRequest("http://localhost/api/webhooks/crowded", {
    method: "POST",
    body: raw,
    headers: {
      "x-crowded-signature": sig,
      "content-type": "application/json",
    },
  });
}

beforeEach(() => {
  vi.stubEnv("CROWDED_WEBHOOK_SECRET", WEBHOOK_SECRET);
});

describe("POST /api/webhooks/crowded", () => {
  it("returns 401 for invalid signature", async () => {
    const { POST } = await import("../route");
    const req = makeRequest({ event: "payment.succeeded" }, "bad-sig");
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 200 for valid signature", async () => {
    const { POST } = await import("../route");
    const req = makeRequest({
      event: "payment.succeeded",
      crowded_intent_id: "intent-1",
      crowded_payment_id: "pay-1",
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it("returns 500 if CROWDED_WEBHOOK_SECRET not set", async () => {
    vi.stubEnv("CROWDED_WEBHOOK_SECRET", "");
    const { POST } = await import("../route");
    const req = makeRequest({ event: "payment.succeeded" });
    const res = await POST(req);
    expect(res.status).toBe(500);
  });
});
