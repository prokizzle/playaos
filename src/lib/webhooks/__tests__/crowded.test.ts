import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({ set: () => ({ where: mockUpdateWhere }) }),
  },
}));

vi.mock("@/lib/errors/logger", () => ({
  logWarning: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn(),
}));

import { processCrowdedPaymentSucceeded } from "../crowded";

describe("processCrowdedPaymentSucceeded", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("updates payment_status to succeeded and stores crowded_payment_id", async () => {
    const mockPayment = { id: "pay-1", orgId: "org-1", crowdedPaymentId: null };
    mockSelectWhere.mockResolvedValue([mockPayment]);

    await processCrowdedPaymentSucceeded({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "pay-crowded-1",
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("is idempotent — no-ops if crowded_payment_id already set", async () => {
    const mockPayment = { id: "pay-1", orgId: "org-1", crowdedPaymentId: "pay-crowded-1" };
    mockSelectWhere.mockResolvedValue([mockPayment]);

    await processCrowdedPaymentSucceeded({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "pay-crowded-1",
    });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("returns early if no matching payment found", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await expect(
      processCrowdedPaymentSucceeded({
        crowdedIntentId: "unknown",
        crowdedPaymentId: "p",
      }),
    ).resolves.not.toThrow();

    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});
