import { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logInfo: vi.fn(),
  logWarning: vi.fn(),
}));

const SECRET = "zapier-bridge-secret";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ZAPIER_WEBHOOK_SECRET", SECRET);
  mockUpdateWhere.mockResolvedValue(undefined);
});

function makeRequest(body: object, overrideAuth?: string) {
  return new NextRequest("http://localhost/api/webhooks/zapier-payment", {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      authorization: overrideAuth ?? `Bearer ${SECRET}`,
    },
  });
}

describe("POST /api/webhooks/zapier-payment", () => {
  it("returns 401 without valid Bearer token", async () => {
    const { POST } = await import("../route");
    const req = makeRequest(
      {
        provider: "givebutter",
        email: "test@camp.com",
        amount: "100",
        status: "succeeded",
        orgId: "00000000-0000-4000-8000-000000000001",
      },
      "bad",
    );
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("returns 422 for invalid body", async () => {
    const { POST } = await import("../route");
    const req = makeRequest({ provider: "givebutter" }); // missing required fields
    const res = await POST(req);
    expect(res.status).toBe(422);
  });

  it("returns 200 for valid payload when member and payment found", async () => {
    // First select: profiles lookup → member found
    // Second select: payments lookup → payment found
    mockSelectWhere
      .mockResolvedValueOnce([{ id: "profile-1" }])
      .mockResolvedValueOnce([
        { id: "pay-1", orgId: "00000000-0000-4000-8000-000000000001", paymentStatus: "pending" },
      ]);

    const { POST } = await import("../route");
    const req = makeRequest({
      provider: "givebutter",
      email: "member@camp.com",
      amount: "250",
      status: "succeeded",
      orgId: "00000000-0000-4000-8000-000000000001",
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
  });
});
