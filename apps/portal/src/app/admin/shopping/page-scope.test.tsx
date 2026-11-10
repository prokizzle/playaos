// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * The shopping page lists the rendered scope's items only (ADR-132): event A's items for A, and
 * on the annual path the configured year's event-less items. Rows are filtered by evaluating the
 * page's own where condition, so a predicate that leaked B (or event rows into annual) would show.
 */

interface Condition {
  type: string;
  left?: unknown;
  right?: unknown;
  conditions?: Condition[];
}

interface Row {
  id: string;
  eventId: string | null;
  year: number | null;
  orgId: string;
}

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockActiveParticipants: vi.fn(),
  shoppingWheres: [] as unknown[],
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

vi.mock("drizzle-orm", () => ({
  and: (...conditions: Condition[]): Condition => ({ type: "and", conditions }),
  eq: (left: unknown, right: unknown): Condition => ({ type: "eq", left, right }),
  isNull: (left: unknown): Condition => ({ type: "isNull", left }),
  asc: (column: unknown) => column,
}));
vi.mock("drizzle-orm/pg-core", () => ({ alias: (table: unknown) => table }));

const SHOPPING_ROWS: Row[] = [
  { id: "a-item", eventId: "event-a", year: 2026, orgId: "org-1" },
  { id: "b-item", eventId: "event-b", year: 2026, orgId: "org-1" },
  { id: "annual-2026", eventId: null, year: 2026, orgId: "org-1" },
  { id: "annual-2031", eventId: null, year: 2031, orgId: "org-1" },
  { id: "other-org", eventId: "event-a", year: 2026, orgId: "org-2" },
];
const ADMINS = [
  { id: "admin-1", name: "Ada" },
  { id: "admin-2", name: "Bo" },
];

/** Evaluate a mocked shopping_items condition against a row. Only shopping_items leaves are expected. */
function matches(condition: unknown, row: Row): boolean {
  const c = condition as Condition;
  if (c.type === "and") return (c.conditions ?? []).every((sub) => matches(sub, row));
  const column = String(c.left).replace("shoppingItems.", "") as keyof Row;
  if (c.type === "eq") return row[column] === c.right;
  if (c.type === "isNull") return row[column] === null;
  throw new Error(`Unexpected condition ${c.type}`);
}

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => {
      let table: unknown;
      let where: unknown;
      const chain = {
        from: (t: unknown) => {
          table = t;
          return chain;
        },
        leftJoin: () => chain,
        where: (w: unknown) => {
          where = w;
          return chain;
        },
        orderBy: async () => {
          if (table === schema.shoppingItems) {
            h.shoppingWheres.push(where);
            return SHOPPING_ROWS.filter((row) => matches(where, row)).map((row) => ({
              id: row.id,
              title: row.id,
              status: "open",
              assigneeName: null,
              inventoryItemId: null,
            }));
          }
          if (table === schema.profiles) return ADMINS;
          return [];
        },
      };
      return chain;
    },
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireAdminContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" && scope.event ? scope.event.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/active-event-participants", () => ({ listActiveEventParticipantIds: h.mockActiveParticipants }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/admin/shopping",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

vi.mock("./actions", () => ({
  addShoppingItem: vi.fn(),
  updateShoppingItem: vi.fn(),
  toggleShoppingItem: vi.fn(),
  deleteShoppingItem: vi.fn(),
  convertToInventoryItem: vi.fn(),
}));
vi.mock("./shopping-list", () => ({
  ShoppingList: function ShoppingList() {
    return null;
  },
}));

const { default: Page } = await import("./page");
const { ShoppingList } = await import("./shopping-list");
const actions = await import("./actions");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");

interface Element {
  type?: unknown;
  key?: unknown;
  props?: Record<string, unknown>;
}

function findElement(node: unknown, type: unknown): Element | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as Element;
  if (el.type === type) return el;
  return findElement(el.props?.children, type);
}

function listProps(tree: unknown): Record<string, unknown> {
  const props = findElement(tree, ShoppingList)?.props;
  if (!props) throw new Error("ShoppingList was not rendered");
  return props;
}

const itemIds = (tree: unknown) => (listProps(tree).items as { id: string }[]).map((i) => i.id);
const adminIds = (tree: unknown) => (listProps(tree).admins as { id: string }[]).map((a) => a.id);

const ADMIN = { orgId: "org-1", profileId: "admin-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" });

describe("shopping page event scope", () => {
  beforeEach(() => {
    h.mockRequireAdminContext.mockReset();
    h.mockGetScope.mockReset();
    h.mockActiveParticipants.mockReset();
    h.shoppingWheres.length = 0;
    h.mockRequireAdminContext.mockResolvedValue(ADMIN);
    h.mockGetScope.mockResolvedValue(EVENT_A);
    h.mockActiveParticipants.mockResolvedValue(new Set(["admin-1"]));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("lists only event A's items for an A-rendered page, even when B has items the same year", async () => {
    const tree = await Page();

    expect(itemIds(tree)).toEqual(["a-item"]);
    render(tree);
    expect(screen.getByText("Procurement tracking for Event A")).toBeTruthy();
  });

  it("offers only admins taking part in event A as assignees", async () => {
    const tree = await Page();

    expect(h.mockActiveParticipants).toHaveBeenCalledWith("org-1", "event-a", ["admin-1", "admin-2"]);
    expect(adminIds(tree)).toEqual(["admin-1"]);
  });

  it("binds every action to A's scope token and keys the list by it", async () => {
    const tree = await Page();
    const list = findElement(tree, ShoppingList);
    if (!list?.props) throw new Error("ShoppingList was not rendered");
    const fd = new FormData();

    (list.props.addAction as (f: FormData) => unknown)(fd);
    (list.props.updateAction as (f: FormData) => unknown)(fd);
    (list.props.toggleAction as (f: FormData) => unknown)(fd);
    (list.props.deleteAction as (f: FormData) => unknown)(fd);
    (list.props.convertAction as (f: FormData) => unknown)(fd);

    expect(list?.key).toBe("event-a");
    expect(actions.addShoppingItem).toHaveBeenCalledWith("event-a", fd);
    expect(actions.updateShoppingItem).toHaveBeenCalledWith("event-a", fd);
    expect(actions.toggleShoppingItem).toHaveBeenCalledWith("event-a", fd);
    expect(actions.deleteShoppingItem).toHaveBeenCalledWith("event-a", fd);
    expect(actions.convertToInventoryItem).toHaveBeenCalledWith("event-a", fd);
  });

  it("lists only the configured year's event-less items on the annual path, never the clock's year", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });

    const tree = await Page();

    expect(itemIds(tree)).toEqual(["annual-2026"]);
    expect(adminIds(tree)).toEqual(["admin-1", "admin-2"]);
    expect(h.mockActiveParticipants).not.toHaveBeenCalled();
    expect(findElement(tree, ShoppingList)?.key).toBe("annual:2026");
    render(tree);
    expect(screen.getByText("Procurement tracking for 2026")).toBeTruthy();
  });

  it("asks the admin to choose an event when the year has several, and reads no items", async () => {
    h.mockGetScope.mockResolvedValue({
      kind: "event_required",
      year: 2026,
      candidates: [
        { id: "event-a", name: "Event A", slug: "event-a", startDate: "2026-08-23", endDate: "2026-08-31" },
        { id: "event-b", name: "Event B", slug: "event-b", startDate: "2026-03-01", endDate: "2026-03-05" },
      ],
    });

    const tree = await Page();
    render(tree);

    expect(screen.getByText("2026 has more than one event. Choose the event this page is for.")).toBeTruthy();
    expect(findElement(tree, ShoppingList)).toBeUndefined();
    expect(h.shoppingWheres).toHaveLength(0);
  });

  it("404s an unknown event", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    const tree = await Page();
    const notice = findElement(tree, AdminScopeUnavailable);

    expect(notice?.props).toMatchObject({ scope: { kind: "event_not_found" }, action: "/admin/shopping" });
    expect(() => AdminScopeUnavailable(notice?.props as Parameters<typeof AdminScopeUnavailable>[0])).toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(h.shoppingWheres).toHaveLength(0);
  });

  it("gates with requireAdminContext before resolving the scope as manage", async () => {
    await Page();

    expect(h.mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
      h.mockGetScope.mock.invocationCallOrder[0],
    );
    expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
  });

  it("scopes a delegate admitted by requireAdminContext as an organizer", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    await Page();

    expect(h.mockGetScope).toHaveBeenCalledWith({ ...ADMIN, role: "admin" }, "manage");
  });
});
