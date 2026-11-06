// @vitest-environment jsdom
import type { ReactNode } from "react";

import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  getRegisterableEvent: vi.fn(),
  getMemberEventChecklist: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@playa-os/portal-data/members/event-registration", () => ({
  getRegisterableEvent: mocks.getRegisterableEvent,
}));
vi.mock("@playa-os/portal-data/members/event-checklist", async (importActual) => ({
  PREPARATION_CHECKLIST_NOTICE: (await importActual<typeof import("@playa-os/portal-data/members/event-checklist")>())
    .PREPARATION_CHECKLIST_NOTICE,
  getMemberEventChecklist: mocks.getMemberEventChecklist,
}));
vi.mock("../actions", () => ({
  registerForEventAction: vi.fn(),
  cancelEventRegistrationAction: vi.fn(),
  completeChecklistItemAction: vi.fn(),
}));

import MemberEventPage from "./page";

const CTX = { orgId: "org-1", profileId: "profile-1", userId: "profile-1", role: "member", email: "v@example.com" };
const EVENT_ID = "11111111-1111-4111-8111-111111111111";

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENT_ID,
    slug: "build-week",
    name: "Build Week",
    description: "Help us build camp.",
    location: "Black Rock City",
    status: "published",
    startDate: "2026-08-20",
    endDate: "2026-08-24",
    timezone: "America/Los_Angeles",
    registrationMode: "open",
    registrationOpensAt: null,
    registrationClosesAt: "2026-08-01T07:00:00.000Z",
    capacity: 10,
    windowState: "open",
    participationStatus: null,
    confirmedCount: 3,
    outcome: "confirm",
    ...overrides,
  };
}

const params = (eventId = EVENT_ID) => ({ params: Promise.resolve({ eventId }) });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.requireOrgContext.mockResolvedValue(CTX);
  mocks.getRegisterableEvent.mockResolvedValue(event());
  mocks.getMemberEventChecklist.mockResolvedValue(null);
});

describe("MemberEventPage", () => {
  it("404s a draft or unknown event", async () => {
    mocks.getRegisterableEvent.mockRejectedValue(new NotFoundError("Event", EVENT_ID));

    await expect(MemberEventPage(params())).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalledTimes(1);
    expect(mocks.getMemberEventChecklist).not.toHaveBeenCalled();
  });

  it("reads the event for the session's own org and profile only", async () => {
    await renderServerComponent(MemberEventPage(params()));

    expect(mocks.getRegisterableEvent).toHaveBeenCalledWith("org-1", "profile-1", EVENT_ID);
    expect(mocks.getMemberEventChecklist).toHaveBeenCalledWith("org-1", "profile-1", EVENT_ID);
  });

  it("lets other errors reach the error boundary", async () => {
    mocks.getRegisterableEvent.mockRejectedValue(new Error("db down"));

    await expect(MemberEventPage(params())).rejects.toThrow("db down");
    expect(mocks.notFound).not.toHaveBeenCalled();
  });

  it("shows dates, the time zone, seats and a register control for an unregistered volunteer", async () => {
    await renderServerComponent(MemberEventPage(params()));

    expect(screen.getByRole("heading", { level: 1, name: "Build Week" })).toBeTruthy();
    expect(screen.getByText(/Aug 20, 2026 – Aug 24, 2026/)).toBeTruthy();
    expect(screen.getByText(/Times shown in America\/Los_Angeles/)).toBeTruthy();
    expect(screen.getByText("3 of 10 seats confirmed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Register" })).toBeTruthy();
    expect(screen.queryByText("Preparation checklist")).toBeNull();
  });

  it("shows the preparation checklist with its not-a-waiver notice to a registered volunteer", async () => {
    mocks.getRegisterableEvent.mockResolvedValue(event({ participationStatus: "confirmed" }));
    mocks.getMemberEventChecklist.mockResolvedValue({
      eventId: EVENT_ID,
      participationStatus: "confirmed",
      readOnly: false,
      items: [
        {
          id: "r-1",
          title: "Read the safety briefing",
          description: null,
          required: true,
          completionMode: "self_attest",
          templateVersion: 1,
          completed: false,
          completedAt: null,
          selfCompletable: true,
        },
      ],
    });

    await renderServerComponent(MemberEventPage(params()));

    expect(screen.getByText("Preparation checklist")).toBeTruthy();
    expect(screen.getByText(/It is not a legal waiver and does not sign anything\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "I have read or done this" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel registration" })).toBeTruthy();
    expect(screen.queryByText(/waiver signature/i)).toBeNull();
  });

  it("marks an archived event read-only with no registration buttons", async () => {
    mocks.getRegisterableEvent.mockResolvedValue(
      event({ status: "archived", outcome: "archived", participationStatus: "confirmed" }),
    );

    await renderServerComponent(MemberEventPage(params()));

    expect(screen.getAllByText(/read-only/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
