import type { ReactNode } from "react";

import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const whereCalls: unknown[] = [];
  /** Rows each successive `select(...)` resolves to, in call order; empty when exhausted. */
  const results: unknown[][] = [];
  const select = vi.fn(() => {
    const rows = results.shift() ?? [];
    const chain: Record<string, unknown> = {};
    for (const method of ["from", "leftJoin", "innerJoin", "orderBy", "limit"]) chain[method] = () => chain;
    chain.where = (condition: unknown) => {
      whereCalls.push(condition);
      return chain;
    };
    // biome-ignore lint/suspicious/noThenProperty: thenable Drizzle chain mock
    chain.then = (resolve: (rows: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
    return chain;
  });
  return {
    whereCalls,
    results,
    select,
    allocationFindFirst: vi.fn(),
    getSapRoster: vi.fn(),
    getOperationsPageScope: vi.fn(),
    requireEventFeatureInScope: vi.fn(),
    SapDayAllocations: vi.fn((_props: Record<string, unknown>) => null),
    SapAssignmentForm: vi.fn((_props: Record<string, unknown>) => null),
    SapAssignmentsTable: vi.fn((_props: Record<string, unknown>) => null),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/operations-event-scope", () => ({
  OPERATIONS_ROLE_REQUIRED: "Operations role required",
  getOperationsPageScope: h.getOperationsPageScope,
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireEventFeatureInScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: ({ scope }: { scope: { kind: string } }) => `scope-unavailable:${scope.kind}`,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: h.select, query: { sapAllocations: { findFirst: h.allocationFindFirst } } },
}));
vi.mock("@playa-os/portal-data/queries/sap", () => ({ getSapRoster: h.getSapRoster }));
vi.mock("@playaos/ui-kit", () => ({
  Badge: ({ children }: { children?: ReactNode }) => children ?? null,
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("./actions", () => ({
  addDayAllocation: vi.fn(),
  createAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
  deleteDayAllocation: vi.fn(),
  updateAllocation: vi.fn(),
  updateAssignment: vi.fn(),
  updateDayAllocation: vi.fn(),
}));
vi.mock("./sap-arrival-grid", () => ({ SapArrivalGrid: () => null }));
vi.mock("./sap-assignment-form", () => ({ SapAssignmentForm: h.SapAssignmentForm }));
vi.mock("./sap-assignments-table", () => ({ SapAssignmentsTable: h.SapAssignmentsTable }));
vi.mock("./sap-day-allocations", () => ({ SapDayAllocations: h.SapDayAllocations }));

import AdminSapPage from "./page";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const eventScope = (status: "published" | "archived" = "published") => ({
  kind: "event",
  year: 2026,
  event: { id: EVENT_A, status, name: "Burn A" },
});
const member = { id: "m-1", name: "Ada", email: "ada@x", role: "member", status: "active", buildArrivalDate: null };

async function render() {
  return renderToStaticMarkup(await AdminSapPage());
}

const sqlOf = (condition: unknown) => new PgDialect().sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]);

beforeEach(() => {
  vi.clearAllMocks();
  h.whereCalls.length = 0;
  h.results.length = 0;
  h.allocationFindFirst.mockResolvedValue(undefined);
  h.getSapRoster.mockResolvedValue([member]);
  h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope() });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AdminSapPage scope (ADR-132, playa-0i3qp.11.2.12)", () => {
  it("refuses without the operations role before reading anything", async () => {
    h.getOperationsPageScope.mockResolvedValue(null);

    expect(await render()).toContain("Operations role required");
    expect(h.select).not.toHaveBeenCalled();
    expect(h.allocationFindFirst).not.toHaveBeenCalled();
  });

  it("shows the event picker when the year matches several events", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "event_required", year: 2026, candidates: [] },
    });

    expect(await render()).toContain("scope-unavailable:event_required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("summarizes only event A's allocation, days and assignments, and its roster", async () => {
    // Days: 10 slots on one day. Assignments: one of A's.
    h.results.push(
      [{ id: "d-1", accessDate: "2026-08-25", slotsAvailable: 10, notes: null }],
      [{ id: "a-1", userId: "m-2", arrivalDate: "2026-08-25", profileId: "m-2", profileName: "Bo" }],
    );

    const html = await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShelterManagement", "org-1", EVENT_A);
    const allocationWhere = sqlOf(h.allocationFindFirst.mock.calls[0][0].where);
    expect(allocationWhere.sql).toContain('"sap_allocations"."event_id" = $');
    expect(allocationWhere.params).toContain(EVENT_A);
    for (const where of h.whereCalls) {
      const q = sqlOf(where);
      expect(q.sql).toContain('"event_id" = $');
      expect(q.sql).not.toContain('"year"');
      expect(q.params).toContain(EVENT_A);
    }
    expect(h.getSapRoster).toHaveBeenCalledWith("org-1", { year: 2026, eventId: EVENT_A });
    expect(html).toContain("Burn A");
    // 10 allocated, 1 assigned, 9 remaining.
    expect(h.SapDayAllocations.mock.calls[0][0].dayAllocations).toEqual([
      expect.objectContaining({ slotsAvailable: 10, assignedCount: 1, remaining: 9 }),
    ]);
  });

  it("reads the annual scope's untagged rows for the scope year, also when the clock is in next January", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "annual", year: 2026 },
    });

    await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShelterManagement", "org-1", null);
    for (const where of h.whereCalls) {
      const q = sqlOf(where);
      expect(q.sql).toContain('"event_id" is null');
      expect(q.params).toContain(2026);
      expect(q.params).not.toContain(2027);
    }
    expect(h.getSapRoster).toHaveBeenCalledWith("org-1", { year: 2026 });
  });

  it("renders an archived event read-only: no day editor, no assign form, no row actions", async () => {
    h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope("archived") });
    h.results.push([], [{ id: "a-1", userId: "m-2", arrivalDate: null, profileId: "m-2", profileName: "Bo" }]);

    const html = await render();

    expect(html).toContain("Archived · read-only");
    expect(h.SapDayAllocations).not.toHaveBeenCalled();
    expect(h.SapAssignmentForm).not.toHaveBeenCalled();
    expect(html).not.toContain("Update Allocation");
    const tableProps = h.SapAssignmentsTable.mock.calls[0][0];
    expect(tableProps.updateAction).toBeUndefined();
    expect(tableProps.deleteAction).toBeUndefined();
  });

  it("remounts the allocation and assignment forms when the scope changes, so no draft from event A reaches event B", async () => {
    const keyFor = async (eventId: string) => {
      const scope = { kind: "event", year: 2026, event: { id: eventId, status: "published", name: eventId } };
      h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope });
      return ((await AdminSapPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a");

    expect(keyA).toBeTruthy();
    expect(keyB).toBeTruthy();
    expect(keyB).not.toBe(keyA);
  });
});
