import type { ReactNode } from "react";

import { budgetItems, vendors } from "@playa-os/db/schema";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  itemRows: [] as Record<string, unknown>[],
  vendorRows: [] as Record<string, unknown>[],
  mutationRows: [] as Record<string, unknown>[],
  selectWheres: [] as { table: unknown; where: unknown }[],
  mutationWheres: [] as unknown[],
  inserted: [] as Record<string, unknown>[],
  vendorLookups: [] as unknown[],
}));

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  hasAdminRole: vi.fn(),
  getScope: vi.fn(),
  resolveRendered: vi.fn(),
  getEventTotals: vi.fn(),
  getEventSummary: vi.fn(),
  logError: vi.fn(),
  findProfile: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mocks.requireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mocks.hasAdminRole }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mocks.getScope,
  resolveRenderedEventScope: mocks.resolveRendered,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/event-required-notice", () => ({
  EventRequiredNotice: (props: { year: number }) => ({ props: { children: `EventRequiredNotice ${props.year}` } }),
}));
vi.mock("@playa-os/db/queries", () => ({
  getEventBudgetTotals: mocks.getEventTotals,
  getEventBudgetSummary: mocks.getEventSummary,
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { adminBudget: vi.fn() } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: mocks.logError }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("./budget-item-form", () => ({ BudgetItemForm: () => null }));

/** A chainable stand-in for the Drizzle builders the page uses; it records every where clause. */
vi.mock("@playa-os/db/client", () => {
  function selectChain() {
    let table: unknown;
    let where: unknown;
    const chain = {
      from(t: unknown) {
        table = t;
        return chain;
      },
      leftJoin: () => chain,
      where(w: unknown) {
        where = w;
        db.selectWheres.push({ table, where });
        return chain;
      },
      orderBy: async () => (table === budgetItems ? db.itemRows : db.vendorRows),
    };
    return chain;
  }
  function mutationChain() {
    const chain = {
      set: () => chain,
      where(w: unknown) {
        db.mutationWheres.push(w);
        return chain;
      },
      returning: async () => db.mutationRows,
    };
    return chain;
  }
  return {
    dbAdmin: {
      select: selectChain,
      update: mutationChain,
      delete: mutationChain,
      insert: () => ({
        values: async (v: Record<string, unknown>) => {
          db.inserted.push(v);
        },
      }),
      query: {
        profiles: { findFirst: mocks.findProfile },
        vendors: {
          findFirst: async ({ where }: { where: unknown }) => {
            db.vendorLookups.push(where);
            return { id: "vendor-1" };
          },
        },
      },
    },
  };
});

const { default: AdminBudgetPage } = await import("./page");
const { BudgetItemForm } = await import("./budget-item-form");

const dialect = new PgDialect();
/** Render a recorded where clause to SQL text + params, so tests assert the real predicate. */
function toQuery(where: unknown) {
  return dialect.sqlToQuery(sql`${where as SQL}`);
}

interface El {
  type?: unknown;
  props?: Record<string, unknown> & { children?: unknown };
}

function findAll(node: unknown, match: (el: El) => boolean): El[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  const el = node as El;
  return [...(match(el) ? [el] : []), ...findAll(el.props?.children, match)];
}

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as El;
    if (typeof el.type === "function") return collectText((el.type as (p: unknown) => unknown)(el.props ?? {}));
    return collectText(el.props?.children);
  }
  return "";
}

/** The per-item forms in render order: [update, delete] for a single item. */
function itemForms(tree: unknown) {
  return findAll(tree, (el) => el.type === "form");
}

function hiddenValue(form: El, name: string): unknown {
  return findAll(form, (el) => el.type === "input" && el.props?.name === name)[0]?.props?.value;
}

function formData(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(entries)) fd.set(key, value);
  return fd;
}

const actor = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const eventA = { id: "event-a", name: "First 2030", slug: "first-2030", startDate: "2030-06-01", endDate: null };
const eventB = { ...eventA, id: "event-b", name: "Second 2030", slug: "second-2030" };
const scopeA = { kind: "event", event: eventA, year: 2030 };
const scopeB = { kind: "event", event: eventB, year: 2030 };
const annual2026 = { kind: "annual", year: 2026 };
const itemA = {
  id: "item-a",
  category: "power",
  description: "Generator",
  estimatedAmount: "500.00",
  actualAmount: "120.50",
  vendorId: null,
  notes: null,
  year: 2030,
  orgId: "org-1",
  vendorName: null,
};

describe("admin budget page event scope (ADR-132)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.itemRows = [itemA];
    db.vendorRows = [{ id: "vendor-1", name: "Gen Co" }];
    db.mutationRows = [{ id: "item-a" }];
    db.selectWheres = [];
    db.mutationWheres = [];
    db.inserted = [];
    db.vendorLookups = [];
    mocks.requireAdminContext.mockResolvedValue(actor);
    mocks.hasAdminRole.mockResolvedValue(true);
    mocks.findProfile.mockReset();
    mocks.findProfile.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
    mocks.getEventTotals.mockResolvedValue({ totalBudget: "500", totalSpent: "120.5", remaining: "379.5" });
    mocks.getEventSummary.mockResolvedValue([
      { category: "power", totalEstimated: "500", totalActual: "120.5", variance: "379.5" },
    ]);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("reads event A's totals, summary and items only by event_id = A", async () => {
    mocks.getScope.mockResolvedValue(scopeA);
    const tree = await AdminBudgetPage();

    expect(mocks.getEventTotals).toHaveBeenCalledWith("org-1", "event-a");
    expect(mocks.getEventSummary).toHaveBeenCalledWith("org-1", "event-a");
    const items = db.selectWheres.find((w) => w.table === budgetItems);
    const q = toQuery(items?.where);
    expect(q.sql).toContain('"budget_items"."event_id" = $');
    expect(q.sql).not.toContain('"budget_items"."year"');
    expect(q.params).toEqual(["org-1", "event-a"]);
    // The vendor roster is year-scoped: vendors has no event_id.
    const roster = toQuery(db.selectWheres.find((w) => w.table === vendors)?.where);
    expect(roster.params).toEqual([2030, "org-1"]);
    expect(collectText(tree)).toContain("Track budget for First 2030");
  });

  it("annual path reads year rows with no event and does not use the event helpers", async () => {
    mocks.getScope.mockResolvedValue(annual2026);
    db.itemRows = [
      { ...itemA, year: 2026 },
      { ...itemA, id: "item-2", estimatedAmount: "100.10", actualAmount: null, year: 2026 },
    ];
    const tree = await AdminBudgetPage();

    expect(mocks.getEventTotals).not.toHaveBeenCalled();
    const q = toQuery(db.selectWheres.find((w) => w.table === budgetItems)?.where);
    expect(q.sql).toContain('"budget_items"."event_id" is null');
    expect(q.params).toEqual(["org-1", 2026]);
    // Totals come from the scoped items (the legacy year views would also count event rows).
    expect(collectText(tree)).toContain("600.1");
  });

  it("binds the rendered scope token into the create, update and delete forms", async () => {
    mocks.getScope.mockResolvedValue(scopeA);
    const tree = await AdminBudgetPage();
    const createForm = findAll(tree, (el) => el.type === BudgetItemForm)[0];
    expect(createForm?.props?.scopeToken).toBe("event-a");
    const forms = itemForms(tree);
    expect(forms).toHaveLength(2);
    expect(forms.map((f) => hiddenValue(f, "scope"))).toEqual(["event-a", "event-a"]);
  });

  it("saves an item from an A-rendered form into event A even after the cookie switched to B", async () => {
    mocks.getScope.mockResolvedValue(scopeA);
    const tree = await AdminBudgetPage();
    const createAction = findAll(tree, (el) => el.type === BudgetItemForm)[0]?.props?.createAction as (
      fd: FormData,
    ) => Promise<void>;

    // Another tab switches the event preference; the action must not reread it.
    mocks.getScope.mockReset();
    mocks.getScope.mockResolvedValue(scopeB);
    mocks.resolveRendered.mockResolvedValue(scopeA);
    await createAction(
      formData({ scope: "event-a", category: "power", description: "Fuel", estimatedAmount: "40", vendorId: "v" }),
    );

    expect(mocks.getScope).not.toHaveBeenCalled();
    expect(mocks.resolveRendered).toHaveBeenCalledWith(actor, "event-a", "manage");
    expect(mocks.logError).not.toHaveBeenCalled();
    expect(db.inserted).toEqual([
      expect.objectContaining({ eventId: "event-a", year: 2030, orgId: "org-1", vendorId: "vendor-1" }),
    ]);
    // The linked vendor must be on this org's roster for the event's year.
    expect(toQuery(db.vendorLookups[0]).params).toEqual(["v", "org-1", 2030]);
  });

  it("annual create uses the resolved active year, never the clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    mocks.getScope.mockResolvedValue(annual2026);
    const tree = await AdminBudgetPage();
    const createAction = findAll(tree, (el) => el.type === BudgetItemForm)[0]?.props?.createAction as (
      fd: FormData,
    ) => Promise<void>;
    mocks.resolveRendered.mockResolvedValue(annual2026);

    await createAction(
      formData({ scope: "annual:2026", category: "water", description: "Water", estimatedAmount: "10", vendorId: "v" }),
    );

    expect(db.inserted).toEqual([expect.objectContaining({ eventId: null, year: 2026 })]);
    expect(toQuery(db.vendorLookups[0]).params).toEqual(["v", "org-1", 2026]);
  });

  it.each([
    ["update", 0],
    ["delete", 1],
  ])("refuses to %s an item outside the rendered event (scope predicate in where)", async (_label, index) => {
    mocks.getScope.mockResolvedValue(scopeA);
    const tree = await AdminBudgetPage();
    const action = itemForms(tree)[index]?.props?.action as (fd: FormData) => Promise<void>;
    mocks.resolveRendered.mockResolvedValue(scopeA);
    db.mutationRows = [];

    await expect(action(formData({ scope: "event-a", itemId: "item-of-b", actualAmount: "1" }))).rejects.toThrow(
      "Budget item not found: item-of-b",
    );
    const q = toQuery(db.mutationWheres[0]);
    expect(q.sql).toContain('"budget_items"."event_id" = $');
    expect(q.params).toEqual(["item-of-b", "org-1", "event-a"]);
  });

  it("annual update matches only the year's rows with no event", async () => {
    mocks.getScope.mockResolvedValue(annual2026);
    const tree = await AdminBudgetPage();
    const update = itemForms(tree)[0]?.props?.action as (fd: FormData) => Promise<void>;
    mocks.resolveRendered.mockResolvedValue(annual2026);

    await update(formData({ scope: "annual:2026", itemId: "item-a", actualAmount: "5" }));
    const q = toQuery(db.mutationWheres[0]);
    expect(q.sql).toContain('"budget_items"."event_id" is null');
    expect(q.params).toEqual(["item-a", "org-1", 2026]);
  });

  it("renders EventRequiredNotice for an ambiguous year without loading rows", async () => {
    mocks.getScope.mockResolvedValue({ kind: "event_required", year: 2030, candidates: [] });
    const tree = await AdminBudgetPage();
    expect(collectText(tree)).toContain("EventRequiredNotice 2030");
    expect(db.selectWheres).toHaveLength(0);
  });
});

describe("admin budget finance delegates (role member + adminRoles finance)", () => {
  const delegate = { orgId: "org-1", profileId: "member-1", role: "member" };

  beforeEach(() => {
    vi.clearAllMocks();
    db.itemRows = [itemA];
    db.vendorRows = [{ id: "vendor-1", name: "Gen Co" }];
    db.mutationRows = [{ id: "item-a" }];
    db.selectWheres = [];
    db.mutationWheres = [];
    db.inserted = [];
    db.vendorLookups = [];
    for (const mock of [mocks.requireAdminContext, mocks.hasAdminRole, mocks.getScope, mocks.resolveRendered]) {
      mock.mockReset();
    }
    mocks.findProfile.mockReset();
    mocks.requireAdminContext.mockResolvedValue(delegate);
    mocks.getScope.mockResolvedValue(scopeA);
    mocks.resolveRendered.mockResolvedValue(scopeA);
    mocks.getEventTotals.mockResolvedValue({ totalBudget: "500", totalSpent: "120.5", remaining: "379.5" });
    mocks.getEventSummary.mockResolvedValue([
      { category: "power", totalEstimated: "500", totalActual: "120.5", variance: "379.5" },
    ]);
  });

  /** Render the page as an organizer and return its create/update/delete actions. */
  async function renderActions() {
    mocks.requireAdminContext.mockResolvedValue(actor);
    mocks.hasAdminRole.mockResolvedValue(true);
    const tree = await AdminBudgetPage();
    const [update, del] = itemForms(tree).map((f) => f.props?.action as (fd: FormData) => Promise<void>);
    const create = findAll(tree, (el) => el.type === BudgetItemForm)[0]?.props?.createAction as (
      fd: FormData,
    ) => Promise<void>;
    mocks.requireAdminContext.mockResolvedValue(delegate);
    mocks.getScope.mockClear();
    db.selectWheres = [];
    return { create, update, del };
  }

  it("page scopes a finance delegate as an organizer of their own org", async () => {
    mocks.hasAdminRole.mockResolvedValue(true);
    const tree = await AdminBudgetPage();

    expect(mocks.getScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1", role: "admin" }, "manage");
    expect(mocks.getEventTotals).toHaveBeenCalledWith("org-1", "event-a");
    expect(collectText(tree)).toContain("Track budget for First 2030");
  });

  it("page redirects a plain member without finance before resolving any scope", async () => {
    mocks.hasAdminRole.mockResolvedValue(false);

    await expect(AdminBudgetPage()).rejects.toThrow("REDIRECT:/admin");
    expect(mocks.getScope).not.toHaveBeenCalled();
    expect(db.selectWheres).toHaveLength(0);
  });

  it("create action lets a finance delegate write into the rendered event", async () => {
    const { create } = await renderActions();
    mocks.findProfile.mockResolvedValue({ role: "member", adminRoles: ["finance"], isDeveloper: false });

    await create(formData({ scope: "event-a", category: "power", description: "Fuel", estimatedAmount: "40" }));

    expect(mocks.resolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(db.inserted).toEqual([expect.objectContaining({ eventId: "event-a", orgId: "org-1" })]);
  });

  it("update action lets a finance delegate edit an item in the rendered event", async () => {
    const { update } = await renderActions();
    mocks.findProfile.mockResolvedValue({ role: "member", adminRoles: ["finance"], isDeveloper: false });

    await update(formData({ scope: "event-a", itemId: "item-a", actualAmount: "5" }));

    expect(mocks.resolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "admin" },
      "event-a",
      "manage",
    );
    expect(toQuery(db.mutationWheres[0]).params).toEqual(["item-a", "org-1", "event-a"]);
  });

  it.each([
    ["no admin roles", []],
    ["a non-finance admin role", ["shifts"]],
  ])("actions refuse a plain member with %s and write nothing", async (_label, adminRoles) => {
    const { create, update, del } = await renderActions();
    mocks.findProfile.mockResolvedValue({ role: "member", adminRoles, isDeveloper: false });

    await expect(
      create(formData({ scope: "event-a", category: "power", description: "Fuel", estimatedAmount: "40" })),
    ).rejects.toThrow("Finance role required");
    await expect(update(formData({ scope: "event-a", itemId: "item-a", actualAmount: "5" }))).rejects.toThrow(
      "Finance role required",
    );
    await expect(del(formData({ scope: "event-a", itemId: "item-a" }))).rejects.toThrow("Finance role required");

    expect(mocks.resolveRendered).not.toHaveBeenCalled();
    expect(db.inserted).toHaveLength(0);
    expect(db.mutationWheres).toHaveLength(0);
    expect(db.vendorLookups).toHaveLength(0);
  });
});

describe("admin budget actions on an archived event (ADR-132 read-only)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.itemRows = [itemA];
    db.vendorRows = [{ id: "vendor-1", name: "Gen Co" }];
    db.mutationRows = [{ id: "item-a" }];
    db.selectWheres = [];
    db.mutationWheres = [];
    db.inserted = [];
    db.vendorLookups = [];
    for (const mock of [mocks.requireAdminContext, mocks.hasAdminRole, mocks.getScope, mocks.resolveRendered]) {
      mock.mockReset();
    }
    mocks.findProfile.mockReset();
    mocks.requireAdminContext.mockResolvedValue(actor);
    mocks.hasAdminRole.mockResolvedValue(true);
    mocks.findProfile.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
    mocks.getScope.mockResolvedValue(scopeA);
    mocks.getEventTotals.mockResolvedValue({ totalBudget: "500", totalSpent: "120.5", remaining: "379.5" });
    mocks.getEventSummary.mockResolvedValue([]);
  });

  /** Render the page for event A, then archive A before the forms are submitted. */
  async function renderThenArchive() {
    const tree = await AdminBudgetPage();
    const [update, del] = itemForms(tree).map((f) => f.props?.action as (fd: FormData) => Promise<void>);
    const create = findAll(tree, (el) => el.type === BudgetItemForm)[0]?.props?.createAction as (
      fd: FormData,
    ) => Promise<void>;
    mocks.resolveRendered.mockRejectedValue(new EventReadOnlyError());
    return { create, update, del };
  }

  it("refuses create, update and delete with EventReadOnlyError and writes nothing", async () => {
    const { create, update, del } = await renderThenArchive();

    await expect(
      create(formData({ scope: "event-a", category: "power", description: "Fuel", estimatedAmount: "40" })),
    ).rejects.toBeInstanceOf(EventReadOnlyError);
    await expect(update(formData({ scope: "event-a", itemId: "item-a", actualAmount: "5" }))).rejects.toBeInstanceOf(
      EventReadOnlyError,
    );
    await expect(del(formData({ scope: "event-a", itemId: "item-a" }))).rejects.toBeInstanceOf(EventReadOnlyError);

    expect(db.inserted).toHaveLength(0);
    expect(db.mutationWheres).toHaveLength(0);
    expect(db.vendorLookups).toHaveLength(0);
    // The create path's catch-and-log must not swallow the refusal: it is thrown before the write.
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it("re-authorizes the rendered scope for a write (no read access is requested)", async () => {
    const { create, update, del } = await renderThenArchive();

    await create(formData({ scope: "event-a", category: "power", description: "Fuel", estimatedAmount: "40" })).catch(
      () => undefined,
    );
    await update(formData({ scope: "event-a", itemId: "item-a", actualAmount: "5" })).catch(() => undefined);
    await del(formData({ scope: "event-a", itemId: "item-a" })).catch(() => undefined);

    expect(mocks.resolveRendered).toHaveBeenCalledTimes(3);
    // Default access is "write": every call passes exactly (actor, token, operation).
    for (const call of mocks.resolveRendered.mock.calls) {
      expect(call).toEqual([actor, "event-a", "manage"]);
    }
  });
});
