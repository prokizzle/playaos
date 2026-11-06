// @vitest-environment jsdom
import type { ReactNode } from "react";

import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../../../test/server-component";

const mocks = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  resolveEventContextSelection: vi.fn(),
  listEventRequirementsForAdmin: vi.fn(),
  getEventRequirementReadiness: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children?: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@playa-os/portal-auth", () => ({ resolveEventContextSelection: mocks.resolveEventContextSelection }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: mocks.requireOrgContext,
  requireAdminContext: mocks.requireAdminContext,
}));
vi.mock("@playa-os/portal-data/org/event-requirement-writes", () => ({
  listEventRequirementsForAdmin: mocks.listEventRequirementsForAdmin,
  getEventRequirementReadiness: mocks.getEventRequirementReadiness,
}));
vi.mock("./actions", () => ({
  createEventRequirementAction: vi.fn(),
  updateEventRequirementAction: vi.fn(),
}));

import EventRequirementsPage from "./page";

const ADMIN = { orgId: "org-1", profileId: "admin-1", userId: "admin-1", role: "admin", email: "a@example.com" };
const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const REQUIREMENT_ID = "22222222-2222-4222-8222-222222222222";

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: EVENT_ID,
    name: "Build Week",
    status: "published",
    startDate: "2026-08-20",
    endDate: "2026-08-24",
    timezone: "America/Los_Angeles",
    ...overrides,
  };
}

const requirement = {
  id: REQUIREMENT_ID,
  title: "Read the safety briefing",
  description: "Before you arrive.",
  required: true,
  templateVersion: 2,
  completionMode: "self_attest",
};

const readiness = {
  eventId: EVENT_ID,
  requirements: [{ id: REQUIREMENT_ID, title: "Read the safety briefing", templateVersion: 2, firstTimerOnly: false }],
  participants: [
    {
      participationId: "p-1",
      profileId: "m-1",
      name: "Ada",
      email: "ada@example.com",
      status: "confirmed",
      missingCount: 0,
      items: [
        {
          requirementId: REQUIREMENT_ID,
          title: "Read the safety briefing",
          templateVersion: 2,
          completed: true,
          completedAt: "2026-08-01T17:30:00.000Z",
          completedByProfileId: "m-1",
          completedByName: "Ada",
        },
      ],
    },
    {
      participationId: "p-2",
      profileId: "m-2",
      name: "Grace",
      email: null,
      status: "pending",
      missingCount: 1,
      items: [
        {
          requirementId: REQUIREMENT_ID,
          title: "Read the safety briefing",
          templateVersion: 2,
          completed: false,
          completedAt: null,
          completedByProfileId: null,
          completedByName: null,
        },
      ],
    },
  ],
};

const params = (eventId = EVENT_ID) => ({ params: Promise.resolve({ eventId }) });

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.requireAdminContext.mockResolvedValue(ADMIN);
  mocks.resolveEventContextSelection.mockResolvedValue(event());
  mocks.listEventRequirementsForAdmin.mockResolvedValue([requirement]);
  mocks.getEventRequirementReadiness.mockResolvedValue(readiness);
});

describe("EventRequirementsPage", () => {
  it("refuses a non-admin before resolving the event", async () => {
    mocks.requireAdminContext.mockRejectedValueOnce(new ForbiddenError("Admin access required"));

    await expect(EventRequirementsPage(params())).rejects.toThrow("Admin access required");
    expect(mocks.resolveEventContextSelection).not.toHaveBeenCalled();
    expect(mocks.listEventRequirementsForAdmin).not.toHaveBeenCalled();
  });

  it("404s an event the admin cannot manage, including another org's", async () => {
    mocks.resolveEventContextSelection.mockResolvedValueOnce(undefined);

    await expect(EventRequirementsPage(params())).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.resolveEventContextSelection).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "admin-1", role: "admin" },
      { eventId: EVENT_ID, source: "url" },
      "manage",
    );
    expect(mocks.getEventRequirementReadiness).not.toHaveBeenCalled();
  });

  it("reads requirements and readiness for the admin's own org", async () => {
    await renderServerComponent(EventRequirementsPage(params()));

    expect(mocks.listEventRequirementsForAdmin).toHaveBeenCalledWith("org-1", EVENT_ID);
    expect(mocks.getEventRequirementReadiness).toHaveBeenCalledWith("org-1", EVENT_ID);
  });

  it("renders the editor with a re-acknowledge option and says it is not a waiver", async () => {
    await renderServerComponent(EventRequirementsPage(params()));

    expect(screen.getByRole("heading", { level: 1, name: "Preparation checklist" })).toBeTruthy();
    expect(screen.getByText(/not a legal waiver/)).toBeTruthy();
    expect(screen.getByDisplayValue("Read the safety briefing")).toBeTruthy();
    expect(screen.getByLabelText("Require everyone to re-acknowledge")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add item" })).toBeTruthy();
  });

  it("shows each participant's done and missing items with completion time and who completed it", async () => {
    await renderServerComponent(EventRequirementsPage(params()));

    const table = screen.getByRole("table");
    const ada = within(table).getByRole("row", { name: /Ada/ });
    expect(within(ada).getByText("Done")).toBeTruthy();
    expect(within(ada).getByText(/Aug 1, 2026.*by Ada/)).toBeTruthy();
    const grace = within(table).getByRole("row", { name: /Grace/ });
    expect(within(grace).getByText("Missing")).toBeTruthy();
  });

  it("makes an archived event's checklist read-only", async () => {
    mocks.resolveEventContextSelection.mockResolvedValueOnce(event({ status: "archived" }));

    await renderServerComponent(EventRequirementsPage(params()));

    expect(screen.getAllByText(/read-only/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Add item" })).toBeNull();
    // The edit form's outer fieldset is disabled, which disables every control inside it.
    expect(screen.getByDisplayValue("Read the safety briefing").matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Save changes" }).matches(":disabled")).toBe(true);
  });
});
