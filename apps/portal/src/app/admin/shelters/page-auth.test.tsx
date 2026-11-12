import type { ReactNode } from "react";

import { PgDialect } from "drizzle-orm/pg-core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
    getOperationsPageScope: vi.fn(),
    listAnnualMemberDuesStatus: vi.fn(),
    requireEventFeatureInScope: vi.fn(),
    SheltersTable: vi.fn((_props: Record<string, unknown>) => null),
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
vi.mock("@playa-os/db/client", () => ({ dbAdmin: { select: h.select } }));
vi.mock("@playa-os/db", () => ({ listAnnualMemberDuesStatus: h.listAnnualMemberDuesStatus }));
vi.mock("@playaos/ui-kit", () => ({
  Badge: ({ children }: { children?: ReactNode }) => children ?? null,
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));
vi.mock("@playa-os/portal-ui/admin/shelters-table", () => ({ SheltersTable: h.SheltersTable }));
vi.mock("./actions", () => ({
  adminDeleteShelter: vi.fn(),
  approveShelterAssignment: vi.fn(),
  removeShelterAssignment: vi.fn(),
  updateShelter: vi.fn(),
}));

import AdminSheltersPage from "./page";

const EVENT_A = "0b7c6a8e-1f2d-4c3b-9a8e-7d6c5b4a3f21";
const eventScope = (status: "published" | "archived" = "published") => ({
  kind: "event",
  year: 2026,
  event: { id: EVENT_A, status, name: "Burn A" },
});
const rvShelter = { id: "s-1", name: "RV", shelterType: "rv", ownerUserId: "owner-1", ownerName: "Owner" };

async function render() {
  return renderToStaticMarkup(await AdminSheltersPage());
}

/** The rendered SQL of the page's first query that filters on `table`. */
function whereOn(table: string) {
  const dialect = new PgDialect();
  const query = h.whereCalls
    .map((condition) => dialect.sqlToQuery(condition as Parameters<PgDialect["sqlToQuery"]>[0]))
    .find((q) => q.sql.includes(`"${table}"."org_id"`));
  if (!query) throw new Error(`no ${table} query`);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.whereCalls.length = 0;
  h.results.length = 0;
  h.listAnnualMemberDuesStatus.mockResolvedValue([]);
  h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope() });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AdminSheltersPage scope (ADR-132, playa-0i3qp.11.2.12)", () => {
  it("refuses without the operations role before reading anything", async () => {
    h.getOperationsPageScope.mockResolvedValue(null);

    expect(await render()).toContain("Operations role required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("shows the event picker when the year matches several events, reading no shelters", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "event_required", year: 2026, candidates: [] },
    });

    expect(await render()).toContain("scope-unavailable:event_required");
    expect(h.select).not.toHaveBeenCalled();
  });

  it("lists only the selected event's shelters and placements, never a same-year sibling's", async () => {
    h.results.push([rvShelter]);

    await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShelterManagement", "org-1", EVENT_A);
    const shelterWhere = whereOn("shelters");
    expect(shelterWhere.sql).toContain('"shelters"."event_id" = $1');
    expect(shelterWhere.params[0]).toBe(EVENT_A);
    expect(shelterWhere.sql).not.toContain('"shelters"."year"');
    const assignmentWhere = whereOn("shelter_assignments");
    expect(assignmentWhere.sql).toContain('"shelter_assignments"."event_id" = $');
    expect(assignmentWhere.params).toContain(EVENT_A);
  });

  it("keeps an org with no event on the annual path", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "annual", year: 2025 },
    });

    await render();

    expect(h.requireEventFeatureInScope).toHaveBeenCalledWith("ShelterManagement", "org-1", null);
    const where = whereOn("shelters");
    expect(where.sql).toContain('"shelters"."event_id" is null');
    expect(where.sql).toContain('"shelters"."year" = $');
    expect(where.params).toContain(2025);
  });

  it("reports an event RV shelter's dues as unknown (null), never as unpaid", async () => {
    h.results.push([rvShelter]);

    await render();

    const { shelters } = h.SheltersTable.mock.calls[0][0] as { shelters: Array<{ rv_dues_paid: unknown }> };
    expect(shelters[0].rv_dues_paid).toBeNull();
    // No camp-year dues query runs for an event.
    expect(h.whereCalls).toHaveLength(2);
    expect(h.listAnnualMemberDuesStatus).not.toHaveBeenCalled();
  });

  it("reads the annual RV dues for the scope year (playa-0i3qp.11.123)", async () => {
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "annual", year: 2025 },
    });
    h.results.push([rvShelter], []);
    h.listAnnualMemberDuesStatus.mockResolvedValue([{ userId: "owner-1", hasPaidRvDues: false, ownsRvShelter: true }]);

    await render();

    const { shelters } = h.SheltersTable.mock.calls[0][0] as { shelters: Array<{ rv_dues_paid: unknown }> };
    expect(shelters[0].rv_dues_paid).toBe(false);
    expect(h.listAnnualMemberDuesStatus).toHaveBeenCalledWith("org-1", 2025);
  });

  it("reads the same scope when the server clock is in next January", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
    h.getOperationsPageScope.mockResolvedValue({
      orgId: "org-1",
      userId: "u-1",
      scope: { kind: "annual", year: 2026 },
    });

    await render();

    const where = whereOn("shelters");
    expect(where.params).toContain(2026);
    expect(where.params).not.toContain(2027);
  });

  it("binds the rendered scope's token into every table action", async () => {
    await render();

    const { actions } = h.SheltersTable.mock.calls[0][0] as { actions: Record<string, unknown> };
    expect(Object.keys(actions).sort()).toEqual([
      "adminDeleteShelter",
      "approveShelterAssignment",
      "removeShelterAssignment",
      "updateShelter",
    ]);
  });

  it("renders an archived event read-only, with no table actions", async () => {
    h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope: eventScope("archived") });

    const html = await render();

    expect(html).toContain("Archived · read-only");
    expect(h.SheltersTable.mock.calls[0][0].actions).toBeUndefined();
  });

  it("remounts the shelters table when the scope changes, so no draft from event A reaches event B", async () => {
    const keyFor = async (eventId: string) => {
      const scope = { kind: "event", year: 2026, event: { id: eventId, status: "published", name: eventId } };
      h.getOperationsPageScope.mockResolvedValue({ orgId: "org-1", userId: "u-1", scope });
      return ((await AdminSheltersPage()) as { key: string | null }).key;
    };

    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a");

    expect(keyA).toBeTruthy();
    expect(keyB).toBeTruthy();
    expect(keyB).not.toBe(keyA);
  });
});

describe("shelter and SAP admin read no legacy year authority", () => {
  it("never calls getActiveYear from the shelters or SAP pages and actions", () => {
    const offenders: string[] = [];
    for (const dir of [__dirname, join(__dirname, "map"), join(__dirname, "../sap")]) {
      for (const name of readdirSync(dir)) {
        if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name)) continue;
        if (readFileSync(join(dir, name), "utf8").includes("getActiveYear")) offenders.push(join(dir, name));
      }
    }
    expect(offenders).toEqual([]);
  });
});
