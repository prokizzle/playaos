import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const h = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  getRequestEventScope: vi.fn(),
  resolveRenderedEventScope: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.requireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.getRequestEventScope,
  resolveRenderedEventScope: h.resolveRenderedEventScope,
}));

import {
  getFinanceOrgCaller,
  getFinancePaymentsPageScope,
  requireFinanceOrgCaller,
  requireFinancePaymentsScope,
  requireFinanceReconciliationScope,
  toPaymentScope,
} from "./finance-payments-scope";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const ctx = { orgId: "org-1", profileId: "p-1", userId: "u-1", role: "member" };
const eventScope = (status: "published" | "archived" = "published") => eventScopeFixture({ id: EVENT_A, status });
/** A finance delegate is scoped as an organizer for the manage check (financeScopeActor). */
const ELEVATED = { orgId: "org-1", profileId: "p-1", role: "admin" };

beforeEach(() => {
  h.requireAdminContext.mockReset().mockResolvedValue(ctx);
  h.hasAdminRole.mockReset().mockResolvedValue(true);
  h.getRequestEventScope.mockReset().mockResolvedValue(eventScope());
  h.resolveRenderedEventScope.mockReset().mockResolvedValue(eventScope());
});

describe("finance payments gate", () => {
  it("admits a finance delegate and resolves the rendered token for the manage check", async () => {
    expect(await requireFinancePaymentsScope(EVENT_A)).toEqual({
      orgId: "org-1",
      profileId: "p-1",
      scope: eventScope(),
    });
    expect(h.hasAdminRole).toHaveBeenCalledWith("finance");
    expect(h.resolveRenderedEventScope).toHaveBeenCalledWith(ELEVATED, EVENT_A, "manage");
  });

  it("refuses a delegate without the finance role, before resolving any scope", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(requireFinancePaymentsScope(EVENT_A)).rejects.toThrow("Finance role required");
    await expect(requireFinanceReconciliationScope(EVENT_A)).rejects.toThrow("Finance role required");
    expect(await getFinancePaymentsPageScope()).toBeNull();
    expect(h.resolveRenderedEventScope).not.toHaveBeenCalled();
    expect(h.getRequestEventScope).not.toHaveBeenCalled();
  });

  it("refuses a plain member at the admin gate", async () => {
    h.requireAdminContext.mockRejectedValue(new Error("Admin access required"));

    await expect(requireFinanceReconciliationScope(EVENT_A)).rejects.toThrow("Admin access required");
    expect(h.hasAdminRole).not.toHaveBeenCalled();
  });

  it("resolves the page scope with the same elevated actor", async () => {
    expect(await getFinancePaymentsPageScope()).toEqual({ orgId: "org-1", userId: "u-1", scope: eventScope() });
    expect(h.getRequestEventScope).toHaveBeenCalledWith(ELEVATED, "manage");
  });
});

describe("org-wide finance gate (playa-0i3qp.11.69)", () => {
  it("admits a finance delegate without resolving any event scope", async () => {
    expect(await requireFinanceOrgCaller()).toEqual({ orgId: "org-1", profileId: "p-1" });
    expect(await getFinanceOrgCaller()).toEqual({ orgId: "org-1", profileId: "p-1" });
    expect(h.hasAdminRole).toHaveBeenCalledWith("finance");
    expect(h.resolveRenderedEventScope).not.toHaveBeenCalled();
    expect(h.getRequestEventScope).not.toHaveBeenCalled();
  });

  it("refuses an admin delegate without the finance role", async () => {
    h.hasAdminRole.mockResolvedValue(false);

    await expect(requireFinanceOrgCaller()).rejects.toThrow("Finance role required");
    expect(await getFinanceOrgCaller()).toBeNull();
  });

  it("refuses a plain member at the admin gate, before checking the finance role", async () => {
    h.requireAdminContext.mockRejectedValue(new Error("Admin access required"));

    await expect(requireFinanceOrgCaller()).rejects.toThrow("Admin access required");
    await expect(getFinanceOrgCaller()).rejects.toThrow("Admin access required");
    expect(h.hasAdminRole).not.toHaveBeenCalled();
  });
});

describe("archived events", () => {
  it("refuses configuration writes but keeps reconciliation open", async () => {
    // The central resolver (ADR-132): default write access refuses an archived event.
    h.resolveRenderedEventScope.mockImplementation(async (_actor, _token, _op, options?: { access?: string }) => {
      if (options?.access !== "read") throw new EventReadOnlyError();
      return eventScope("archived");
    });

    await expect(requireFinancePaymentsScope(EVENT_A)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect((await requireFinanceReconciliationScope(EVENT_A)).scope).toEqual(eventScope("archived"));
    expect(h.resolveRenderedEventScope.mock.calls[0]).toHaveLength(3);
    expect(h.resolveRenderedEventScope.mock.calls[1]?.[3]).toEqual({ access: "read" });
  });
});

describe("toPaymentScope", () => {
  it("maps an event to its ledger and an annual scope to its year, never the clock", () => {
    expect(toPaymentScope(eventScope())).toEqual({ year: 2026, eventId: EVENT_A });
    expect(toPaymentScope({ kind: "annual", year: 2019 })).toEqual({ year: 2019 });
  });
});

describe("requireFinanceReconciliationScope callers", () => {
  // The read entry opens archived events, so a configuration write must never reach it.
  const PORTAL_SRC = join(__dirname, "..");
  const PAYMENTS_ACTIONS = "app/admin/payments/actions.ts";

  it("is used only by the payments actions", () => {
    const callers = (readdirSync(PORTAL_SRC, { recursive: true }) as string[])
      .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
      .filter((name) => readFileSync(join(PORTAL_SRC, name), "utf8").includes("requireFinanceReconciliationScope"))
      .map((name) => name.split("\\").join("/"))
      .sort();
    expect(callers).toEqual([PAYMENTS_ACTIONS, "lib/finance-payments-scope.ts"]);
  });

  // A void corrects a manual payment recorded by mistake: reconciliation, like the two it undoes
  // (playa-0i3qp.11.78).
  it("is called only from the reconciliation actions, recordManualPayment, recordRefund and voidManualPayment", () => {
    const source = readFileSync(join(PORTAL_SRC, PAYMENTS_ACTIONS), "utf8");
    const callers = source
      .split(/^export async function /m)
      .slice(1)
      .filter((body) => body.includes("requireFinanceReconciliationScope("))
      .map((body) => body.slice(0, body.indexOf("(")))
      .sort();
    expect(callers).toEqual(["recordManualPayment", "recordRefund", "voidManualPayment"]);
  });
});
