import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelectWhere = vi.hoisted(() => vi.fn());
const mockUpdateWhere = vi.hoisted(() => vi.fn());
const mockUpdateSet = vi.hoisted(() => vi.fn());

vi.mock("@/lib/drizzle", () => ({
  db: {
    select: () => ({ from: () => ({ where: mockSelectWhere }) }),
    update: () => ({
      set: (...args: unknown[]) => {
        mockUpdateSet(...args);
        return { where: mockUpdateWhere };
      },
    }),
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
    mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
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

  it("writes profileId to userId when payment has no owner (SDK-initiated flow)", async () => {
    const mockPayment = { id: "pay-1", orgId: "org-1", crowdedPaymentId: null, userId: null };
    mockSelectWhere.mockResolvedValue([mockPayment]);

    await processCrowdedPaymentSucceeded({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "pay-crowded-1",
      profileId: "prof-1",
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateSet.mock.calls[0][0]).toMatchObject({ userId: "prof-1" });
  });

  it("does not overwrite userId when payment already has an owner", async () => {
    const mockPayment = { id: "pay-1", orgId: "org-1", crowdedPaymentId: null, userId: "existing-user" };
    mockSelectWhere.mockResolvedValue([mockPayment]);

    await processCrowdedPaymentSucceeded({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "pay-crowded-1",
      profileId: "prof-1",
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateSet.mock.calls[0][0]).not.toHaveProperty("userId");
  });
});
