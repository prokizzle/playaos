// @vitest-environment jsdom

import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  requireOrgContext: vi.fn(),
  getMemberRequestEventScope: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.requireOrgContext }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { allowEvent: () => true } }));
vi.mock("@/lib/request-event-scope", () => ({ getMemberRequestEventScope: mocks.getMemberRequestEventScope }));
vi.mock("@playaos/ui-kit", () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>
      unavailable {scope.kind} at {action}
    </p>
  ),
}));

import BikeInterestPage from "./page";

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";

async function landing() {
  await expect(BikeInterestPage()).rejects.toThrow(/^redirect:/);
  return mocks.redirect.mock.calls.at(-1)?.[0];
}

beforeEach(() => {
  mocks.redirect.mockClear();
  mocks.requireOrgContext.mockReset().mockResolvedValue({ orgId: "org-1", profileId: "profile-1", role: "member" });
  mocks.getMemberRequestEventScope.mockReset();
});

/**
 * The bike-interest nudge email links here on every camp origin (playa-0i3qp.11.108). It routes by
 * the request's member scope, as the layout and the profile do (playa-0i3qp.11.124).
 */
describe("/member/bike-interest", () => {
  it("sends an event scope to that event's Bike Rental section", async () => {
    mocks.getMemberRequestEventScope.mockResolvedValue({ kind: "event", event: { id: EVENT_ID }, year: 2026 });
    expect(await landing()).toBe(`/member/profile?eventId=${EVENT_ID}#bike-rental`);
    expect(mocks.getMemberRequestEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "profile-1", role: "member" },
      "read_member_event",
      expect.any(Object),
    );
  });

  it("lands an event-less configured year on the profile form for that year", async () => {
    mocks.getMemberRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    expect(await landing()).toBe("/member/profile?year=2026#bike-rental");
  });

  it.each([
    ["a year with several events", { kind: "event_required", year: 2026, candidates: [] }],
    ["a link for another year", { kind: "year_not_current", year: 2025, configuredYear: 2026 }],
    ["no configured year", { kind: "year_required", reason: "no_active_year" }],
  ])("shows the shared scope notice for %s", async (_label, scope) => {
    mocks.getMemberRequestEventScope.mockResolvedValue(scope);
    const { container } = render(await BikeInterestPage());
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(container.textContent).toContain(`unavailable ${scope.kind} at /member/bike-interest`);
  });
});
