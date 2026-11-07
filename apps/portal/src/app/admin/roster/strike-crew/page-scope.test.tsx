import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockListEventRoster, mockAnnualRows } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockListEventRoster: vi.fn(),
  mockAnnualRows: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ listEventStrikeCrewRoster: mockListEventRoster }));

// Annual path: a chainable select whose terminal orderBy() resolves to the annual rows.
vi.mock("@playa-os/db/client", () => {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => mockAnnualRows(),
  };
  return { dbAdmin: { select: () => chain } };
});

vi.mock("@playaos/ui-kit", () => ({
  PageHeader: function PageHeader() {
    return null;
  },
}));
vi.mock("./strike-crew-roster-table", () => ({
  StrikeCrewRosterTable: function StrikeCrewRosterTable() {
    return null;
  },
}));

const { default: Page } = await import("./page");
const { StrikeCrewRosterTable } = await import("./strike-crew-roster-table");
const { PageHeader } = await import("@playaos/ui-kit");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");

/** The key of the first element of `type` in the tree. */
function findKey(node: unknown, type: unknown): unknown {
  if (node == null || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findKey(child, type);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const el = node as { type?: unknown; key?: unknown; props?: Record<string, unknown> };
  if (el.type === type) return el.key;
  return findKey(el.props?.children, type);
}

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

const ADMIN = { orgId: "org-1", profileId: "p-1", role: "admin" };
const EVENT_A = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };
const EVENT_ROW = { id: "u-1", name: "Ada", email: "ada@example.com", role: "member", departureDate: "2026-08-20" };
const ANNUAL_ROW = { id: "u-2", name: "Bo", email: "bo@example.com", role: "admin", departureDate: null };

describe("strike-crew roster page event scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue(ADMIN);
    mockGetScope.mockResolvedValue(EVENT_A);
    mockListEventRoster.mockResolvedValue([EVENT_ROW]);
    mockAnnualRows.mockResolvedValue([ANNUAL_ROW]);
  });

  it("renders only the selected event's roster, labelled with the event", async () => {
    const tree = await Page();

    expect(mockListEventRoster).toHaveBeenCalledWith("org-1", "event-a");
    expect(mockAnnualRows).not.toHaveBeenCalled();
    expect(findProps(tree, StrikeCrewRosterTable)).toEqual({ rows: [EVENT_ROW] });
    expect(findProps(tree, PageHeader)?.subtitle).toMatch(/Event A$/);
  });

  it("reads the annual camp-year rows for the scope's year when the year has no event", async () => {
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2025 });

    const tree = await Page();

    expect(mockListEventRoster).not.toHaveBeenCalled();
    expect(findProps(tree, StrikeCrewRosterTable)).toEqual({ rows: [ANNUAL_ROW] });
    expect(findProps(tree, PageHeader)?.subtitle).toMatch(/2025$/);
  });

  it.each([
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_not_found" },
  ])("shows the scope notice and loads no roster for $kind", async (scope) => {
    mockGetScope.mockResolvedValue(scope);

    const tree = await Page();

    expect(findProps(tree, AdminScopeUnavailable)).toMatchObject({ scope, action: "/admin/roster/strike-crew" });
    expect(findProps(tree, StrikeCrewRosterTable)).toBeUndefined();
    expect(mockListEventRoster).not.toHaveBeenCalled();
    expect(mockAnnualRows).not.toHaveBeenCalled();
  });

  it("keys the table by the rendered scope, so switching events resets its page", async () => {
    expect(findKey(await Page(), StrikeCrewRosterTable)).toBe("event-a");

    mockGetScope.mockResolvedValue({ kind: "event", event: { id: "event-b", name: "Event B" }, year: 2026 });
    expect(findKey(await Page(), StrikeCrewRosterTable)).toBe("event-b");

    mockGetScope.mockResolvedValue({ kind: "annual", year: 2025 });
    expect(findKey(await Page(), StrikeCrewRosterTable)).toBe("annual:2025");
  });

  it("gates with requireAdminContext before resolving the scope as manage", async () => {
    await Page();

    expect(mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(mockGetScope.mock.invocationCallOrder[0]);
    expect(mockGetScope).toHaveBeenCalledWith(ADMIN, "manage");
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "member" });

    await Page();

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
    expect(mockListEventRoster).toHaveBeenCalledWith("org-1", "event-a");
  });

  it("denies a caller without an admin role at the gate, before any scope or roster read", async () => {
    mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(Page()).rejects.toThrow("Forbidden");
    expect(mockGetScope).not.toHaveBeenCalled();
    expect(mockListEventRoster).not.toHaveBeenCalled();
  });
});
