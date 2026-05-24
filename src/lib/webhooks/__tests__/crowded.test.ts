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

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logWarning: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn(),
}));

import { logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";

import {
  processCrowdedApplicationApproved,
  processCrowdedApplicationRejected,
  processCrowdedPaymentFailed,
  processCrowdedPaymentSucceeded,
  processCrowdedRefundProcessed,
} from "../crowded";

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

describe("processCrowdedPaymentFailed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
  });

  it("returns early when no payment matches the intent", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await processCrowdedPaymentFailed({
      crowdedIntentId: "missing",
      crowdedPaymentId: "x",
    });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith("No payment found for Crowded intent", expect.anything());
  });

  it("marks payment as failed when a row exists", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "pay-1", orgId: "org-1" }]);

    await processCrowdedPaymentFailed({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "crowded-p",
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateSet.mock.calls[0][0]).toEqual({ paymentStatus: "failed" });
  });
});

describe("processCrowdedRefundProcessed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
  });

  it("returns early when no payment matches the intent", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await processCrowdedRefundProcessed({
      crowdedIntentId: "missing",
      crowdedPaymentId: "x",
    });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith("No payment found for Crowded intent on refund", expect.anything());
  });

  it("marks payment as refunded when a row exists", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "pay-1", orgId: "org-1" }]);

    await processCrowdedRefundProcessed({
      crowdedIntentId: "intent-1",
      crowdedPaymentId: "crowded-p",
    });

    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpdateSet.mock.calls[0][0]).toMatchObject({
      paymentStatus: "refunded",
    });
    expect(mockUpdateSet.mock.calls[0][0]).toHaveProperty("refundedAt");
  });
});

describe("processCrowdedApplicationApproved", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
  });

  it("returns early when no org matches the chapter", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await processCrowdedApplicationApproved({ crowdedChapterId: "ch-missing" });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith(
      "No org found for Crowded chapter on application.approved",
      expect.anything(),
    );
  });

  it("sets crowdedStatus to active when org exists", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "org-1", crowdedChapterId: "ch-1" }]);

    await processCrowdedApplicationApproved({ crowdedChapterId: "ch-1" });

    expect(mockUpdateSet.mock.calls[0][0]).toEqual({ crowdedStatus: "active" });
    expect(logInfo).toHaveBeenCalledWith("Crowded application approved", expect.anything());
  });
});

describe("processCrowdedApplicationRejected", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockUpdateSet.mockReturnValue({ where: mockUpdateWhere });
  });

  it("returns early when no org matches the chapter", async () => {
    mockSelectWhere.mockResolvedValue([]);

    await processCrowdedApplicationRejected({ crowdedChapterId: "ch-x", rejectionReason: "nope" });

    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(logWarning).toHaveBeenCalledWith(
      "No org found for Crowded chapter on application.rejected",
      expect.anything(),
    );
  });

  it("sets crowdedStatus to rejected when org exists", async () => {
    mockSelectWhere.mockResolvedValue([{ id: "org-2", crowdedChapterId: "ch-2" }]);

    await processCrowdedApplicationRejected({
      crowdedChapterId: "ch-2",
      rejectionReason: "Incomplete docs",
    });

    expect(mockUpdateSet.mock.calls[0][0]).toEqual({ crowdedStatus: "rejected" });
    expect(logInfo).toHaveBeenCalledWith(
      "Crowded application rejected",
      expect.objectContaining({
        extra: expect.objectContaining({ orgId: "org-2", reason: "Incomplete docs" }),
      }),
    );
  });
});
