import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const balanceMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  getMemberDuesBalance: (...a: unknown[]) => balanceMock(...a),
}));
const scopeMock = vi.hoisted(() => vi.fn());
vi.mock("../../../lib/event-scope", () => ({
  resolveEmbedYearedEventScope: (...a: unknown[]) => scopeMock(...a),
}));

import { EventRequiredError, ValidationError } from "../../../lib/errors";
import { errorHandler } from "../../../middleware/error-handler";
import { embedDues } from "../dues";

embedDues.onError(errorHandler);

const EVENT_ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  auth.fn.mockReset();
  balanceMock.mockReset();
  scopeMock.mockReset();
  auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "prof-1", ip: "1.2.3.4", error: null });
  scopeMock.mockResolvedValue({ kind: "annual", year: 2026 });
});

describe("GET /api/embed/v1/dues/me", () => {
  it("returns the caller's own annual dues status when the active year has no event", async () => {
    balanceMock.mockResolvedValue({
      year: 2026,
      eventId: null,
      paymentStatus: "paid",
      amountOwed: "100.00",
      amountPaid: "100.00",
      balance: "0.00",
    });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      paymentStatus: "paid",
      year: 2026,
      amountOwed: "100.00",
      amountPaid: "100.00",
      balance: "0.00",
    });
    expect(scopeMock).toHaveBeenCalledWith("org-1", {});
    expect(balanceMock).toHaveBeenCalledWith("org-1", "prof-1", { year: 2026 });
  });

  it("reads the event balance when the active year resolves to one event", async () => {
    scopeMock.mockResolvedValue({ kind: "event", year: 2026, event: { id: EVENT_ID } });
    balanceMock.mockResolvedValue({
      year: 2026,
      eventId: EVENT_ID,
      paymentStatus: "partial",
      amountOwed: "500.00",
      amountPaid: "200.00",
      balance: "300.00",
    });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ paymentStatus: "partial", year: 2026, amountPaid: "200.00" });
    expect(balanceMock).toHaveBeenCalledWith("org-1", "prof-1", { year: 2026, eventId: EVENT_ID });
  });

  it("409 EVENT_REQUIRED when the active year matches several events", async () => {
    scopeMock.mockRejectedValue(new EventRequiredError(2026, []));
    const res = await embedDues.request("/me");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it("400 when the org has no configured active camp year", async () => {
    scopeMock.mockRejectedValue(new ValidationError("Specify eventId or year: no active camp year is configured"));
    const res = await embedDues.request("/me");
    expect(res.status).toBe(400);
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it("401 when auth fails", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "Invalid or expired token", status: 401 });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
    expect(scopeMock).not.toHaveBeenCalled();
  });

  it("401 when the token is anonymous (no profileId)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, ip: "1.2.3.4", error: null });
    const res = await embedDues.request("/me");
    expect(res.status).toBe(401);
  });

  it("returns null fields when the member has no balance in that scope", async () => {
    balanceMock.mockResolvedValue(undefined);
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
