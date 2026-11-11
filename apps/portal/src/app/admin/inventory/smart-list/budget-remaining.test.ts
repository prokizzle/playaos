// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ eventTotals: vi.fn(), where: vi.fn(), select: vi.fn() }));

vi.mock("@playa-os/db/queries", () => ({ getEventBudgetTotals: m.eventTotals }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: m.select } }));
vi.mock("@playa-os/db/schema", () => ({
  budgetItems: {
    orgId: { name: "org_id" },
    year: { name: "year" },
    eventId: { name: "event_id" },
    estimatedAmount: { name: "estimated_amount" },
    actualAmount: { name: "actual_amount" },
  },
}));
vi.mock("drizzle-orm", () => ({
  and: (...parts: unknown[]) => parts,
  eq: (column: { name?: string }, value: unknown) => ({ eq: column?.name, value }),
  isNull: (column: { name?: string }) => ({ isNull: column?.name }),
  sql: () => "remaining",
}));

const { loadBudgetRemaining } = await import("./budget-remaining");

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
  m.eventTotals.mockReset().mockResolvedValue({ remaining: "1250.50" });
  m.where.mockReset().mockResolvedValue([{ remaining: "300" }]);
  m.select.mockReset().mockReturnValue({ from: () => ({ where: m.where }) });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("smart shopping list budget remaining (playa-0i3qp.11.2.26)", () => {
  it("reads the scope event's budget totals", async () => {
    const scope = { kind: "event", event: { id: "event-a" }, year: 2026 } as never;
    await expect(loadBudgetRemaining("org-1", scope)).resolves.toBe(1250.5);
    expect(m.eventTotals).toHaveBeenCalledWith("org-1", "event-a");
    expect(m.select).not.toHaveBeenCalled();
  });

  it("sums the scope year's annual rows on the annual path, not the clock year", async () => {
    await expect(loadBudgetRemaining("org-1", { kind: "annual", year: 2026 } as never)).resolves.toBe(300);
    expect(m.eventTotals).not.toHaveBeenCalled();
    expect(m.where.mock.calls[0]?.[0]).toEqual([
      { eq: "org_id", value: "org-1" },
      { eq: "year", value: 2026 },
      { isNull: "event_id" },
    ]);
  });

  it("treats a scope with no budget rows as zero remaining", async () => {
    m.eventTotals.mockResolvedValue(undefined);
    await expect(
      loadBudgetRemaining("org-1", { kind: "event", event: { id: "event-a" }, year: 2026 } as never),
    ).resolves.toBe(0);
  });
});
