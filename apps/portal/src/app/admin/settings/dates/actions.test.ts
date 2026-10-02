import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): important-dates mutations run on `dbAdmin` (RLS
 * bypassed) and must carry the session org. Drizzle conditions are mocked into
 * inspectable objects so the predicate is asserted, not assumed.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

const h = vi.hoisted(() => {
  const state = {
    insertValues: vi.fn(),
    updateWhere: [] as unknown[],
    deleteWhere: [] as unknown[],
  };
  return {
    state,
    mockUpdateSet: vi.fn(() => ({ where: h.mockUpdateWhere })),
    mockUpdateWhere: vi.fn().mockResolvedValue(undefined),
    mockDelete: vi.fn(() => ({ where: h.mockDeleteWhere })),
    mockDeleteWhere: vi.fn().mockResolvedValue(undefined),
    mockRequireAdminContext: vi.fn(),
    mockSettingsDates: vi.fn(),
    mockRegenerate: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
}));

const schema = vi.hoisted(
  () =>
    new Proxy({} as Record<string, unknown>, {
      get: (target, prop: string | symbol) => {
        if (typeof prop !== "string" || prop === "__esModule") return undefined;
        if (!target[prop]) {
          target[prop] = new Proxy(
            { __table: prop },
            { get: (_t, col: string | symbol) => (col === "__table" ? prop : `${prop}.${String(col)}`) },
          );
        }
        return target[prop];
      },
      has: () => true,
    }),
);

vi.mock("@playa-os/db/schema", () => schema);
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: () => ({ values: h.state.insertValues }),
    update: () => ({ set: h.mockUpdateSet }),
    delete: h.mockDelete,
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { settingsDates: h.mockSettingsDates } }));
vi.mock("@playa-os/portal-data/calendar/feed-token", () => ({ regenerateCalendarFeedToken: h.mockRegenerate }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { createImportantDate, deleteImportantDate, regenerateCalendarFeed, updateImportantDate } from "./actions";

/** True when the condition tree contains exactly `eq(left, right)` — proves the
 *  value is bound to the intended COLUMN, not merely present somewhere. */
function hasEq(condition: unknown, left: string, right: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasEq(sub, left, right));
  return c.type === "eq" && c.left === left && c.right === right;
}

function form(overrides: Record<string, string> = {}, checks: string[] = []): FormData {
  const fd = new FormData();
  fd.set("title", overrides.title ?? "Build week");
  fd.set("description", overrides.description ?? "");
  fd.set("date", overrides.date ?? "2026-08-25");
  if (overrides.end_date !== undefined) fd.set("end_date", overrides.end_date);
  fd.set("category", overrides.category ?? "logistics");
  if (overrides.notify_days !== undefined) fd.set("notify_days", overrides.notify_days);
  for (const c of checks) fd.set(c, "on");
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.updateWhere.length = 0;
  h.state.deleteWhere.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  h.mockUpdateSet.mockReturnValue({ where: h.mockUpdateWhere });
  h.mockUpdateWhere.mockResolvedValue(undefined);
  h.mockDeleteWhere.mockResolvedValue(undefined);
  h.mockRegenerate.mockResolvedValue(undefined);
});

describe("createImportantDate", () => {
  it("stamps orgId, derives the camp year from the date, and parses notify days", async () => {
    const result = await createImportantDate(
      form({ date: "2031-08-25", notify_days: "30, 7, x" }, ["is_visible_checked"]),
    );

    expect(result.success).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Build week",
        date: "2031-08-25",
        orgId: "org-1",
        isVisible: true,
        notifyDaysBefore: [30, 7],
        // Derived from the submitted date, NOT the server clock.
        year: 2031,
      }),
    );
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("rejects an end date before the start date with VALIDATION", async () => {
    const result = await createImportantDate(form({ date: "2026-08-25", end_date: "2026-08-24" }));

    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await createImportantDate(form());
    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });
});

describe("updateImportantDate", () => {
  it("scopes the update to the date id AND the session org", async () => {
    const result = await updateImportantDate("date-1", form());

    expect(result.success).toBe(true);
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "importantDates.id", "date-1")).toBe(true);
    expect(hasEq(h.mockUpdateWhere.mock.calls[0][0], "importantDates.orgId", "org-1")).toBe(true);
  });

  it("re-derives the camp year when the date moves to another year", async () => {
    await updateImportantDate("date-1", form({ date: "2032-08-25" }));
    expect(h.mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ date: "2032-08-25", year: 2032 }));
  });

  it("rejects an inverted date range", async () => {
    const result = await updateImportantDate("date-1", form({ date: "2026-08-25", end_date: "2026-08-20" }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.code).toBe("VALIDATION");
  });
});

describe("deleteImportantDate", () => {
  it("scopes the delete to the date id AND the session org", async () => {
    const result = await deleteImportantDate("date-1");
    expect(result.success).toBe(true);
    expect(hasEq(h.mockDeleteWhere.mock.calls[0][0], "importantDates.id", "date-1")).toBe(true);
    expect(hasEq(h.mockDeleteWhere.mock.calls[0][0], "importantDates.orgId", "org-1")).toBe(true);
  });
});

describe("regenerateCalendarFeed", () => {
  it("regenerates the feed token for the session org", async () => {
    const result = await regenerateCalendarFeed();
    expect(result.success).toBe(true);
    expect(h.mockRegenerate).toHaveBeenCalledWith("org-1");
    expect(h.mockSettingsDates).toHaveBeenCalledOnce();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await regenerateCalendarFeed();
    expect(result.success).toBe(false);
    expect(h.mockRegenerate).not.toHaveBeenCalled();
  });
});
