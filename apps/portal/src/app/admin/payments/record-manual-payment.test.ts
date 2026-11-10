import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * recordManualPayment is a thin adapter over the portal-data `manual_payment` writer
 * (playa-0i3qp.11.3.16). The writer owns the ledger rows, the participant check and activation,
 * and `packages/portal-data/src/payments/admin.test.ts` covers them. This file pins what the
 * adapter itself decides:
 *
 *  - The ledger. It re-authorizes the scope token the page rendered and files the payment in that
 *    scope: the event's ledger, or the year's annual one. Never the event cookie, never the clock.
 *  - The gate. A caller the reconciliation scope refuses writes nothing.
 *  - The input. A malformed form never reaches the writer, so NaN never lands in a numeric column.
 *  - Who pays and who is covered. The payer and recipient go to the writer unchanged.
 */

const h = vi.hoisted(() => ({
  mockRequireReconciliationScope: vi.fn(),
  mockApply: vi.fn(),
  mockTrack: vi.fn(),
}));

vi.mock("@/lib/finance-payments-scope", () => ({
  requireFinanceReconciliationScope: h.mockRequireReconciliationScope,
  requireFinancePaymentsScope: vi.fn(),
  toPaymentScope: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" && scope.event ? { year: scope.year, eventId: scope.event.id } : { year: scope.year },
}));

vi.mock("@playa-os/portal-data/payments/admin", () => ({ applyAdminPaymentOperation: h.mockApply }));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  applyProfileLifecycle: vi.fn().mockResolvedValue(true),
  lockProfileForLifecycle: vi.fn().mockResolvedValue("active"),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ profileHasAdminRole: vi.fn() }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { MANUAL_PAYMENT_RECORDED: "manual_payment_recorded" },
  track: h.mockTrack,
}));
vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({ buildRefundablePaymentOptions: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({ GivebutterClient: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({ getGivebutterSecrets: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: vi.fn() }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminPayments: vi.fn(), adminProfiles: vi.fn() },
}));
vi.mock("@playa-os/portal-infra/db/errors", async (importOriginal) => ({
  // Partial: the error boundary also reads isLockConflict from this module.
  ...(await importOriginal<typeof import("@playa-os/portal-infra/db/errors")>()),
  isUniqueViolation: vi.fn(() => false),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logInfo: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  },
}));

import { recordManualPayment } from "./actions";

const ANNUAL = { kind: "annual", year: 2019 };
const EVENT = { kind: "event", year: 2026, event: { id: "event-1", status: "archived" } };
const VALID = { user_id: "payer-1", amount: "250", method: "cash", notes: "paid at the meeting" };

function form(fields: Record<string, string | null>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== null) fd.set(k, v);
  return fd;
}

describe("recordManualPayment", () => {
  beforeEach(() => {
    h.mockRequireReconciliationScope.mockReset();
    h.mockApply.mockReset();
    h.mockTrack.mockReset();
    h.mockRequireReconciliationScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: ANNUAL });
    h.mockApply.mockResolvedValue({ success: true, paymentId: "payment-1" });
  });

  describe("gating and validation", () => {
    it("re-authorizes the scope token the page rendered", async () => {
      await recordManualPayment("token-a", form(VALID));

      expect(h.mockRequireReconciliationScope).toHaveBeenCalledWith("token-a");
    });

    it("writes nothing when the scope gate refuses the caller", async () => {
      h.mockRequireReconciliationScope.mockRejectedValue(new Error("Finance role required"));

      const result = await recordManualPayment("token-a", form(VALID));

      expect(result.success).toBe(false);
      expect(h.mockApply).not.toHaveBeenCalled();
    });

    it.each([
      ["a missing payer", { ...VALID, user_id: null }],
      ["a missing payment method", { ...VALID, method: null }],
      // A bare parseFloat would yield NaN, and NaN.toString() puts "NaN" into a numeric column.
      ["a non-numeric amount", { ...VALID, amount: "not a number" }],
      ["a zero amount", { ...VALID, amount: "0" }],
      ["a negative amount", { ...VALID, amount: "-50" }],
    ])("rejects %s before any write", async (_label, fields) => {
      const result = await recordManualPayment("token-a", form(fields));

      expect(result.success).toBe(false);
      expect(h.mockApply).not.toHaveBeenCalled();
    });
  });

  describe("the ledger", () => {
    it("files an annual scope's payment under the scope's year, not the server clock", async () => {
      await recordManualPayment("token-a", form(VALID));

      expect(h.mockApply).toHaveBeenCalledWith("org-1", "admin-1", expect.anything(), { year: 2019 });
    });

    it("files an event scope's payment on that event, archived included", async () => {
      // Money arrives after an event ends, so reconciliation stays open on an archived event.
      h.mockRequireReconciliationScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: EVENT });

      const result = await recordManualPayment("token-b", form(VALID));

      expect(result.success).toBe(true);
      expect(h.mockApply).toHaveBeenCalledWith("org-1", "admin-1", expect.anything(), {
        year: 2026,
        eventId: "event-1",
      });
    });

    it("surfaces the writer's refusal, e.g. a recipient outside the event", async () => {
      h.mockApply.mockRejectedValue(new Error("Member does not participate in this event"));

      const result = await recordManualPayment("token-a", form(VALID));

      expect(result).toEqual({ success: false, error: "Member does not participate in this event" });
      expect(h.mockTrack).not.toHaveBeenCalled();
    });
  });

  describe("payer and recipient", () => {
    it("hands a self-payment to the writer with no recipient", async () => {
      await recordManualPayment("token-a", form(VALID));

      expect(h.mockApply.mock.calls[0]?.[2]).toEqual({
        action: "manual_payment",
        payerId: "payer-1",
        paidForUserId: null,
        amount: 250,
        method: "cash",
        notes: "paid at the meeting",
      });
      expect(h.mockTrack).toHaveBeenCalledWith("payer-1", "manual_payment_recorded", { amount: 250, method: "cash" });
    });

    it("hands the covered member as the recipient when one member pays for another", async () => {
      await recordManualPayment("token-a", form({ ...VALID, paid_for_user_id: "member-2" }));

      expect(h.mockApply.mock.calls[0]?.[2]).toMatchObject({ payerId: "payer-1", paidForUserId: "member-2" });
      expect(h.mockTrack).toHaveBeenCalledWith("member-2", "manual_payment_recorded", expect.anything());
    });

    it("sends an empty note so the writer uses its stock description", async () => {
      await recordManualPayment("token-a", form({ ...VALID, notes: null }));

      expect(h.mockApply.mock.calls[0]?.[2]).toMatchObject({ notes: "" });
    });
  });
});
