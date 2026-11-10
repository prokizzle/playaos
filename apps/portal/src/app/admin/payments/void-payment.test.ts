import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * voidManualPayment (playa-0i3qp.11.78): the portal action is a thin adapter. It re-authorizes the
 * rendered scope through the reconciliation entry (an archived event resolves, as for recording or
 * refunding the payment), validates the form, and hands the ledger and acting admin to the
 * portal-data writer, which owns the locks and the balance check.
 */

const h = vi.hoisted(() => ({
  scope: vi.fn(),
  write: vi.fn(),
  track: vi.fn(),
  invalidate: { adminPayments: vi.fn(), adminProfiles: vi.fn() },
}));

vi.mock("@/lib/finance-payments-scope", () => ({
  requireFinanceReconciliationScope: h.scope,
  requireFinancePaymentsScope: vi.fn(),
  toPaymentScope: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? { year: scope.year, eventId: scope.event?.id } : { year: scope.year },
}));
vi.mock("@playa-os/portal-data/payments/void-payment", () => ({ voidManualPayment: h.write }));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ applyAdminPaymentOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({ applyProfileLifecycle: vi.fn() }));
vi.mock("@playa-os/portal-data/payments/refund-locks", () => ({ lockMemberRefund: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ profileHasAdminRole: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { MANUAL_PAYMENT_VOIDED: "Manual Payment Voided" },
  track: h.track,
}));
vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({ buildRefundablePaymentOptions: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({ GivebutterClient: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({ getGivebutterSecrets: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: vi.fn() }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: h.invalidate }));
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

const { voidManualPayment } = await import("./actions");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}
const VALID = { member_id: "member-1", payment_id: "pay-1", reason: "Check bounced", notes: " NSF " };

beforeEach(() => {
  vi.resetAllMocks();
  h.scope.mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-1",
    scope: { kind: "event", year: 2041, event: { id: "event-1", status: "archived" } },
  });
  h.write.mockResolvedValue({ voidPaymentId: "void-1", amount: 250, demoted: true });
});

describe("voidManualPayment action (playa-0i3qp.11.78)", () => {
  it("voids through the reconciliation scope, so an archived event's ledger stays correctable", async () => {
    await expect(voidManualPayment("token", form(VALID))).resolves.toEqual({ success: true, data: undefined });
    expect(h.scope).toHaveBeenCalledWith("token");
    expect(h.write).toHaveBeenCalledWith({
      orgId: "org-1",
      actorProfileId: "admin-1",
      memberId: "member-1",
      paymentId: "pay-1",
      ledger: { year: 2041, eventId: "event-1" },
      reason: "Check bounced",
      notes: "NSF",
      revertStatus: true,
    });
    expect(h.invalidate.adminPayments).toHaveBeenCalled();
    expect(h.track).toHaveBeenCalledWith("member-1", "Manual Payment Voided", { amount: 250, revertStatus: true });
  });

  it("passes the admin's choice not to demote", async () => {
    await voidManualPayment("token", form({ ...VALID, revert_status: "false" }));
    expect(h.write).toHaveBeenCalledWith(expect.objectContaining({ revertStatus: false }));
  });

  it.each([
    ["no reason", { ...VALID, reason: "  " }, "Reason is required"],
    ["no payment", { ...VALID, payment_id: "" }, "Payment is required"],
  ])("refuses %s before writing", async (_name, fields, message) => {
    await expect(voidManualPayment("token", form(fields))).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining(message),
    });
    expect(h.write).not.toHaveBeenCalled();
  });

  it("reports the writer's refusal without invalidating caches", async () => {
    h.write.mockRejectedValue(new Error("This payment has nothing left to void for this member"));
    await expect(voidManualPayment("token", form(VALID))).resolves.toMatchObject({ success: false });
    expect(h.invalidate.adminPayments).not.toHaveBeenCalled();
  });
});
