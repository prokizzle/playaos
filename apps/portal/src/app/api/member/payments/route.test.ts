import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ balance: vi.fn(), history: vi.fn(), auth: vi.fn() }));

vi.mock("@playa-os/portal-infra/api/auth", () => ({
  getAuthenticatedUser: m.auth,
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: <T>(data: T, status = 200) => Response.json(data, { status }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-data/payments/dues-scope", async () => {
  class DuesEventRequiredError extends Error {
    constructor(
      readonly year: number,
      readonly candidateEventIds: string[],
    ) {
      super(`${year} has more than one event.`);
    }
  }
  return { DuesEventRequiredError, getActiveYearDuesBalance: m.balance };
});
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: () => ({ orderBy: m.history }) }) }) },
}));

const { DuesEventRequiredError } = await import("@playa-os/portal-data/payments/dues-scope");
const { GET } = await import("./route");

const request = () => new Request("http://localhost/api/member/payments") as unknown as NextRequest;

beforeEach(() => {
  vi.resetAllMocks();
  m.auth.mockResolvedValue({ user: { id: "user-1", orgId: "org-1" }, error: null });
  m.history.mockResolvedValue([]);
});

describe("GET /api/member/payments", () => {
  it("returns the active year's balance from the resolved ledger", async () => {
    m.balance.mockResolvedValue({ paymentStatus: "partial", amountOwed: "300", amountPaid: "100" });
    const res = await GET(request());
    expect(res.status).toBe(200);
    expect(m.balance).toHaveBeenCalledWith("org-1", "user-1");
    expect((await res.json()).status).toEqual({
      paymentStatus: "partial",
      amountOwed: "300",
      amountPaid: "100",
      remaining: 200,
    });
  });

  it("answers an ambiguous active year with 409 EVENT_REQUIRED, like /api/v1/dues", async () => {
    m.balance.mockRejectedValue(new DuesEventRequiredError(2026, ["event-1", "event-2"]));
    const res = await GET(request());
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "2026 has more than one event.",
      code: "EVENT_REQUIRED",
      details: { year: 2026, candidateEventIds: ["event-1", "event-2"] },
    });
  });
});
