import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const whereCalls: unknown[] = [];
  /** Rows each successive `select(...)` resolves to, in call order. */
  const results: unknown[][] = [];
  const select = vi.fn(() => {
    const rows = results.shift() ?? [];
    const chain: Record<string, unknown> = {};
    for (const method of ["from", "limit"]) chain[method] = () => chain;
    chain.where = (condition: unknown) => {
      whereCalls.push(condition);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
    chain.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
    return chain;
  });
  const values = vi.fn(async () => undefined);
  return { whereCalls, results, select, values, insert: vi.fn(() => ({ values })), requireScope: vi.fn() };
});

vi.mock("@/lib/finance-payments-scope", () => ({
  requireFinancePaymentsScope: h.requireScope,
  requireFinanceReconciliationScope: vi.fn(),
  toPaymentScope: (scope: { year: number; event: { id: string } }) => ({ year: scope.year, eventId: scope.event.id }),
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select, insert: h.insert } }));
vi.mock("@playa-os/portal-data/payments/admin", () => ({ applyAdminPaymentOperation: vi.fn() }));
vi.mock("@playa-os/portal-data/payments/dues-scope", () => ({
  applyProfileLifecycle: vi.fn().mockResolvedValue(true),
  lockProfileForLifecycle: vi.fn().mockResolvedValue("active"),
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ profileHasAdminRole: vi.fn() }));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: { DISCOUNT_APPLIED: "discount_applied" },
  track: vi.fn(),
}));
vi.mock("@playa-os/portal-data/billing/refund-ledger", () => ({ buildRefundablePaymentOptions: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/client", () => ({ GivebutterClient: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/credentials", () => ({ getGivebutterSecrets: vi.fn() }));
vi.mock("@playa-os/portal-data/givebutter/verify-refund", () => ({ requireVerifiedGivebutterRefund: vi.fn() }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminPayments: vi.fn() } }));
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

import { applyDiscount } from "./actions";

const EVENT = { kind: "event", year: 2026, event: { id: "event-1", status: "published" } };
const sqlOf = (condition: unknown) => new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);

describe("applyDiscount on an event", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.whereCalls.length = 0;
    h.results.length = 0;
    h.requireScope.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", scope: EVENT });
  });

  it("counts only visible participation, so a cancelled or declined member gets no event discount", async () => {
    h.results.push([{ id: "code-1" }], [{ id: "participation-1" }]);

    expect(await applyDiscount("token-a", "member-1", "code-1")).toEqual({ success: true, data: undefined });

    const participation = sqlOf(h.whereCalls[1]);
    expect(participation.sql).toContain('"event_participations"."status" in');
    expect(participation.params).toEqual(expect.arrayContaining(["pending", "confirmed", "waitlisted"]));
    expect(participation.params).not.toContain("cancelled");
    expect(participation.params).not.toContain("declined");
  });

  it("refuses a member with no visible participation before inserting", async () => {
    h.results.push([{ id: "code-1" }], []);

    const result = await applyDiscount("token-a", "member-1", "code-1");

    expect(result).toEqual({ success: false, error: "This member does not take part in this event" });
    expect(h.insert).not.toHaveBeenCalled();
  });
});
