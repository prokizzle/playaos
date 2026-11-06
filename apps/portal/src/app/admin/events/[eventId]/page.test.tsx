// @vitest-environment jsdom
import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireAdminContext: vi.fn(),
  requireOrgContext: vi.fn(),
  getEventById: vi.fn(),
  lifecycle: vi.fn((_props: unknown) => null),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children?: ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mocks.requireAdminContext,
  requireOrgContext: mocks.requireOrgContext,
}));
vi.mock("@playa-os/db/queries", () => ({ getEventById: mocks.getEventById }));
vi.mock("../actions", () => ({ publishEventAction: vi.fn(), archiveEventAction: vi.fn() }));
vi.mock("../event-lifecycle-actions", () => ({ EventLifecycleActions: mocks.lifecycle }));

import EventOverviewPage from "./page";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@x" };
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

function event(status: string, overrides: Record<string, unknown> = {}) {
  return {
    id: EVENT_ID,
    orgId: "org-1",
    name: "Regional Burn",
    slug: "regional-2027",
    description: null,
    location: "Texas",
    status,
    startDate: "2027-04-01",
    endDate: "2027-04-05",
    timezone: "America/Chicago",
    registrationMode: "approval",
    capacity: null,
    ...overrides,
  };
}

const render = (eventId = EVENT_ID) =>
  renderServerComponent(EventOverviewPage({ params: Promise.resolve({ eventId }) }));

describe("event overview page", () => {
  beforeEach(() => {
    for (const mock of [mocks.requireAdminContext, mocks.requireOrgContext, mocks.getEventById, mocks.lifecycle]) {
      mock.mockReset();
    }
    mocks.requireAdminContext.mockResolvedValue(ADMIN);
    mocks.requireOrgContext.mockResolvedValue(ADMIN);
    mocks.lifecycle.mockImplementation(() => null);
  });

  it("shows the event's status, dates and timezone, scoped to the admin's org", async () => {
    mocks.getEventById.mockResolvedValue(event("draft"));

    const view = await render();

    expect(mocks.getEventById).toHaveBeenCalledWith("org-1", EVENT_ID);
    expect(view.getByRole("heading", { level: 1, name: "Regional Burn" })).toBeTruthy();
    expect(view.getByText("Draft")).toBeTruthy();
    expect(view.getByText("Apr 1, 2027")).toBeTruthy();
    expect(view.getByText("Apr 5, 2027")).toBeTruthy();
    expect(view.getByText("America/Chicago")).toBeTruthy();
    expect(view.getByText("No limit")).toBeTruthy();
    expect(view.getByRole("link", { name: "Edit event" }).getAttribute("href")).toBe(`/admin/events/${EVENT_ID}/edit`);
    expect(view.getByRole("link", { name: "Preparation checklist" }).getAttribute("href")).toBe(
      `/admin/events/${EVENT_ID}/requirements`,
    );
    expect(view.getByRole("link", { name: "Open participation and finance" }).getAttribute("href")).toBe(
      `/admin/events?eventId=${EVENT_ID}`,
    );
  });

  it.each([
    ["draft", true, true],
    ["published", false, true],
    ["archived", false, false],
  ])("offers only the allowed transitions for a %s event", async (status, canPublish, canArchive) => {
    mocks.getEventById.mockResolvedValue(event(status));

    await render();

    expect(mocks.lifecycle.mock.calls[0]?.[0]).toMatchObject({ eventId: EVENT_ID, canPublish, canArchive });
  });

  it("renders not found for another org's event id", async () => {
    mocks.getEventById.mockResolvedValue(undefined);

    await expect(render()).rejects.toThrow("NOT_FOUND");
    expect(mocks.getEventById).toHaveBeenCalledWith("org-1", EVENT_ID);
  });

  it("renders not found for a malformed event id without querying", async () => {
    await expect(render("not-a-uuid")).rejects.toThrow("NOT_FOUND");
    expect(mocks.getEventById).not.toHaveBeenCalled();
  });

  it("sends a scoped finance admin back to the workspace before loading the event", async () => {
    mocks.requireAdminContext.mockResolvedValue({ ...ADMIN, role: "member" });

    await expect(render()).rejects.toThrow("REDIRECT:/admin/events");
    expect(mocks.getEventById).not.toHaveBeenCalled();
  });
});
