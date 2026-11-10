import { eventDailyHeadcount, events, menuItems } from "@playa-os/db/schema";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The AI preview briefs what the scheduled email would send (ADR-132, playa-0i3qp.11.17). Events A
 * and B share the camp year; with A's token the action must hand generateKitchenBriefing the same
 * input runEventKitchenBriefing builds for A on A's local date, and nothing of B's. Both run the
 * real reads against one fake database that answers by the event id in each query.
 */
const h = vi.hoisted(() => ({
  admin: vi.fn(),
  hasRole: vi.fn(),
  resolveScope: vi.fn(),
  features: vi.fn(),
  generate: vi.fn(),
  rows: new Map<unknown, Record<string, unknown[]>>(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.admin }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.hasRole }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.resolveScope }));
vi.mock("@/lib/delegated-event-scope", () => ({ delegatedScopeActor: (actor: unknown) => actor }));
vi.mock("@playa-os/portal-data/org/event-features", () => ({ getEffectiveEventFeatures: h.features }));
vi.mock("@playa-os/portal-data/ai", () => ({ generateKitchenBriefing: h.generate }));
vi.mock("@playa-os/portal-data/settings/kitchen-briefing-settings", () => ({
  getKitchenBriefingSetting: vi.fn().mockResolvedValue({ enabled: true, recipientEmail: "kitchen@camp.test" }),
  setKitchenBriefingSetting: vi.fn(),
}));
vi.mock("@playa-os/portal-data/email/client", () => ({ sendEmail: vi.fn().mockResolvedValue({ success: true }) }));
vi.mock("@playa-os/portal-data/email/templates/kitchen-briefing", () => ({ KitchenBriefingEmail: () => null }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminKitchen: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : "error" };
    }
  },
}));

const dialect = new PgDialect();

/** Answers each select with the fixture rows of the event its WHERE clause names. */
vi.mock("@playa-os/db/client", () => {
  const select = () => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    const answer = (where: SQL) => {
      const params = dialect.sqlToQuery(where).params;
      const byEvent = h.rows.get(table) ?? {};
      return Object.entries(byEvent).flatMap(([eventId, rows]) => (params.includes(eventId) ? rows : []));
    };
    let rows: unknown[] = [];
    Object.assign(chain, {
      from: (t: unknown) => {
        table = t;
        return chain;
      },
      leftJoin: () => chain,
      groupBy: () => chain,
      orderBy: () => chain,
      where: (where: SQL) => {
        rows = answer(where);
        return chain;
      },
      limit: () => Promise.resolve(rows.slice(0, 1)),
      // biome-ignore lint/suspicious/noThenProperty: stands in for an awaitable Drizzle query.
      then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(rows).then(resolve),
    });
    return chain;
  };
  const insert = () => ({
    values: () => ({ onConflictDoNothing: () => ({ returning: () => Promise.resolve([{ id: "claim-1" }]) }) }),
  });
  return { dbAdmin: { select, insert } };
});

const { generateBriefingAction } = await import("./actions");
const { runEventKitchenBriefing } = await import("@playa-os/portal-data/email/send-kitchen-briefing");
const { eventLocalDate } = await import("@playa-os/portal-data/email/event-windows");

const EVENT_A = { id: "event-a", name: "Burn A", timezone: "America/Los_Angeles" };
const NOW = new Date("2030-08-28T18:00:00Z");
const DATE = eventLocalDate({ timezone: EVENT_A.timezone }, NOW);

beforeEach(() => {
  vi.clearAllMocks();
  h.admin.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.hasRole.mockResolvedValue(true);
  h.resolveScope.mockResolvedValue({ kind: "event", event: EVENT_A, year: 2030 });
  h.features.mockResolvedValue({ KitchenManagement: true });
  h.generate.mockResolvedValue("Prep list");
  h.rows = new Map<unknown, Record<string, unknown[]>>([
    [
      menuItems,
      {
        "event-a": [{ mealType: "dinner", name: "A curry", description: null }],
        "event-b": [{ mealType: "dinner", name: "B tacos", description: "spicy" }],
      },
    ],
    [events, { "event-a": [{ windowStart: "2030-08-20", windowEnd: "2030-09-02" }] }],
    [
      eventDailyHeadcount,
      {
        "event-a": [{ totalPresent: 40, vegans: 3, vegetarians: 5, glutenFree: 2, dairyFree: 1, nutAllergies: 1 }],
        "event-b": [{ totalPresent: 90, vegans: 9, vegetarians: 9, glutenFree: 9, dairyFree: 9, nutAllergies: 9 }],
      },
    ],
  ]);
});

describe("generateBriefingAction event scope (playa-0i3qp.11.17)", () => {
  it("briefs event A exactly as the scheduled email does when B shares the year", async () => {
    const preview = await generateBriefingAction({ scopeToken: "event-a", date: DATE });
    await runEventKitchenBriefing(
      { orgId: "org-1", eventId: "event-a", eventName: EVENT_A.name, timezone: EVENT_A.timezone },
      { now: NOW },
    );

    expect(preview).toEqual({ success: true, data: "Prep list" });
    expect(h.generate).toHaveBeenCalledTimes(2);
    const [previewInput] = h.generate.mock.calls[0] ?? [];
    const [emailInput] = h.generate.mock.calls[1] ?? [];
    expect(previewInput).toEqual(emailInput);
    expect(previewInput).toEqual({
      date: DATE,
      menuItems: [{ meal_type: "dinner", name: "A curry", description: null }],
      headcount: { total_present: 40, vegans: 3, vegetarians: 5, gluten_free: 2, dairy_free: 1, nut_allergies: 1 },
    });
  });

  it("resolves the token with read access, so an archived event still previews", async () => {
    await generateBriefingAction({ scopeToken: "event-a", date: DATE });

    expect(h.resolveScope).toHaveBeenCalledWith(expect.anything(), "event-a", "manage", { access: "read" });
  });

  it("re-authorizes the rendered token before reading anything", async () => {
    h.resolveScope.mockRejectedValue(new Error("Event scope is no longer current"));

    const result = await generateBriefingAction({ scopeToken: "event-b", date: DATE });

    expect(result.success).toBe(false);
    expect(h.features).not.toHaveBeenCalled();
    expect(h.generate).not.toHaveBeenCalled();
  });

  it("checks the feature on the resolved event, after scope resolution", async () => {
    h.features.mockResolvedValue({ KitchenManagement: false });

    const result = await generateBriefingAction({ scopeToken: "event-a", date: DATE });

    expect(result.success).toBe(false);
    expect(h.resolveScope.mock.invocationCallOrder[0]).toBeLessThan(h.features.mock.invocationCallOrder[0] ?? 0);
    expect(h.features).toHaveBeenCalledWith("org-1", "event-a");
    expect(h.generate).not.toHaveBeenCalled();
  });

  it("refuses an admin without the operations role, as the page does", async () => {
    h.hasRole.mockResolvedValue(false);

    const result = await generateBriefingAction({ scopeToken: "event-a", date: DATE });

    expect(result).toEqual({ success: false, error: "Operations role required" });
    expect(h.resolveScope).not.toHaveBeenCalled();
  });

  it("refuses a date outside the event's window, and allows any date for an undated event", async () => {
    const outside = await generateBriefingAction({ scopeToken: "event-a", date: "2030-09-03" });
    expect(outside).toEqual({
      success: false,
      error: "Choose a date within Burn A (2030-08-20 to 2030-09-02)",
    });
    expect(h.generate).not.toHaveBeenCalled();

    h.rows.set(events, {});
    expect((await generateBriefingAction({ scopeToken: "event-a", date: "2030-09-03" })).success).toBe(true);
  });

  it("refuses a malformed date and a date with no menu without calling the AI", async () => {
    for (const date of ["tomorrow", "2030-99-99", "2030-02-30"]) {
      expect((await generateBriefingAction({ scopeToken: "event-a", date })).success).toBe(false);
    }
    h.rows.set(menuItems, {});
    expect(await generateBriefingAction({ scopeToken: "event-a", date: DATE })).toEqual({
      success: false,
      error: "No menu is planned for that date",
    });
    expect(h.generate).not.toHaveBeenCalled();
  });
});
