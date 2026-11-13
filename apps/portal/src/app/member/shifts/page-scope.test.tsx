// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Member shifts page on the request scope (playa-0i3qp.11.124, Copilot r4558693659). A year
 * selection, or none, that resolves to the year's single event shows that event's shifts, the
 * event the layout shows as selected. It used to read only the raw selection, so a year link
 * showed "Select an event" while the layout had already opened the event.
 */

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockFeatureInScope: vi.fn(),
  mockProfileFindFirst: vi.fn(),
  mockParticipationFindFirst: vi.fn(),
  mockOrgFindFirst: vi.fn(),
  memberOptions: { allowEvent: () => true },
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: h.mockRequireOrgContext }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: h.mockFeatureInScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: vi.fn(() => {
      throw new Error("no shift read expected without a confirmed participation");
    }),
    query: {
      profiles: { findFirst: h.mockProfileFindFirst },
      eventParticipations: { findFirst: h.mockParticipationFindFirst },
      organizations: { findFirst: h.mockOrgFindFirst },
    },
  },
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
}));
vi.mock("./actions", () => ({ signUpForShift: vi.fn(), cancelShiftSignup: vi.fn() }));
vi.mock("./available-shifts", () => ({ AvailableShifts: () => <p>AVAILABLE_SHIFTS</p> }));

const { default: MemberShiftsPage } = await import("./page");

const SOLE_EVENT = {
  id: "sole-event",
  status: "published",
  preset: null,
  featureOverrides: null,
  timezone: "America/Los_Angeles",
};

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockGetScope,
    h.mockFeatureInScope,
    h.mockProfileFindFirst,
    h.mockParticipationFindFirst,
    h.mockOrgFindFirst,
  ]) {
    mock.mockReset();
  }
  h.mockRequireOrgContext.mockResolvedValue({ orgId: "org-1", profileId: "profile-1", role: "member" });
  h.mockFeatureInScope.mockResolvedValue(undefined);
  h.mockProfileFindFirst.mockResolvedValue({ id: "profile-1", status: "active" });
  h.mockParticipationFindFirst.mockResolvedValue(null);
  h.mockOrgFindFirst.mockResolvedValue({ features: {}, preset: null });
});

describe("member shifts page scope", () => {
  it("shows the event a year selection resolved to, not the 'Select an event' card", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event", event: SOLE_EVENT, year: 2026 });

    render(await MemberShiftsPage());

    expect(h.mockGetScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "profile-1", role: "member" },
      "read_member_event",
      h.memberOptions,
    );
    expect(h.mockFeatureInScope).toHaveBeenCalledWith("ShiftScheduling", "org-1", "sole-event");
    expect(h.mockParticipationFindFirst).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: "Select an event" })).toBeNull();
  });

  it.each([
    ["an annual year", { kind: "annual", year: 2026 }],
    ["a year with several events", { kind: "event_required", year: 2026, candidates: [] }],
  ])("asks for an event and reads nothing on %s", async (_label, scope) => {
    h.mockGetScope.mockResolvedValue(scope);

    render(await MemberShiftsPage());

    expect(h.mockFeatureInScope).toHaveBeenCalledWith("ShiftScheduling", "org-1", null);
    expect(h.mockParticipationFindFirst).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Select an event" })).toBeTruthy();
  });

  it("404s an event the scope rejected before any read", async () => {
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    await expect(MemberShiftsPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.mockFeatureInScope).not.toHaveBeenCalled();
    expect(h.mockProfileFindFirst).not.toHaveBeenCalled();
  });
});
