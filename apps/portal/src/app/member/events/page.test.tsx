// @vitest-environment jsdom
import type { ReactNode } from "react";

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  listRegisterableEvents: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children?: ReactNode; href: string; prefetch?: boolean }) => {
    const { prefetch: _prefetch, ...rest } = props;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@playa-os/portal-data/members/event-registration", () => ({
  listRegisterableEvents: mocks.listRegisterableEvents,
}));

import MemberEventsPage from "./page";

const CTX = { orgId: "org-1", profileId: "profile-1", userId: "profile-1", role: "member", email: "v@example.com" };

function summary(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Build Week",
    location: "Black Rock City",
    status: "published",
    startDate: "2026-08-20",
    endDate: "2026-08-24",
    participationStatus: null,
    ...overrides,
  };
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireOrgContext.mockResolvedValue(CTX);
  mocks.listRegisterableEvents.mockResolvedValue([]);
});

describe("MemberEventsPage", () => {
  it("lists events for the session's own org and profile", async () => {
    await renderServerComponent(MemberEventsPage());

    expect(mocks.listRegisterableEvents).toHaveBeenCalledWith("org-1", "profile-1");
    expect(screen.getByText("No events yet")).toBeTruthy();
  });

  it("shows each event's status and links to its detail page", async () => {
    mocks.listRegisterableEvents.mockResolvedValue([
      summary({ participationStatus: "confirmed" }),
      summary({ id: "22222222-2222-4222-8222-222222222222", name: "Strike", participationStatus: null }),
    ]);

    await renderServerComponent(MemberEventsPage());

    expect(screen.getByText("Registered")).toBeTruthy();
    expect(screen.getByText("Not registered")).toBeTruthy();
    expect(screen.getByRole("link", { name: "View event Build Week" }).getAttribute("href")).toBe(
      "/member/events/11111111-1111-4111-8111-111111111111",
    );
  });

  it("marks an archived event read-only", async () => {
    mocks.listRegisterableEvents.mockResolvedValue([summary({ status: "archived", participationStatus: "cancelled" })]);

    await renderServerComponent(MemberEventsPage());

    expect(screen.getByText("Archived · read-only")).toBeTruthy();
    expect(screen.getByText("Cancelled")).toBeTruthy();
  });
});
