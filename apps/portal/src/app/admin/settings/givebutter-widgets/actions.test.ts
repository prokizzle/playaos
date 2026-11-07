import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Tier 2 coverage (PLA-211): givebutter-widget writes are contract-gated and run
 * on `dbAdmin` (RLS bypassed), so every predicate must carry the session org.
 * deleteWidget and toggleWidget refuse an archived event's widget (ADR-132): the row lookup is
 * stubbed here and covered in lib/row-event-writable.test.ts.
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
    onConflict: [] as unknown[],
    deleteWheres: [] as unknown[],
    updateSets: vi.fn(),
    updateWheres: [] as unknown[],
  };
  return {
    state,
    mockInsert: vi.fn(() => ({
      values: (values: unknown) => {
        state.insertValues(values);
        return {
          onConflictDoUpdate: (args: unknown) => {
            state.onConflict.push(args);
            return Promise.resolve(undefined);
          },
        };
      },
    })),
    mockDelete: vi.fn(() => ({
      where: (cond: unknown) => {
        state.deleteWheres.push(cond);
        return Promise.resolve(undefined);
      },
    })),
    mockUpdate: vi.fn(() => ({
      set: (values: unknown) => {
        state.updateSets(values);
        return {
          where: (cond: unknown) => {
            state.updateWheres.push(cond);
            return Promise.resolve(undefined);
          },
        };
      },
    })),
    mockRequireAdminContext: vi.fn(),
    mockSettingsGivebutterWidgets: vi.fn(),
  };
});

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNotNull: (left: unknown): Condition => ({ type: "isNotNull", left }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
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
  dbAdmin: { insert: h.mockInsert, delete: h.mockDelete, update: h.mockUpdate },
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
const mockHasAdminRole = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
const mockResolveRenderedAdminEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/request-event-context", () => ({ resolveRenderedAdminEvent: mockResolveRenderedAdminEvent }));
const mockAssertWidgetWritable = vi.hoisted(() => vi.fn());
vi.mock("@/lib/row-event-writable", () => ({ assertGivebutterWidgetWritable: mockAssertWidgetWritable }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { settingsGivebutterWidgets: h.mockSettingsGivebutterWidgets },
}));
vi.mock("@playa-os/portal-data/contracts", () => ({
  assertValidWidgetCategory: vi.fn(),
  assertValidTierKey: vi.fn(),
  assertValidWidgetId: vi.fn((id: string) => {
    if (!id) throw new Error("Invalid widget id");
  }),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { assertValidWidgetId } from "@playa-os/portal-data/contracts";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors/errors";

import { deleteWidget, toggleWidget, upsertWidget } from "./actions";

function hasEq(condition: unknown, left: string, right: unknown): boolean {
  const c = condition as Condition | undefined;
  if (!c || typeof c !== "object") return false;
  if (c.type === "and") return (c.conditions ?? []).some((sub) => hasEq(sub, left, right));
  return c.type === "eq" && c.left === left && c.right === right;
}

const ANNUAL = { eventId: null, year: 2024 };

function form(overrides: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("category", overrides.category ?? "donation");
  fd.set("tier_key", overrides.tier_key ?? "tier_1");
  fd.set("widget_id", overrides.widget_id ?? "w-123");
  if (overrides.label !== undefined) fd.set("label", overrides.label);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.state.onConflict.length = 0;
  h.state.deleteWheres.length = 0;
  h.state.updateWheres.length = 0;
  h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
  mockResolveRenderedAdminEvent.mockReset();
  mockResolveRenderedAdminEvent.mockResolvedValue(undefined);
  mockHasAdminRole.mockReset().mockResolvedValue(true);
  mockAssertWidgetWritable.mockReset();
  mockAssertWidgetWritable.mockResolvedValue(undefined);
});

describe("upsertWidget", () => {
  it("stamps orgId and upserts on the org-scoped unique key", async () => {
    const result = await upsertWidget(ANNUAL, form({ label: "  Give  " }));

    expect(result.success).toBe(true);
    expect(h.state.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        category: "donation",
        tierKey: "tier_1",
        widgetId: "w-123",
        label: "Give",
        orgId: "org-1",
        isActive: true,
      }),
    );
    expect(h.state.onConflict[0]).toEqual(
      expect.objectContaining({
        target: [
          "givebutterWidgets.orgId",
          "givebutterWidgets.category",
          "givebutterWidgets.tierKey",
          "givebutterWidgets.year",
        ],
        targetWhere: { type: "isNull", left: "givebutterWidgets.eventId" },
      }),
    );
    expect(h.mockSettingsGivebutterWidgets).toHaveBeenCalledOnce();
  });

  it("keeps the rendered annual year instead of the server clock", async () => {
    await upsertWidget(ANNUAL, form());

    expect(h.state.insertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: null, year: 2024 }));
  });

  it("writes to the event the form was rendered for, reauthorized with manage", async () => {
    mockResolveRenderedAdminEvent.mockResolvedValue({ id: "event-a" });

    const result = await upsertWidget({ eventId: "event-a", year: 2026 }, form());

    expect(result.success).toBe(true);
    expect(mockResolveRenderedAdminEvent).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1" }),
      "event-a",
      "manage",
    );
    expect(h.state.insertValues).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-a", year: null }));
    expect(h.state.onConflict[0]).toEqual(
      expect.objectContaining({ targetWhere: { type: "isNotNull", left: "givebutterWidgets.eventId" } }),
    );
  });

  it("refuses an event the admin can no longer manage", async () => {
    mockResolveRenderedAdminEvent.mockRejectedValue(new ForbiddenError());

    const result = await upsertWidget({ eventId: "event-a", year: 2026 }, form());

    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });

  it("rejects an empty widget id via the contract", async () => {
    const result = await upsertWidget(ANNUAL, form({ widget_id: "" }));

    expect(result.success).toBe(false);
    expect(assertValidWidgetId).toHaveBeenCalled();
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });

  it("is admin-gated", async () => {
    h.mockRequireAdminContext.mockRejectedValueOnce(new ForbiddenError());
    const result = await upsertWidget(ANNUAL, form());
    expect(result.success).toBe(false);
    expect(h.state.insertValues).not.toHaveBeenCalled();
  });
});

describe("deleteWidget", () => {
  it("scopes the delete to the id AND the session org", async () => {
    const result = await deleteWidget("gw-1");

    expect(result.success).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "givebutterWidgets.id", "gw-1")).toBe(true);
    expect(hasEq(h.state.deleteWheres[0], "givebutterWidgets.orgId", "org-1")).toBe(true);
    expect(h.mockSettingsGivebutterWidgets).toHaveBeenCalledOnce();
  });
});

describe("toggleWidget", () => {
  it("scopes the update to the id AND the session org", async () => {
    const result = await toggleWidget("gw-1", false);

    expect(result.success).toBe(true);
    expect(h.state.updateSets).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(hasEq(h.state.updateWheres[0], "givebutterWidgets.id", "gw-1")).toBe(true);
    expect(hasEq(h.state.updateWheres[0], "givebutterWidgets.orgId", "org-1")).toBe(true);
  });
});

describe("finance gate (playa-0i3qp.11.2.27)", () => {
  const DELEGATE = { orgId: "org-1", profileId: "delegate-1", role: "member" };

  it("scopes a verified finance delegate as an organizer for the manage check", async () => {
    h.mockRequireAdminContext.mockResolvedValue(DELEGATE);
    mockResolveRenderedAdminEvent.mockResolvedValue({ id: "event-a" });

    const result = await upsertWidget({ eventId: "event-a", year: 2026 }, form());

    expect(result.success).toBe(true);
    expect(mockHasAdminRole).toHaveBeenCalledWith("finance");
    expect(mockResolveRenderedAdminEvent).toHaveBeenCalledWith({ ...DELEGATE, role: "admin" }, "event-a", "manage");
  });

  it("refuses every widget mutation for an admin delegate without the finance role", async () => {
    h.mockRequireAdminContext.mockResolvedValue(DELEGATE);
    mockHasAdminRole.mockResolvedValue(false);

    const results = [await upsertWidget(ANNUAL, form()), await deleteWidget("gw-1"), await toggleWidget("gw-1", false)];

    expect(results.map((result) => result.success)).toEqual([false, false, false]);
    expect(results.map((result) => (result.success ? null : result.code))).toEqual([
      "FORBIDDEN",
      "FORBIDDEN",
      "FORBIDDEN",
    ]);
    expect(mockResolveRenderedAdminEvent).not.toHaveBeenCalled();
    expect(h.state.insertValues).not.toHaveBeenCalled();
    expect(h.mockDelete).not.toHaveBeenCalled();
    expect(h.mockUpdate).not.toHaveBeenCalled();
  });
});

describe("a widget in an archived event (ADR-132 read-only)", () => {
  const cases: [string, () => ReturnType<typeof deleteWidget>][] = [
    ["deleteWidget", () => deleteWidget("gw-1")],
    ["toggleWidget", () => toggleWidget("gw-1", false)],
  ];

  it.each(cases)("%s refuses with EVENT_READ_ONLY and writes nothing", async (_name, run) => {
    mockAssertWidgetWritable.mockRejectedValue(new EventReadOnlyError());

    const result = await run();

    expect(result).toMatchObject({ success: false, error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" });
    expect(mockAssertWidgetWritable).toHaveBeenCalledWith("org-1", "gw-1");
    expect(h.mockDelete).not.toHaveBeenCalled();
    expect(h.mockUpdate).not.toHaveBeenCalled();
    expect(h.mockSettingsGivebutterWidgets).not.toHaveBeenCalled();
  });

  it.each(cases)("%s still writes an annual or published event's widget", async (_name, run) => {
    const result = await run();

    expect(result.success).toBe(true);
    expect(mockAssertWidgetWritable).toHaveBeenCalledWith("org-1", "gw-1");
    expect(h.state.deleteWheres.length + h.state.updateWheres.length).toBe(1);
  });

  it("checks the finance gate before loading the widget's event", async () => {
    mockHasAdminRole.mockResolvedValue(false);

    const result = await deleteWidget("gw-1");

    expect(result.success).toBe(false);
    expect(mockAssertWidgetWritable).not.toHaveBeenCalled();
  });
});
