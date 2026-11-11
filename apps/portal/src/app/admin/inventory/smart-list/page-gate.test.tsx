/**
 * The smart shopping list's capability gate checks the scope the page reads (#2443 review): the
 * resolved event, which can be the active year's single event rather than an explicit selection,
 * or the org's own features on the annual path. It runs before any data is read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  calls: [] as string[],
  requireAdminContext: vi.fn(),
  getScope: vi.fn(),
  guard: vi.fn(),
  select: vi.fn(),
  loadBudget: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.requireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: m.getScope }));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: m.guard }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: () => null }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));
vi.mock("./budget-remaining", () => ({ loadBudgetRemaining: m.loadBudget }));
vi.mock("@playaos/ui-kit", () => ({ Card: () => null }));

const { default: SmartShoppingListPage } = await import("./page");

const EVENT = { id: "event-a", name: "Burn A", slug: "burn-a" };

beforeEach(() => {
  m.calls.length = 0;
  m.requireAdminContext.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  m.getScope.mockReset();
  m.guard.mockReset().mockImplementation(async () => {
    m.calls.push("guard");
  });
  m.select.mockReset().mockImplementation(() => {
    m.calls.push("read");
    return { from: () => ({ where: async () => [] }) };
  });
  m.loadBudget.mockReset().mockResolvedValue(0);
});

describe("smart shopping list capability gate", () => {
  it("gates on the resolved event, implicit or explicit, before reading", async () => {
    m.getScope.mockResolvedValue({ kind: "event", event: EVENT, year: 2026 });
    await SmartShoppingListPage();
    expect(m.guard).toHaveBeenCalledWith("InventoryManagement", "org-1", "event-a");
    expect(m.calls).toEqual(["guard", "read"]);
  });

  it("gates on the org's own features on the annual path", async () => {
    m.getScope.mockResolvedValue({ kind: "annual", year: 2026 });
    await SmartShoppingListPage();
    expect(m.guard).toHaveBeenCalledWith("InventoryManagement", "org-1", null);
  });

  it("reads nothing when the resolved event disables the feature", async () => {
    m.getScope.mockResolvedValue({ kind: "event", event: EVENT, year: 2026 });
    m.guard.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(SmartShoppingListPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.select).not.toHaveBeenCalled();
    expect(m.loadBudget).not.toHaveBeenCalled();
  });
});
