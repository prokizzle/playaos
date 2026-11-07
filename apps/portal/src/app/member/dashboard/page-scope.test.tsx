import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * Member dashboard page on the request scope (ADR-132). High-risk paths:
 * - the scope is resolved once, with the member operation and published-only events, and every
 *   section gets that same scope;
 * - an unrenderable scope keeps the org-wide profile hero (with no scope) and shows one member
 *   scope notice in place of the four scoped sections, which never run.
 */

const h = vi.hoisted(() => {
  const sections: Array<{ name: string; scope: unknown }> = [];
  return {
    mockRequireOrgContext: vi.fn(),
    mockRequireAdminContext: vi.fn(),
    mockGetScope: vi.fn(),
    memberEventOptions: { allowEvent: () => true },
    sections,
    /** A section stub that records the scope it was handed. */
    sectionStub(name: string) {
      return ({ scope }: { scope: unknown }) => {
        sections.push({ name, scope });
        return name;
      };
    },
  };
});

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: h.mockGetScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <div role="status">{`unavailable:${scope.kind}:${action}`}</div>
  ),
}));

vi.mock("./sections/profile-section", () => ({ ProfileSection: h.sectionStub("profile") }));
vi.mock("./sections/status-cards-section", () => ({ StatusCardsSection: h.sectionStub("status-cards") }));
vi.mock("./sections/needs-attention-section", () => ({ NeedsAttentionSection: h.sectionStub("needs-attention") }));
vi.mock("./sections/meetings-section", () => ({ MeetingsSection: h.sectionStub("meetings") }));
vi.mock("./sections/readiness-section", () => ({ ReadinessSection: h.sectionStub("readiness") }));

const { default: DashboardPage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);
const SCOPED_SECTIONS = ["status-cards", "needs-attention", "meetings", "readiness"];

beforeEach(() => {
  for (const mock of [h.mockRequireOrgContext, h.mockRequireAdminContext, h.mockGetScope]) mock.mockReset();
  h.sections.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockGetScope.mockResolvedValue(EVENT_A);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member dashboard page scope", () => {
  it("resolves the scope once with the member operation and published-only options", async () => {
    // Act
    renderToStaticMarkup(await DashboardPage());

    // Assert
    expect(h.mockGetScope).toHaveBeenCalledTimes(1);
    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberEventOptions);
  });

  it.each([
    ["event", EVENT_A],
    ["annual", { kind: "annual", year: 2026 }],
  ])("hands the %s scope to every section", async (_kind, scope) => {
    // Arrange
    h.mockGetScope.mockResolvedValue(scope);

    // Act
    const html = renderToStaticMarkup(await DashboardPage());

    // Assert
    expect(h.sections.map((section) => section.name)).toEqual(["profile", ...SCOPED_SECTIONS]);
    for (const section of h.sections) expect(section.scope).toBe(scope);
    expect(html).not.toContain("unavailable:");
  });

  it.each([
    ["event_required", { kind: "event_required", year: 2026, candidates: [] }],
    ["year_required", { kind: "year_required", reason: "no_active_year" }],
    ["event_not_found", { kind: "event_not_found" }],
  ])("on %s keeps the profile hero with no scope and shows one notice for the rest", async (kind, scope) => {
    // Arrange
    h.mockGetScope.mockResolvedValue(scope);

    // Act
    const html = renderToStaticMarkup(await DashboardPage());

    // Assert
    expect(h.sections).toEqual([{ name: "profile", scope: null }]);
    expect(html).toContain("profile");
    expect(html.match(/unavailable:/g)).toHaveLength(1);
    expect(html).toContain(`unavailable:${kind}:/member/dashboard`);
    for (const name of SCOPED_SECTIONS) expect(html).not.toContain(name);
  });
});
