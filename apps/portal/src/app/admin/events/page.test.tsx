// @vitest-environment jsdom
import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../test/server-component";

const {
  mockHasAdminRole,
  mockRequireAdminContext,
  mockListEvents,
  mockGetFinanceSummary,
  mockGetRequestEventContext,
  mockRedirect,
  mockListEventRoster,
  mockRoster,
} = vi.hoisted(() => ({
  mockListEventRoster: vi.fn(),
  mockRoster: vi.fn((_props: unknown) => null),
  mockHasAdminRole: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockListEvents: vi.fn(),
  mockGetFinanceSummary: vi.fn(),
  mockGetRequestEventContext: vi.fn(),
  mockRedirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, prefetch, ...props }: { children?: ReactNode; href: string; prefetch?: boolean }) => (
    <a data-prefetch={prefetch === false ? "false" : "true"} href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/db/queries", () => ({ listEvents: mockListEvents, getEventFinanceSummary: mockGetFinanceSummary }));
vi.mock("@/lib/request-event-context", () => ({ getRequestEventContext: mockGetRequestEventContext }));
vi.mock("@playa-os/portal-data/members/event-participation-status", async (importActual) => ({
  ...(await importActual<typeof import("@playa-os/portal-data/members/event-participation-status")>()),
  listEventRoster: mockListEventRoster,
}));
vi.mock("./actions", () => ({ decideParticipation: vi.fn() }));
vi.mock("./participation-roster", () => ({ ParticipationRoster: mockRoster }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children, ...props }: { children?: ReactNode; type?: "submit" | "button"; variant?: string }) => (
    <button {...props}>{children}</button>
  ),
  Card: ({ children, title }: { children?: ReactNode; title?: string }) => (
    <article>
      <h2>{title}</h2>
      {children}
    </article>
  ),
  StatCard: ({ label, value }: { label: string; value: string }) => (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  ),
}));

import AdminEventsPage from "./page";

const event = (id: string, name: string, status = "published") =>
  ({
    id,
    orgId: "org-1",
    name,
    slug: id,
    startDate: "2027-08-01",
    endDate: "2027-08-08",
    location: "Nevada",
    status,
  }) as never;

describe("admin events workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "profile-1", role: "admin" });
    mockListEvents.mockResolvedValue([event("bm-2027", "Burning Man 2027"), event("regional-2027", "Regional 2027")]);
    mockGetRequestEventContext.mockResolvedValue(undefined);
    mockListEventRoster.mockResolvedValue([]);
    mockGetFinanceSummary.mockResolvedValue({
      confirmedParticipants: 42,
      attendingParticipants: 55,
      duesCollected: "1200.00",
      duesPaymentCount: 12,
      budgetRemaining: "400.00",
      vendorOutstanding: "90.00",
    });
  });

  it("requires finance access before loading event data", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    await expect(AdminEventsPage()).rejects.toThrow("REDIRECT:/admin");

    expect(mockRequireAdminContext).not.toHaveBeenCalled();
    expect(mockListEvents).not.toHaveBeenCalled();
  });

  it("requires an explicit choice and offers separate links for same-year events", async () => {
    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByText("Choose an event to see its participation and finance.")).toBeTruthy();
    expect(view.getAllByRole("link", { name: "Open event workspace" })[0]?.getAttribute("href")).toBe(
      "/admin/events?eventId=bm-2027",
    );
    expect(view.getAllByRole("link", { name: "Open event workspace" })[1]?.getAttribute("href")).toBe(
      "/admin/events?eventId=regional-2027",
    );
    expect(view.getAllByRole("link", { name: "Open event workspace" })[0]?.getAttribute("data-prefetch")).toBe("false");
    expect(mockGetFinanceSummary).not.toHaveBeenCalled();
  });

  it("loads only the selected org/event summary and permits switching or clearing", async () => {
    mockGetRequestEventContext.mockResolvedValueOnce(event("regional-2027", "Regional 2027"));

    const view = await renderServerComponent(AdminEventsPage());

    expect(mockGetFinanceSummary).toHaveBeenCalledWith("org-1", "regional-2027");
    expect(view.getByRole("heading", { name: "Regional 2027" })).toBeTruthy();
    expect(view.getByText("42")).toBeTruthy();
    expect(view.getByRole("link", { name: "Clear selection" }).getAttribute("href")).toBe("/admin/events?eventId=");
    expect(view.getByRole("link", { name: "Clear selection" }).getAttribute("data-prefetch")).toBe("false");
    expect(view.getByRole("option", { name: "Burning Man 2027 · 2027" })).toBeTruthy();
    expect(view.getByRole("option", { name: "Regional 2027 · 2027" })).toBeTruthy();
    expect(mockGetRequestEventContext).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "profile-1", role: "admin" },
      "manage",
      { allowEvent: expect.any(Function) },
    );
  });

  it("revalidates event context on each page render when the selected event changes", async () => {
    mockGetRequestEventContext
      .mockResolvedValueOnce(event("bm-2027", "Burning Man 2027"))
      .mockResolvedValueOnce(event("regional-2027", "Regional 2027"));

    const initialView = await renderServerComponent(AdminEventsPage());
    initialView.unmount();
    const view = await renderServerComponent(AdminEventsPage());

    expect(mockGetFinanceSummary).toHaveBeenNthCalledWith(1, "org-1", "bm-2027");
    expect(mockGetFinanceSummary).toHaveBeenNthCalledWith(2, "org-1", "regional-2027");
    expect(view.getByRole("heading", { name: "Regional 2027" })).toBeTruthy();
  });

  it("limits scoped finance admins to published event choices and read access", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "profile-1", role: "member" });
    mockListEvents.mockResolvedValueOnce([
      event("published", "Published Regional"),
      event("draft", "Draft Regional", "draft"),
    ]);

    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByRole("link", { name: "Open event workspace" }).getAttribute("href")).toBe(
      "/admin/events?eventId=published",
    );
    expect(view.queryByText("Draft Regional")).toBeNull();
    expect(mockGetRequestEventContext).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "profile-1", role: "member" },
      "read_description",
      { allowEvent: expect.any(Function) },
    );
  });

  it("does not read finance for an archived event returned by a scoped selection", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "profile-1", role: "member" });
    mockGetRequestEventContext.mockImplementationOnce(async (_actor, _operation, options) => {
      const archivedEvent = event("archived", "Archived Regional", "archived");
      return options.allowEvent(archivedEvent) ? archivedEvent : undefined;
    });

    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByText("Choose an event to see its participation and finance.")).toBeTruthy();
    expect(mockGetFinanceSummary).not.toHaveBeenCalled();
  });

  it("gives a full admin the selected event's roster with the decisions each row allows", async () => {
    mockGetRequestEventContext.mockResolvedValueOnce(event("bm-2027", "Burning Man 2027"));
    mockListEventRoster.mockResolvedValueOnce([
      { id: "p-1", profileId: "m-1", name: "Ada", email: "a@x", status: "legacy_unknown", attendanceResponse: null },
      { id: "p-2", profileId: "m-2", name: "Bo", email: "b@x", status: "waitlisted", attendanceResponse: null },
      { id: "p-3", profileId: "m-3", name: "Cy", email: "c@x", status: "confirmed", attendanceResponse: null },
    ]);

    await renderServerComponent(AdminEventsPage());

    expect(mockListEventRoster).toHaveBeenCalledWith("org-1", "bm-2027");
    const props = mockRoster.mock.calls[0]?.[0] as { eventId: string; rows: { id: string; decisions: string[] }[] };
    expect(props.eventId).toBe("bm-2027");
    expect(props.rows.map((row) => [row.id, row.decisions])).toEqual([
      ["p-1", ["confirmed", "waitlisted", "declined"]],
      ["p-2", ["confirmed", "declined"]],
      ["p-3", []],
    ]);
  });

  it("does not load or show the roster to a scoped finance admin", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "profile-1", role: "member" });
    mockGetRequestEventContext.mockResolvedValueOnce(event("bm-2027", "Burning Man 2027"));

    await renderServerComponent(AdminEventsPage());

    expect(mockListEventRoster).not.toHaveBeenCalled();
    expect(mockRoster).not.toHaveBeenCalled();
  });
  it("links a full admin to each event's management page and to a new event", async () => {
    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByRole("link", { name: "Manage Burning Man 2027" }).getAttribute("href")).toBe(
      "/admin/events/bm-2027",
    );
    expect(view.getByRole("link", { name: "New event" }).getAttribute("href")).toBe("/admin/events/new");
  });

  it("offers a full admin a first event from the empty state", async () => {
    mockListEvents.mockResolvedValueOnce([]);

    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByText("No events yet")).toBeTruthy();
    expect(view.getAllByRole("link", { name: "New event" })).toHaveLength(1);
  });

  it("links the selected event to its management page and keeps the ?eventId workspace", async () => {
    mockGetRequestEventContext.mockResolvedValueOnce(event("regional-2027", "Regional 2027"));

    const view = await renderServerComponent(AdminEventsPage());

    expect(view.getByRole("link", { name: "Manage event" }).getAttribute("href")).toBe("/admin/events/regional-2027");
    expect(view.getByRole("link", { name: "Clear selection" }).getAttribute("href")).toBe("/admin/events?eventId=");
  });

  it("gives a scoped finance admin no event management links", async () => {
    mockRequireAdminContext.mockResolvedValueOnce({ orgId: "org-1", profileId: "profile-1", role: "member" });

    const view = await renderServerComponent(AdminEventsPage());

    expect(view.queryByRole("link", { name: /^Manage / })).toBeNull();
    expect(view.queryByRole("link", { name: "New event" })).toBeNull();
  });
});
