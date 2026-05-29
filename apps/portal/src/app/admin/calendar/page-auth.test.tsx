import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockResolveCampCalendarAccess } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockResolveCampCalendarAccess: vi.fn(),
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
vi.mock("./sync-panel", () => ({ SyncPanel: () => null }));
vi.mock("./event-kinds", () => ({ getCalendarEventKind: () => null }));

const { default: AdminCalendarPage } = await import("./page");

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
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", userId: "user-1" });
    mockResolveCampCalendarAccess.mockResolvedValue(null);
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
