// @vitest-environment jsdom
import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

import { makeProfile } from "./profile-test-factory";

/**
 * Member profile page on the request scope (ADR-132, playa-0i3qp.11.2.23). High-risk paths:
 * - the page root is keyed by the scope token, so an event switch remounts the form;
 * - the form gets the rendered scope's token, year and (event only) name, never the clock year;
 * - the scoped read and the admin-team read use the scope, not the active year;
 * - an unrenderable scope keeps the header and photo card, shows the fallback, and reads no scope data.
 */

interface CapturedFormProps {
  scopeToken?: string;
  year?: number;
  eventName?: string;
  campLogisticsEnabled?: boolean;
  member: { id: string };
}

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockGetScope: vi.fn(),
  mockGetMember: vi.fn(),
  mockGetReferrerById: vi.fn(),
  mockLoadProfileForScope: vi.fn(),
  mockGetAdminTeamNames: vi.fn(),
  mockRedirect: vi.fn(),
  formProps: [] as CapturedFormProps[],
  memberOptions: { allowEvent: () => true },
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    h.mockRedirect(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireOrgContext,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: h.mockGetScope,
  eventScopeToken: (scope: { kind: string; event?: { id: string }; year?: number }) =>
    scope.kind === "event" ? scope.event?.id : `annual:${scope.year}`,
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberOptions }));
vi.mock("@/lib/gravatar", () => ({ getGravatarUrl: () => "https://gravatar.test/avatar" }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope, action }: { scope: { kind: string }; action: string }) => (
    <p>
      unavailable:{scope.kind}:{action}
    </p>
  ),
}));
vi.mock("@playa-os/db/queries", () => ({
  adminTeamScopeOf: (s: { kind: string; event?: { id: string }; year?: number }) =>
    s.kind === "event" ? { kind: "event", eventId: s.event?.id } : { kind: "annual", year: s.year },
  getAdminTeamNamesByProfile: h.mockGetAdminTeamNames,
  formatAdminTeamLabel: (names: string[] | undefined) => names?.join(", ") ?? null,
}));
vi.mock("@playaos/ui-kit", () => ({
  Card: ({ title, children }: { title?: string; children?: ReactNode }) => (
    <section aria-label={title}>{children}</section>
  ),
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("./actions", () => ({ getMember: h.mockGetMember, getReferrerById: h.mockGetReferrerById }));
vi.mock("./load-profile", () => ({ loadProfileForScope: h.mockLoadProfileForScope }));
vi.mock("./photo-upload", () => ({ PhotoUpload: () => <p>photo-upload</p> }));
vi.mock("./profile-form", () => ({
  ProfileForm: (props: CapturedFormProps) => {
    h.formProps.push(props);
    return <p>profile-form</p>;
  },
}));

const { default: ProfilePage } = await import("./page");

const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2026);
const MEMBER = makeProfile({ id: "member-1" });

function lastFormProps(): CapturedFormProps {
  const props = h.formProps.at(-1);
  if (!props) throw new Error("ProfileForm was never rendered");
  return props;
}

function expectNoScopedReads() {
  expect(h.mockLoadProfileForScope).not.toHaveBeenCalled();
  expect(h.mockGetAdminTeamNames).not.toHaveBeenCalled();
  expect(h.formProps).toHaveLength(0);
}

beforeEach(() => {
  for (const mock of [
    h.mockRequireOrgContext,
    h.mockRequireAdminContext,
    h.mockGetScope,
    h.mockGetMember,
    h.mockGetReferrerById,
    h.mockLoadProfileForScope,
    h.mockGetAdminTeamNames,
    h.mockRedirect,
  ]) {
    mock.mockReset();
  }
  h.formProps.length = 0;
  h.mockRequireOrgContext.mockResolvedValue(ACTOR);
  h.mockGetScope.mockResolvedValue(EVENT_A);
  h.mockGetMember.mockResolvedValue(MEMBER);
  h.mockGetReferrerById.mockResolvedValue(null);
  h.mockLoadProfileForScope.mockResolvedValue(MEMBER);
  h.mockGetAdminTeamNames.mockResolvedValue(new Map([["member-1", ["Kitchen"]]]));
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("member profile page scope", () => {
  it("keys the page root by the scope token, so switching events remounts the form", async () => {
    // Arrange
    const keyFor = async (scope: unknown) => {
      h.mockGetScope.mockResolvedValue(scope);
      return ((await ProfilePage()) as { key: string | null }).key;
    };

    // Act
    const keyA = await keyFor(EVENT_A);
    const keyB = await keyFor(eventScopeFixture({ id: "event-b", name: "Other Event" }, 2026));
    const keyAgain = await keyFor(EVENT_A);

    // Assert
    expect(keyA).toBeTruthy();
    expect(keyB).not.toBe(keyA);
    // Revalidating the same scope keeps the key, so drafts survive.
    expect(keyAgain).toBe(keyA);
  });

  it("reads and renders event A: its token, its year and its name reach the form", async () => {
    // Act
    render(await ProfilePage());

    // Assert
    expect(h.mockGetScope).toHaveBeenCalledWith(ACTOR, "read_member_event", h.memberOptions);
    expect(h.mockLoadProfileForScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1" }, EVENT_A);
    expect(h.mockGetAdminTeamNames).toHaveBeenCalledWith("org-1", { kind: "event", eventId: "event-a" }, ["member-1"]);
    expect(lastFormProps()).toMatchObject({
      scopeToken: "event-a",
      year: 2026,
      eventName: "Main Burn",
      member: { id: "member-1" },
    });
  });

  it("uses the annual scope's year, not the clock, and passes no event name", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-06-01T12:00:00Z"));
    const annual = { kind: "annual", year: 2026 };
    h.mockGetScope.mockResolvedValue(annual);

    // Act
    render(await ProfilePage());

    // Assert
    expect(h.mockLoadProfileForScope).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1" }, annual);
    expect(h.mockGetAdminTeamNames).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 }, ["member-1"]);
    const props = lastFormProps();
    expect(props).toMatchObject({ scopeToken: "annual:2026", year: 2026 });
    expect(props.eventName).toBeUndefined();
    expect(JSON.stringify(h.mockGetAdminTeamNames.mock.calls)).not.toContain("2031");
  });

  it("keeps the header and photo card but shows the event picker instead of the form when the year has several events", async () => {
    // Arrange
    h.mockGetScope.mockResolvedValue({ kind: "event_required", year: 2026, candidates: [] });

    // Act
    render(await ProfilePage());

    // Assert
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Edit Profile");
    expect(screen.getByText("photo-upload")).toBeTruthy();
    expect(screen.getByText("unavailable:event_required:/member/profile")).toBeTruthy();
    expect(screen.queryByText("profile-form")).toBeNull();
    expectNoScopedReads();
  });

  it("keeps the header and photo card but shows the setup notice instead of the form when the camp has no year", async () => {
    // Arrange
    h.mockGetScope.mockResolvedValue({ kind: "year_required", reason: "no_active_year" });

    // Act
    render(await ProfilePage());

    // Assert
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Edit Profile");
    expect(screen.getByText("photo-upload")).toBeTruthy();
    expect(screen.getByText("unavailable:year_required:/member/profile")).toBeTruthy();
    expectNoScopedReads();
  });

  it("hands an unknown event to the fallback (which 404s) and reads no scope data", async () => {
    // Arrange
    h.mockGetScope.mockResolvedValue({ kind: "event_not_found" });

    // Act
    render(await ProfilePage());

    // Assert
    expect(screen.getByText("unavailable:event_not_found:/member/profile")).toBeTruthy();
    expectNoScopedReads();
  });

  it("redirects to login when the member has no profile in the scope", async () => {
    // Arrange
    h.mockLoadProfileForScope.mockResolvedValue(null);

    // Act + Assert
    await expect(ProfilePage()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(h.mockRedirect).toHaveBeenCalledWith("/login");
    expect(h.formProps).toHaveLength(0);
  });
});
