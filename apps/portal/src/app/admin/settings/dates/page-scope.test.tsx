import type { ReactNode } from "react";

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFeedToken: vi.fn(),
  wheres: [] as unknown[],
  rows: [] as unknown[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("@playa-os/portal-data/calendar/feed-token", () => ({ getOrCreateCalendarFeedToken: h.mockFeedToken }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => (name === "host" ? "camp.playaos.app" : null) }),
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: function Button() {
    return null;
  },
  Card: function Card({ children }: { children?: ReactNode }) {
    return children ?? null;
  },
  Field: function Field() {
    return null;
  },
  Input: function Input() {
    return null;
  },
  PageHeader: function PageHeader() {
    return null;
  },
  Select: function Select() {
    return null;
  },
}));
vi.mock("./add-date-form", () => ({ AddDateForm: () => null }));
vi.mock("./date-row", () => ({
  DateRow: function DateRow() {
    return null;
  },
}));
vi.mock("./actions", () => ({
  createImportantDate: vi.fn(),
  updateImportantDate: vi.fn(),
  deleteImportantDate: vi.fn(),
  regenerateCalendarFeed: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => {
  const chain = {
    from: () => chain,
    where: (where: unknown) => {
      h.wheres.push(where);
      return chain;
    },
    orderBy: async () => h.rows,
  };
  return { dbAdmin: { select: () => chain } };
});

const { default: AdminDatesPage } = await import("./page");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");
const { AddDateForm } = await import("./add-date-form");
const { Card } = await import("@playaos/ui-kit");
const { DateRow } = await import("./date-row");

interface Element {
  type?: unknown;
  key?: unknown;
  props?: Record<string, unknown>;
}

/** Every element of `type` in the tree, in document order. */
function findAll(node: unknown, type: unknown, found: Element[] = []): Element[] {
  if (node == null || typeof node !== "object") return found;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, type, found);
    return found;
  }
  const el = node as Element;
  if (el.type === type) found.push(el);
  findAll(el.props?.children, type, found);
  return found;
}

/** Compile a WHERE with whitespace collapsed, so assertions read the predicate, not the template's line breaks. */
function render(where: unknown) {
  const query = new PgDialect().sqlToQuery(where as SQL);
  return { sql: query.sql.replace(/\s+/g, " "), params: query.params };
}

const LEGACY_PROVENANCE =
  'exists ( select 1 from legacy_camp_year_details lcy where lcy.org_id = $2 and lcy.event_id = $3 and lcy.source_year = "important_dates"."year" and not exists ( select 1 from legacy_camp_year_details lcy_other where lcy_other.org_id = lcy.org_id and lcy_other.source_year = lcy.source_year and lcy_other.event_id <> lcy.event_id ) )';
const cardTitles = (tree: unknown) => findAll(tree, Card).map((el) => el.props?.title);

const ADMIN = { orgId: "org-1", profileId: "p-1", role: "admin" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Event A" });
const GATE_OPENS = {
  id: "d-1",
  title: "Gate Opens",
  description: null,
  date: "2026-08-23",
  endDate: null,
  category: "event",
  isVisible: true,
  notifyDaysBefore: null,
};
const EXODUS = { ...GATE_OPENS, id: "d-2", title: "Exodus", date: "2026-09-01" };

describe("admin settings dates page event scope", () => {
  beforeEach(() => {
    h.wheres.length = 0;
    h.rows = [];
    h.mockRequireAdminContext.mockReset().mockResolvedValue(ADMIN);
    h.mockRequireOrgContext.mockReset().mockResolvedValue(ADMIN);
    h.mockGetScope.mockReset().mockResolvedValue(EVENT_A);
    h.mockFeedToken.mockReset().mockResolvedValue("feed-token");
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("lists only the selected event's dates, labelled with the event", async () => {
    h.rows = [GATE_OPENS, EXODUS];

    const tree = await AdminDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain(
      `("important_dates"."event_id" = $1 or ("important_dates"."event_id" is null and ${LEGACY_PROVENANCE}))`,
    );
    expect(query.sql).toContain('"important_dates"."org_id" = $4');
    // The year only appears inside the provenance subquery, never as a bare year filter.
    expect(query.sql).not.toContain('"important_dates"."year" =');
    expect(query.params).toEqual(["event-a", "org-1", "event-a", "org-1"]);
    expect(findAll(tree, DateRow).map((el) => (el.props?.date as { title: string } | undefined)?.title)).toEqual([
      "Gate Opens",
      "Exodus",
    ]);
    expect(cardTitles(tree)).toContain("Dates for Event A");
  });

  it("selects a legacy NULL-event row whose year maps to the event through its org's camp-year provenance", async () => {
    const legacy = { ...GATE_OPENS, id: "d-legacy", title: "Legacy Gate", eventId: null, year: 2026 };
    h.rows = [legacy];

    const tree = await AdminDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain(`"important_dates"."event_id" is null and ${LEGACY_PROVENANCE}`);
    expect(query.params.slice(1, 3)).toEqual(["org-1", "event-a"]);
    expect(findAll(tree, DateRow).map((el) => (el.props?.date as { id: string } | undefined)?.id)).toEqual([
      "d-legacy",
    ]);
  });

  it("binds a same-year event B's own id, so event A's legacy rows cannot match", async () => {
    h.mockGetScope.mockResolvedValue(eventScopeFixture({ id: "event-b", name: "Event B" }));

    await AdminDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain(LEGACY_PROVENANCE);
    expect(query.params).toEqual(["event-b", "org-1", "event-b", "org-1"]);
    expect(query.params).not.toContain("event-a");
  });

  it("binds every row's writes to the rendered scope token, keyed by it", async () => {
    h.rows = [GATE_OPENS];

    const tree = await AdminDatesPage();

    const [row] = findAll(tree, DateRow);
    expect(row?.props?.scopeToken).toBe("event-a");
    const tbody = findAll(tree, "tbody")[0];
    expect(tbody?.key).toBe("event-a");
  });

  it("keys the add-date form by scope, so a draft typed for one event never submits under another", async () => {
    const addFormKey = (tree: unknown) => findAll(tree, AddDateForm)[0]?.key;

    const treeA = await AdminDatesPage();
    h.mockGetScope.mockResolvedValue(eventScopeFixture({ id: "event-b", name: "Event B" }));
    const treeB = await AdminDatesPage();

    expect(addFormKey(treeA)).toBe("event-a");
    expect(addFormKey(treeB)).toBe("event-b");
  });

  it("binds the annual scope's year, never the server clock", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
    h.rows = [GATE_OPENS];

    const tree = await AdminDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain('("important_dates"."event_id" is null and "important_dates"."year" = $1)');
    expect(query.sql).not.toContain("legacy_camp_year_details");
    expect(query.params).toEqual([2026, "org-1"]);
    expect(query.params).not.toContain(2031);
    expect(cardTitles(tree)).toContain("Dates for 2026");
    expect(findAll(tree, DateRow)[0]?.props?.scopeToken).toBe("annual:2026");
  });

  it.each([
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_not_found" },
  ])("shows the scope notice and reads no dates for $kind", async (scope) => {
    h.mockGetScope.mockResolvedValue(scope);

    const tree = await AdminDatesPage();

    expect(findAll(tree, AdminScopeUnavailable)[0]?.props).toMatchObject({
      scope,
      action: "/admin/settings/dates",
      feature: "important dates",
    });
    expect(h.wheres).toHaveLength(0);
    expect(findAll(tree, DateRow)).toHaveLength(0);
    expect(findAll(tree, AddDateForm)).toHaveLength(0);
    // The feed subscription is org-wide, so it stays manageable without a renderable scope.
    expect(h.mockFeedToken).toHaveBeenCalledWith("org-1");
    expect(cardTitles(tree)).toContain("Calendar subscription");
  });

  it("still renders the org-wide calendar feed for an event scope", async () => {
    const tree = await AdminDatesPage();

    expect(h.mockFeedToken).toHaveBeenCalledWith("org-1");
    expect(cardTitles(tree)).toContain("Calendar subscription");
  });

  it("gates with requireAdminContext before resolving the scope as manage", async () => {
    await AdminDatesPage();

    expect(h.mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(
      h.mockGetScope.mock.invocationCallOrder[0],
    );
    expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    await AdminDatesPage();

    expect(h.mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
  });

  it("denies a caller without an admin role at the gate, before any scope or date read", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminDatesPage()).rejects.toThrow("Forbidden");
    expect(h.mockGetScope).not.toHaveBeenCalled();
    expect(h.wheres).toHaveLength(0);
  });
});
