import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockResolveCampCalendarAccess, mockGetScope } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockResolveCampCalendarAccess: vi.fn(),
  mockGetScope: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/google/camp-calendar", () => ({
  resolveCampCalendarAccess: mockResolveCampCalendarAccess,
}));

vi.mock("@playa-os/portal-data/google/calendar", () => ({ listEvents: vi.fn().mockResolvedValue([]) }));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./calendar-event-list", () => ({ CalendarEventList: () => null }));
vi.mock("./create-event-form", () => ({ CreateEventForm: () => null }));
vi.mock("./sync-panel", () => ({
  SyncPanel: function SyncPanel() {
    return null;
  },
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetScope,
  eventScopeToken: (scope: { kind: string; year: number; event?: { id: string } }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/components/admin-scope-unavailable", () => ({
  AdminScopeUnavailable: function AdminScopeUnavailable() {
    return null;
  },
}));
vi.mock("./event-kinds", () => ({ getCalendarEventKind: () => null }));

const { default: AdminCalendarPage } = await import("./page");
const { SyncPanel } = await import("./sync-panel");
const { AdminScopeUnavailable } = await import("@/components/admin-scope-unavailable");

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

const ORG_ACCESS = { source: "org", calendar: { id: "org-cal", name: "Camp Calendar" }, accessToken: "org-token" };

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

describe("admin calendar page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1", profileId: "p-1", role: "admin" });
    mockResolveCampCalendarAccess.mockResolvedValue(null);
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
  });

  it("binds the sync panel to the selected event", async () => {
    mockResolveCampCalendarAccess.mockResolvedValueOnce(ORG_ACCESS);
    mockGetScope.mockResolvedValueOnce({ kind: "event", event: { id: "event-a" }, year: 2026 });

    const tree = await AdminCalendarPage();

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
    expect(findProps(tree, SyncPanel)).toMatchObject({ calendarId: "org-cal", scopeToken: "event-a" });
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1", profileId: "p-1", role: "member" });
    mockResolveCampCalendarAccess.mockResolvedValueOnce(ORG_ACCESS);

    await AdminCalendarPage();

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("denies a plain member at the gate, before resolving any scope", async () => {
    mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminCalendarPage()).rejects.toThrow("Forbidden");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it("asks for an event instead of syncing when the year has several", async () => {
    mockResolveCampCalendarAccess.mockResolvedValueOnce(ORG_ACCESS);
    const scope = { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] };
    mockGetScope.mockResolvedValueOnce(scope);

    const tree = await AdminCalendarPage();

    expect(findProps(tree, SyncPanel)).toBeUndefined();
    expect(findProps(tree, AdminScopeUnavailable)).toMatchObject({ scope, action: "/admin/calendar" });
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminCalendarPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("renders the no-camp-calendar empty state when access does not resolve", async () => {
    mockResolveCampCalendarAccess.mockResolvedValueOnce(null);
    const tree = await AdminCalendarPage();
    expect(collectText(tree)).toContain("No camp calendar configured");
  });

  it("does not gate on personal Google scopes — renders the calendar UI when org access resolves", async () => {
    mockResolveCampCalendarAccess.mockResolvedValueOnce({
      source: "org",
      calendar: { id: "org-cal", name: "Camp Calendar" },
      accessToken: "org-token",
    });
    const tree = await AdminCalendarPage();
    const text = collectText(tree);
    expect(text).not.toContain("No camp calendar configured");
    expect(mockResolveCampCalendarAccess).toHaveBeenCalledWith("org-1", "user-1");
  });
});
