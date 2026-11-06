import type { ReactNode } from "react";

import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  wheres: [] as unknown[],
  rows: [] as unknown[],
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("@/app/member/dashboard/queries/camp-settings", () => ({ getCampSettingsMap: vi.fn().mockResolvedValue({}) }));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: function PageHeader() {
    return null;
  },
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

const { default: AdminImportantDatesPage } = await import("./page");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");
const { Card, PageHeader } = await import("@playaos/ui-kit");

function findProps(node: unknown, type: unknown): Record<string, unknown> | undefined {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findProps(child, type);
      if (found) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === type) return el.props;
  return findProps(el.props?.children, type);
}

const render = (where: unknown) => new PgDialect().sqlToQuery(where as SQL);

function cardTitles(node: unknown, titles: unknown[] = []): unknown[] {
  if (node == null || typeof node !== "object") return titles;
  if (Array.isArray(node)) {
    for (const child of node) cardTitles(child, titles);
    return titles;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> };
  if (el.type === Card) titles.push(el.props?.title);
  cardTitles(el.props?.children, titles);
  return titles;
}

describe("admin important dates page scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.wheres.length = 0;
    h.rows = [];
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    h.mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
  });

  it("resolves the scope for the admin actor as a manage operation", async () => {
    await AdminImportantDatesPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    h.mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "member" });

    await AdminImportantDatesPage();

    expect(h.mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("denies a plain member at the gate, before resolving any scope", async () => {
    h.mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminImportantDatesPage()).rejects.toThrow("Forbidden");
    expect(h.mockGetScope).not.toHaveBeenCalled();
  });

  it("reads one event's dates, not other same-year events'", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 });

    const tree = await AdminImportantDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain('"important_dates"."event_id" = $1');
    expect(query.sql).not.toContain('"important_dates"."year"');
    expect(query.params).toEqual(["event-a", "org-1", true]);
    expect(findProps(tree, PageHeader)).toMatchObject({ subtitle: "Key camp dates and deadlines · Event A" });
  });

  it("splits an event's dates by the event's timezone, not the camp's", async () => {
    // 03:00Z on 2026-08-25 is still 2026-08-24 in Los Angeles (the camp default) but not in UTC.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-08-25T03:00:00Z"));
    h.rows = [{ id: "d-1", title: "Gate opens", description: null, date: "2026-08-24", endDate: null, category: null }];
    h.mockGetScope.mockResolvedValue({
      kind: "event",
      event: { id: "event-a", name: "Event A", timezone: "UTC" },
      year: 2026,
    });

    try {
      const tree = await AdminImportantDatesPage();
      expect(cardTitles(tree)).toEqual(["Past"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("splits annual dates by the camp's timezone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-08-25T03:00:00Z"));
    h.rows = [{ id: "d-1", title: "Gate opens", description: null, date: "2026-08-24", endDate: null, category: null }];

    try {
      const tree = await AdminImportantDatesPage();
      expect(cardTitles(tree)).toEqual(["Happening now"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads the annual year's dates that belong to no event", async () => {
    await AdminImportantDatesPage();

    const query = render(h.wheres[0]);
    expect(query.sql).toContain('"important_dates"."event_id" is null');
    expect(query.params).toEqual([2026, "org-1", true]);
  });

  it.each([
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
  ])("shows the scope notice and reads nothing for $kind", async (scope) => {
    h.mockGetScope.mockResolvedValue(scope);

    const tree = await AdminImportantDatesPage();

    expect(findProps(tree, AdminScopeUnavailable)).toMatchObject({ scope, action: "/admin/important-dates" });
    expect(h.wheres).toHaveLength(0);
  });
});
