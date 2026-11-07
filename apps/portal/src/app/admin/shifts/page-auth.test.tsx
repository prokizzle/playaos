import { isValidElement, type ReactElement, type ReactNode } from "react";

import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const whereCalls: unknown[] = [];
  const chain: Record<string, unknown> = {};
  for (const method of ["from", "leftJoin", "innerJoin", "orderBy", "limit"]) chain[method] = () => chain;
  chain.where = (condition: unknown) => {
    whereCalls.push(condition);
    return chain;
  };
  // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
  chain.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve([]).then(resolve);
  return {
    whereCalls,
    select: vi.fn(() => chain),
    getShiftPageScope: vi.fn(),
    requireEventFeatureInScope: vi.fn(),
    createShift: vi.fn(),
    CreateShiftDialog: vi.fn((_props: { actions: { create: (fd: FormData) => unknown } }) => null),
    ShiftSpreadsheetView: vi.fn((_props: Record<string, unknown>) => null),
    ShiftDayPlannerView: vi.fn((_props: Record<string, unknown>) => null),
    BulkCreateShiftsDialog: vi.fn((_props: Record<string, unknown>) => null),
    loadEventShiftWindow: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("./shift-scope", async (original) => ({
  ...(await original<typeof import("./shift-scope")>()),
  getShiftPageScope: h.getShiftPageScope,
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireEventFeatureInScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope }: { scope: { kind: string } }) => `scope-unavailable:${scope.kind}`,
}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playa-os/portal-data/shifts/roles", () => ({ getShiftRoles: vi.fn().mockResolvedValue([]) }));
vi.mock("@playa-os/portal-data/shifts/event-window", () => ({ loadEventShiftWindow: h.loadEventShiftWindow }));
vi.mock("@playa-os/portal-data/camp-services", () => ({ getCampServices: vi.fn().mockResolvedValue([]) }));

vi.mock("@playaos/ui-kit", () => ({
  Badge: ({ children }: { children?: ReactNode }) => children ?? null,
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("@playa-os/portal-ui/admin/bulk-create-shifts-dialog", () => ({
  BulkCreateShiftsDialog: h.BulkCreateShiftsDialog,
}));
vi.mock("@playa-os/portal-ui/admin/bulk-edit-shifts-dialog", () => ({ BulkEditShiftsDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/create-shift-dialog", () => ({ CreateShiftDialog: h.CreateShiftDialog }));
vi.mock("@playa-os/portal-ui/admin/export-shifts-button", () => ({ ExportShiftsButton: () => null }));
vi.mock("@playa-os/portal-ui/admin/manage-shift-types-dialog", () => ({ ManageShiftTypesDialog: () => null }));
vi.mock("@playa-os/portal-ui/admin/notify-members-button", () => ({ NotifyMembersButton: () => null }));
vi.mock("@playa-os/portal-ui/admin/shift-day-planner-view", () => ({ ShiftDayPlannerView: h.ShiftDayPlannerView }));
vi.mock("@playa-os/portal-ui/admin/shift-spreadsheet-view", () => ({ ShiftSpreadsheetView: h.ShiftSpreadsheetView }));
vi.mock("./actions", () => ({
  assignShelterToShift: vi.fn(),
  assignUserToShift: vi.fn(),
  bulkCreateShifts: vi.fn(),
  clearShiftsForDate: vi.fn(),
  copyShiftDay: vi.fn(),
  createShift: h.createShift,
  createShiftType: vi.fn(),
  deleteShift: vi.fn(),
  deleteShiftType: vi.fn(),
  fetchRosterWithQuotas: vi.fn(),
  getAvailableMembersForShift: vi.fn(),
  getAvailableSheltersForShift: vi.fn(),
  notifyAssignedMembers: vi.fn(),
  removeShiftSignup: vi.fn(),
  updateShift: vi.fn(),
  updateShiftType: vi.fn(),
  updateSignupRole: vi.fn(),
}));

import { Card } from "@playaos/ui-kit";

import AdminShiftsPage from "./page";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const eventScope = (status: "published" | "archived" = "published") => ({
  kind: "event",
  year: 2026,
  event: { id: EVENT_A, status, name: "Burn A" },
});

async function render(searchParams: { view?: string } = {}) {
  return renderToStaticMarkup(await AdminShiftsPage({ searchParams: Promise.resolve(searchParams) }));
}

/** The rendered SQL of the page's shift query (the one filtering on shifts). */
function shiftWhere() {
  const dialect = new PgDialect();
  const query = h.whereCalls
    .map((condition) => dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]))
    .find((q) => q.sql.includes('"shifts"'));
  if (!query) throw new Error("no shift query");
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.whereCalls.length = 0;
  h.getShiftPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope() });
  h.loadEventShiftWindow.mockResolvedValue(null);
});

/** Every element in a rendered tree whose type is `type` (the page's own JSX, unexpanded). */
function findElements(node: ReactNode, type: unknown, out: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) {
    for (const child of node) findElements(child, type, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  if (node.type === type) out.push(node);
  findElements((node.props as { children?: ReactNode }).children, type, out);
  return out;
}

describe("AdminShiftsPage scope (ADR-132, playa-0i3qp.11.2.10)", () => {
  it("refuses without the operations role before reading anything", async () => {
    h.getShiftPageScope.mockResolvedValue(null);

    expect(await render()).toContain("Operations role required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("propagates the admin gate's refusal", async () => {
    h.getShiftPageScope.mockRejectedValue(new Error("admin only"));

    await expect(render()).rejects.toThrow("admin only");
  });

  it("shows the event picker when the year matches several events, reading no shifts", async () => {
    h.getShiftPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "event_required", year: 2026, candidates: [] },
    });

    expect(await render()).toContain("scope-unavailable:event_required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("reads only the selected event's shifts and checks the event's feature override", async () => {
    await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShiftScheduling", "org-1", EVENT_A);
    const where = shiftWhere();
    expect(where.sql).toContain('"shifts"."event_id" = $1');
    expect(where.params[0]).toBe(EVENT_A);
    expect(where.sql).not.toContain('"shifts"."year"');
  });

  it("keeps an org with no event on the annual path (no-event org unchanged)", async () => {
    h.getShiftPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: { kind: "annual", year: 2025 } });

    await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShiftScheduling", "org-1", null);
    const where = shiftWhere();
    expect(where.sql).toContain('"shifts"."year" = $1');
    expect(where.sql).toContain('"shifts"."event_id" is null');
    expect(where.params[0]).toBe(2025);
  });

  it("binds the rendered scope's token into every action it hands the planner", async () => {
    await render();

    const { actions } = h.CreateShiftDialog.mock.calls[0][0];
    const formData = new FormData();
    await actions.create(formData);
    expect(h.createShift).toHaveBeenCalledWith(EVENT_A, formData);
    expect(h.ShiftDayPlannerView).toHaveBeenCalled();
  });

  it("renders an archived event read-only: no create, no bulk tools, no mutation handlers", async () => {
    h.getShiftPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope("archived") });

    const html = await render({ view: "planner" });

    expect(html).toContain("Archived · read-only");
    expect(h.CreateShiftDialog).not.toHaveBeenCalled();
    expect(h.ShiftDayPlannerView).not.toHaveBeenCalled();
    const props = h.ShiftSpreadsheetView.mock.calls[0][0];
    expect(props.readOnly).toBe(true);
    for (const handler of [
      "onRemoveSignup",
      "onAssignMember",
      "onDeleteShift",
      "onUpdateShift",
      "onUpdateRole",
      "onAssignShelter",
      "fetchAvailableMembers",
      "fetchAvailableShelters",
    ]) {
      expect(props[handler]).toBeUndefined();
    }
    expect(props.fetchRoster).toEqual(expect.any(Function));
  });

  it("bounds Bulk Create by the event's own window when it has no important dates (Copilot #2298)", async () => {
    // Main dates widened by setup/teardown phases; the page reads no important-date rows.
    h.loadEventShiftWindow.mockResolvedValue({ startDate: "2026-08-23", endDate: "2026-09-10" });

    const html = await render();

    expect(h.loadEventShiftWindow).toHaveBeenCalledWith(expect.anything(), "org-1", EVENT_A);
    expect(h.BulkCreateShiftsDialog.mock.calls[0][0]).toMatchObject({
      eventStartDate: "2026-08-23",
      eventEndDate: "2026-09-10",
    });
    expect(html).not.toContain("No event dates configured");
  });

  it("tells an undated event to set its dates, not to add important dates", async () => {
    const html = await render();

    expect(html).toContain("This event has no dates yet");
    expect(html).not.toContain("No event dates configured");
  });

  it("keeps the annual path's important-date bounds and never reads an event window", async () => {
    h.getShiftPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: { kind: "annual", year: 2025 } });

    const html = await render();

    expect(h.loadEventShiftWindow).not.toHaveBeenCalled();
    expect(html).toContain("No event dates configured");
  });

  it("keys the shift card by the scope token, so an event switch remounts the spreadsheet", async () => {
    const tree = await AdminShiftsPage({ searchParams: Promise.resolve({}) });

    const cards = findElements(tree, Card);
    expect(cards).toHaveLength(1);
    expect(cards[0].key).toBe(EVENT_A);
  });
});
