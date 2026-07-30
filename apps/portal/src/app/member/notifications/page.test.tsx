// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  listNotificationsForProfile: vi.fn(),
  getNotificationsLastSeenAt: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: vi.fn(),
}));

vi.mock("@playa-os/portal-data/notifications/inbox", () => ({
  listNotificationsForProfile: mocks.listNotificationsForProfile,
  getNotificationsLastSeenAt: mocks.getNotificationsLastSeenAt,
}));

vi.mock("./actions", () => ({ markNotificationsSeenAction: vi.fn() }));

// The mark-seen effect is a client component; render a stub so the server component under
// test stays synchronous and we can assert it is wired in.
vi.mock("./mark-seen", () => ({
  MarkNotificationsSeen: () => <div data-testid="mark-seen" />,
}));

import MemberNotificationsPage from "./page";

function notification(over: Record<string, unknown> = {}) {
  return {
    id: "n1",
    category: "shift_reminder",
    title: "Shift tomorrow",
    body: "Kitchen, 09:00",
    link: null,
    createdAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    unread: false,
    ...over,
  };
}

async function renderPage() {
  render(await MemberNotificationsPage());
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "p-1" });
  mocks.getNotificationsLastSeenAt.mockResolvedValue(null);
  mocks.listNotificationsForProfile.mockResolvedValue([]);
});

describe("MemberNotificationsPage", () => {
  it("scopes the query to the authenticated caller, never to a parameter", async () => {
    await renderPage();
    // The org and profile must come from requireOrgContext. If either were ever taken from
    // a search param, one member could read another's inbox.
    expect(mocks.listNotificationsForProfile).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", profileId: "p-1" }),
    );
  });

  it("renders an empty state when nothing has been sent", async () => {
    await renderPage();
    expect(screen.getByText("No notifications yet")).toBeTruthy();
  });

  it("renders the title, body, and a human-readable category label", async () => {
    mocks.listNotificationsForProfile.mockResolvedValue([notification()]);
    await renderPage();

    expect(screen.getByText("Shift tomorrow")).toBeTruthy();
    expect(screen.getByText("Kitchen, 09:00")).toBeTruthy();
    // From NOTIFICATION_CATEGORY_LABELS, not the raw "shift_reminder" enum value.
    expect(screen.getByText("Shift reminder")).toBeTruthy();
    expect(screen.queryByText("shift_reminder")).toBeNull();
  });

  it("falls back to the raw category for a value not in the contract", async () => {
    // notification_log.category is plain text with no CHECK, so a renamed or legacy value
    // can appear. The row must still render rather than showing a blank label.
    mocks.listNotificationsForProfile.mockResolvedValue([notification({ category: "legacy_thing" })]);
    await renderPage();
    expect(screen.getByText("legacy_thing")).toBeTruthy();
  });

  it("links a notification that carries data.link and does not link one that doesn't", async () => {
    mocks.listNotificationsForProfile.mockResolvedValue([
      notification({ id: "a", title: "Linked", link: "/member/shifts" }),
      notification({ id: "b", title: "Unlinked", link: null }),
    ]);
    await renderPage();

    expect(screen.getByRole("link", { name: /Linked/ }).getAttribute("href")).toBe("/member/shifts");
    expect(screen.queryByRole("link", { name: /Unlinked/ })).toBeNull();
  });

  it("marks unread notifications for screen readers, not only by colour", async () => {
    mocks.listNotificationsForProfile.mockResolvedValue([notification({ id: "u", title: "New thing", unread: true })]);
    await renderPage();
    // The dot alone is aria-hidden, so without this an unread notification is
    // indistinguishable to a screen-reader user.
    expect(screen.getByText("Unread")).toBeTruthy();
  });

  it("does not label a read notification as unread", async () => {
    mocks.listNotificationsForProfile.mockResolvedValue([notification({ unread: false })]);
    await renderPage();
    expect(screen.queryByText("Unread")).toBeNull();
  });

  it("advances the high-water mark after render", async () => {
    mocks.listNotificationsForProfile.mockResolvedValue([notification({ unread: true })]);
    await renderPage();
    // Rendered alongside the list — marking seen during render would strip the unread styling
    // off the very notifications the member came to read.
    expect(screen.getByTestId("mark-seen")).toBeTruthy();
    expect(screen.getByText("Unread")).toBeTruthy();
  });

  it("passes the fetched high-water mark through to the list query", async () => {
    mocks.getNotificationsLastSeenAt.mockResolvedValue("2026-07-20T00:00:00.000Z");
    await renderPage();
    // Fetched once and reused, rather than re-read inside the query.
    expect(mocks.listNotificationsForProfile).toHaveBeenCalledWith(
      expect.objectContaining({ lastSeenAt: "2026-07-20T00:00:00.000Z" }),
    );
  });
});
