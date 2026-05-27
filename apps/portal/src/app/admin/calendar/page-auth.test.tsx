import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireAdminContext, mockHasAllScopes } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAllScopes: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));

vi.mock("@playa-os/portal-data/google/scopes", () => ({ hasAllScopes: mockHasAllScopes }));

vi.mock("@playa-os/portal-data/google/calendar", () => ({ listEvents: vi.fn().mockResolvedValue([]) }));

vi.mock("@playa-os/portal-data/google/tokens", () => ({ getValidGoogleAccessToken: vi.fn() }));

vi.mock("@playa-os/portal-data/google/constants", () => ({ GOOGLE_CALENDAR_SCOPES: [] }));

vi.mock("@playa-os/db/client", () => ({
  db: new Proxy(
    {},
    {
      get() {
        throw new Error("db should not be touched in gate-only tests");
      },
    },
  ),
}));

vi.mock("@playa-os/db/schema", () => ({ appConfig: {} }));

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
    mockHasAllScopes.mockResolvedValue(false);
  });

  it("gates entry with requireAdminContext (§V.V2)", async () => {
    await AdminCalendarPage();
    expect(mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("renders not-connected state when Google Calendar scopes missing", async () => {
    mockHasAllScopes.mockResolvedValueOnce(false);
    const tree = await AdminCalendarPage();
    expect(collectText(tree)).toContain("Google Calendar is not connected");
  });
});
