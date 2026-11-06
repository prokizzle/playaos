import type { ReactNode } from "react";
import { isValidElement, Suspense } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockGetScope, mockCreateMeeting } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockCreateMeeting: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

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
vi.mock("./actions", () => ({ createMeeting: mockCreateMeeting }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
  PageHeader: () => null,
  StatCard: () => null,
}));

vi.mock("./meeting-card", () => ({ MeetingCard: () => null }));
vi.mock("./meeting-form", () => ({
  MeetingForm: function MeetingForm() {
    return null;
  },
}));
vi.mock("./meetings-dashboard", () => ({
  MeetingsDashboard: function MeetingsDashboard() {
    return null;
  },
  MeetingsDashboardFallback: () => null,
}));

const { default: AdminMeetingsPage } = await import("./page");
const { MeetingForm } = await import("./meeting-form");
const { MeetingsDashboard } = await import("./meetings-dashboard");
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

const EVENT_A = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };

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

function elementTypeNames(node: unknown): string[] {
  if (node == null || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(elementTypeNames);
  const el = node as { type?: { name?: string } | string; props?: { children?: unknown } };
  const name = typeof el.type === "function" ? el.type.name : typeof el.type === "string" ? el.type : "";
  return [name, ...elementTypeNames(el.props?.children)].filter(Boolean);
}

function hasElementType(node: unknown, type: unknown): boolean {
  if (node == null) return false;
  if (Array.isArray(node)) return node.some((child) => hasElementType(child, type));
  if (isValidElement(node)) {
    if (node.type === type) return true;
    return hasElementType((node.props as { children?: unknown }).children, type);
  }
  return false;
}

describe("admin meetings page gates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "admin" });
    mockGetScope.mockResolvedValue({ kind: "annual", year: 2026 });
  });

  it("gates entry with requireAdminContext before resolving the scope (§V.V2)", async () => {
    await AdminMeetingsPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
    expect(mockRequireAdminContext.mock.invocationCallOrder[0]).toBeLessThan(mockGetScope.mock.invocationCallOrder[0]);
    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("scopes a delegated admin admitted by requireAdminContext as an organizer", async () => {
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1", role: "member" });

    await AdminMeetingsPage();

    expect(mockGetScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "p-1", role: "admin" }, "manage");
  });

  it("denies a plain member at the gate, before resolving any scope", async () => {
    mockRequireAdminContext.mockRejectedValue(new Error("Forbidden"));

    await expect(AdminMeetingsPage()).rejects.toThrow("Forbidden");
    expect(mockGetScope).not.toHaveBeenCalled();
  });

  it.each([
    { kind: "year_required", reason: "no_active_year" },
    { kind: "event_required", year: 2026, candidates: [{ id: "event-a" }, { id: "event-b" }] },
  ])("shows the scope notice instead of meetings for $kind (§V.V3)", async (scope) => {
    mockGetScope.mockResolvedValueOnce(scope);
    const tree = await AdminMeetingsPage();
    expect(findProps(tree, AdminScopeUnavailable)).toMatchObject({ scope, action: "/admin/meetings" });
    expect(elementTypeNames(tree)).not.toContain("MeetingForm");
  });

  it("renders Create Meeting without waiting on the dashboard for the annual year", async () => {
    const tree = await AdminMeetingsPage();
    const types = elementTypeNames(tree);
    expect(types).toContain("MeetingForm");
    expect(hasElementType(tree, Suspense)).toBe(true);
    expect(findProps(tree, MeetingsDashboard)).toMatchObject({ scope: { year: 2026, eventId: null } });
    expect(collectText(tree)).toMatch(/Meetings\s+2026/);
  });

  it("shows only the selected event's meetings and binds the form to that event", async () => {
    mockGetScope.mockResolvedValueOnce(EVENT_A);
    const tree = await AdminMeetingsPage();

    expect(findProps(tree, MeetingsDashboard)).toMatchObject({ scope: { year: 2026, eventId: "event-a" } });
    expect(collectText(tree)).toMatch(/Meetings\s+Event A/);

    const { actions } = findProps(tree, MeetingForm) as { actions: { createMeeting: (fd: FormData) => unknown } };
    const fd = new FormData();
    await actions.createMeeting(fd);
    expect(mockCreateMeeting).toHaveBeenCalledWith("event-a", fd);
  });
});
