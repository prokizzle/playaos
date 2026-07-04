import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const getDuesStatusMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({ getDuesStatus: (...a: unknown[]) => getDuesStatusMock(...a) }));

import { embedDues } from "../dues";

beforeEach(() => {
  auth.fn.mockReset();
  getDuesStatusMock.mockReset();
});

describe("GET /api/embed/v1/dues/me", () => {
  it("returns the caller's own dues status", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", ip: "1.2.3.4", error: null });
    getDuesStatusMock.mockResolvedValue([
      {
        userId: "prof-1",
        year: 2026,
        paymentStatus: "paid",
        amountOwed: "100.00",
        amountPaid: "100.00",
        balance: "0.00",
      },
    ]);
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      paymentStatus: "paid",
      year: 2026,
      amountOwed: "100.00",
      amountPaid: "100.00",
      balance: "0.00",
    });
    expect(getDuesStatusMock).toHaveBeenCalledWith("org-1", { userId: "prof-1" });
  });

  it("401 when auth fails", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid or expired token", status: 401 });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
  });

  it("401 when the token is anonymous (no profileId)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
  });

  it("returns null paymentStatus when the member has no dues row", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", ip: "1.2.3.4", error: null });
    getDuesStatusMock.mockResolvedValue([]);
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      paymentStatus: null,
      year: null,
      amountOwed: null,
      amountPaid: null,
      balance: null,
    });
  });
});
