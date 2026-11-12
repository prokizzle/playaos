import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The admin dues page reads the request's event scope, never the active year (ADR-132,
 * playa-0i3qp.11.2.19). Two events in one year are the case a year cannot tell apart: each
 * selected event reads only its own members, totals and lines.
 */
const h = vi.hoisted(() => ({
  getRequestEventScope: vi.fn(),
  requireFeature: vi.fn(),
  scopeUnavailable: vi.fn(() => null),
  tabs: vi.fn(() => null),
  listEventMemberDuesStatus: vi.fn(),
  listAnnualMemberDuesStatus: vi.fn(),
  listDuesSummary: vi.fn(),
  where: [] as unknown[],
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: vi.fn().mockResolvedValue(true) }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.requireFeature }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.getRequestEventScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({ AdminScopeUnavailable: h.scopeUnavailable }));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getPlanningYear: vi.fn() }));
vi.mock("@playa-os/portal-ui/admin/no-active-year-banner", () => ({ NoActiveYearBanner: () => null }));
vi.mock("./dues-page-tabs", () => ({ DuesPageTabs: h.tabs }));
vi.mock("./actions", () => ({ sendPaymentNudge: vi.fn(), sendBulkPaymentNudge: vi.fn() }));
vi.mock("@playa-os/db", () => ({
  listEventMemberDuesStatus: h.listEventMemberDuesStatus,
  listAnnualMemberDuesStatus: h.listAnnualMemberDuesStatus,
  listDuesSummary: h.listDuesSummary,
}));
vi.mock("@playa-os/db/client", () => {
  // Every select chain records its where condition and resolves to no rows.
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const method of ["from", "innerJoin", "leftJoin"]) c[method] = () => c;
    c.where = (condition: unknown) => {
      h.where.push(condition);
      return Object.assign(Promise.resolve([]), { orderBy: () => Promise.resolve([]) });
    };
    return c;
  };
  return { dbAdmin: { select: () => chain() } };
});

const { default: AdminDuesPage } = await import("./page");

const dialect = new PgDialect();
const queries = () => h.where.map((w) => dialect.sqlToQuery(w as SQL));

type Node = { type: unknown; props: { children?: unknown; [key: string]: unknown } };
function propsOf(tree: unknown, type: unknown): Record<string, unknown> | undefined {
  if (!tree || typeof tree !== "object") return undefined;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = propsOf(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const node = tree as Node;
  if (node.type === type) return node.props;
  return propsOf(node.props?.children, type);
}

describe("AdminDuesPage event scope (playa-0i3qp.11.2.19)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.where = [];
    h.requireFeature.mockReset().mockResolvedValue(undefined);
    h.listEventMemberDuesStatus.mockResolvedValue([]);
    h.listAnnualMemberDuesStatus.mockResolvedValue([]);
    h.listDuesSummary.mockResolvedValue([]);
  });

  it.each(["burn", "regional"])("reads only same-year event %s's members, totals and lines", async (eventId) => {
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: eventId }, year: 2030 });
    const other = eventId === "burn" ? "regional" : "burn";

    const tree = await AdminDuesPage();

    expect(h.listEventMemberDuesStatus).toHaveBeenCalledWith("org-1", eventId);
    expect(h.listAnnualMemberDuesStatus).not.toHaveBeenCalled();
    expect(h.listDuesSummary).toHaveBeenCalledWith("org-1", { eventId });
    const [lines] = queries();
    expect(lines.sql).toMatch(/"dues_payments"\."event_id" = \$\d+/);
    expect(lines.sql).not.toMatch(/"dues_payments"\."year"/);
    expect(lines.params).toContain(eventId);
    expect(lines.params).not.toContain(other);
    expect(propsOf(tree, h.tabs)).toBeDefined();
  });

  it("reads the scope year's annual members and annual lines on the annual path (playa-0i3qp.11.123)", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    await AdminDuesPage();

    expect(h.listEventMemberDuesStatus).not.toHaveBeenCalled();
    expect(h.listAnnualMemberDuesStatus).toHaveBeenCalledWith("org-1", 2030);
    expect(h.listDuesSummary).toHaveBeenCalledWith("org-1", { year: 2030 });
    const [lines] = queries();
    expect(lines.sql).toMatch(/"dues_payments"\."event_id" is null/);
    expect(lines.params).toContain(2030);
  });

  it("asks for an event when two events share the year, and reads nothing", async () => {
    const scope = { kind: "event_required", year: 2030, candidates: [{ id: "burn" }, { id: "regional" }] };
    h.getRequestEventScope.mockResolvedValue(scope);

    const tree = await AdminDuesPage();

    expect(propsOf(tree, h.scopeUnavailable)).toMatchObject({ scope, action: "/admin/dues" });
    expect(h.where).toHaveLength(0);
    expect(h.listDuesSummary).not.toHaveBeenCalled();
  });

  it("404s an implicitly resolved event with dues off, before reading dues", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "event", event: { id: "solo" }, year: 2030 });
    const notFound = new Error("NEXT_NOT_FOUND");
    h.requireFeature.mockRejectedValue(notFound);

    await expect(AdminDuesPage()).rejects.toBe(notFound);

    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", "solo");
    expect(h.where).toHaveLength(0);
    expect(h.listEventMemberDuesStatus).not.toHaveBeenCalled();
  });

  it("guards the annual scope with the org's own features", async () => {
    h.getRequestEventScope.mockResolvedValue({ kind: "annual", year: 2030 });

    await AdminDuesPage();

    expect(h.requireFeature).toHaveBeenCalledWith("DuesPayments", "org-1", null);
  });
});
