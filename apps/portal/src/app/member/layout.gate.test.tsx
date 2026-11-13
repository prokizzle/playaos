// @vitest-environment jsdom
import type { ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../test/server-component";

const {
  mockRequireOrgContext,
  mockGetActiveYear,
  mockLoadMemberContext,
  mockGetFeatureAccess,
  mockListMemberEvents,
  mockGetMemberRequestEventScope,
  mockReadUrlEventSelectionValue,
  mockGetScopedEventFeatures,
  mockIsPathAllowed,
  mockYearHasJoinableEvent,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockLoadMemberContext: vi.fn(),
  mockGetFeatureAccess: vi.fn(),
  mockListMemberEvents: vi.fn(),
  mockGetMemberRequestEventScope: vi.fn(),
  mockReadUrlEventSelectionValue: vi.fn(),
  mockGetScopedEventFeatures: vi.fn(),
  mockIsPathAllowed: vi.fn(() => true),
  mockYearHasJoinableEvent: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-pathname": "/member/dashboard", "x-playaos-event-id": "event-1" })),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: vi.fn(),
  usePathname: () => "/member/dashboard",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a>,
}));

vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/db/queries", () => ({ listMemberEvents: mockListMemberEvents }));
vi.mock("@/lib/request-event-context", () => ({
  MEMBER_EVENT_OPTIONS: { allowEvent: (event: { status: string }) => event.status === "published" },
  readUrlEventSelectionValue: mockReadUrlEventSelectionValue,
}));
vi.mock("@/lib/request-event-scope", () => ({
  getMemberRequestEventScope: mockGetMemberRequestEventScope,
  yearHasJoinableEvent: mockYearHasJoinableEvent,
}));
vi.mock("@/lib/remember-event-selection", () => ({ rememberEventSelection: vi.fn() }));
vi.mock("@/components/remember-event-selection", () => ({
  RememberEventSelection: ({ value }: { value: string }) => <div>REMEMBER:[{value}]</div>,
}));
// Capability-filtered nav: every feature on, so the gates under test are unaffected.
vi.mock("@/lib/event-features", async () => {
  const { ORG_FEATURES } = await import("@playa-os/casl/abilities");
  mockGetScopedEventFeatures.mockResolvedValue(Object.fromEntries(ORG_FEATURES.map((f) => [f, true])));
  return { getScopedEventFeatures: mockGetScopedEventFeatures };
});
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mockGetActiveYear }));
// The layout resolves group leadership for the leader-only "My Group" nav item (PLA-970).
// member-groups pulls in dbAdmin at module load, so it must be mocked like the other queries.
vi.mock("@playa-os/portal-data/queries/member-groups", () => ({ getLeadGroup: () => Promise.resolve(null) }));
// Same reason as above: the layout now also resolves managed-group membership for the
// nav (PLA-976), and this module pulls in dbAdmin at load.
vi.mock("@playa-os/portal-data/queries/member-groups-lifecycle", () => ({
  getMemberGroupMembership: () => Promise.resolve(null),
}));
// The layout reads the notification unread count for the nav badge (PLA-984).
vi.mock("@playa-os/portal-data/notifications/inbox", () => ({
  countUnreadNotificationsForNav: () => Promise.resolve(0),
}));
vi.mock("@playa-os/portal-data/settings/member-features", () => ({ isPathAllowed: mockIsPathAllowed }));
vi.mock("@playa-os/portal-data/settings/member-features-store", () => ({
  getMemberFeatureAccess: mockGetFeatureAccess,
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/portal-ui/ui/toast", () => ({
  ToastProvider: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children,
  Card: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MemberShellLayout: ({ children }: { children?: ReactNode }) => <div data-shell="member">{children}</div>,
}));
vi.mock("@/components/gate-shell-layout", () => ({
  GateShellLayout: ({ children }: { children?: ReactNode }) => <div data-shell="gate">{children}</div>,
}));
vi.mock("@/components/member-nav", () => ({ MemberNav: () => null }));
vi.mock("@/components/member-event-picker", () => ({ MemberEventPicker: () => null }));
vi.mock("@/components/notification-toast-listener", () => ({ NotificationToastListener: () => null }));
vi.mock("@/components/user-menu", () => ({ UserMenu: () => null }));
vi.mock("@/lib/auth/no-access", () => ({ redirectMissingProfileToNoAccess: vi.fn() }));
vi.mock("@/lib/branding/site-images", () => ({ getLogoProps: () => ({ src: "/logo.png", alt: "logo" }) }));
vi.mock("@/lib/gravatar", () => ({ getGravatarUrl: () => "https://gravatar/x" }));
vi.mock("./documents/actions", () => ({ signDocument: vi.fn() }));
vi.mock("./member-providers", () => ({ MemberProviders: ({ children }: { children?: ReactNode }) => children }));
vi.mock("./onboarding/actions", () => ({
  completeEventRequirement: vi.fn(),
  createRvShelterAndMarkWizardDone: vi.fn(),
  createShelterAndMarkWizardDone: vi.fn(),
  markShelterWizardDone: vi.fn(),
  requestShelterJoin: vi.fn(),
  setAttendanceResponse: vi.fn(),
  setPasswordAndMarkDone: vi.fn(),
  skipPasswordGate: vi.fn(),
  updateQuestionnaire: vi.fn(),
  updateRequiredFields: vi.fn(),
}));
vi.mock("./onboarding/attendance-gate", () => ({ AttendanceGate: () => <div>ATTENDANCE_GATE</div> }));
vi.mock("./onboarding/document-signing-gate", () => ({ DocumentSigningGate: () => <div>DOC_GATE</div> }));
vi.mock("./onboarding/event-requirements-gate", () => ({
  EventRequirementsGate: () => <div>EVENT_REQUIREMENTS_GATE</div>,
}));
vi.mock("./onboarding/password-gate", () => ({ PasswordGate: () => <div>PASSWORD_GATE</div> }));
vi.mock("./onboarding/profile-gate", () => ({ ProfileGate: () => <div>PROFILE_GATE</div> }));
vi.mock("./onboarding/questionnaire-gate", () => ({ QuestionnaireGate: () => <div>QUESTIONNAIRE_GATE</div> }));
vi.mock("./onboarding/shelter-wizard", () => ({ ShelterWizard: () => <div>SHELTER_WIZARD</div> }));
// loadMemberContext + isNotAttending: mock the loader; isNotAttending stays real.
vi.mock("./load-member-context", () => ({ loadMemberContext: mockLoadMemberContext }));

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import MemberLayout from "./layout";

const INCOMPLETE_PROFILE = {
  role: "member",
  name: "A",
  email: "a@x.com",
  firstName: null,
  lastName: null,
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  dietaryRestrictions: null,
  tshirtSize: null,
  customFields: {},
};

const SELECTED_EVENT = { id: "event-1", name: "Sample Event", status: "published" };
const EVENT_SCOPE = { kind: "event", event: SELECTED_EVENT, year: 2026 };
const SEVERAL_EVENTS_SCOPE = {
  kind: "event_required",
  year: 2026,
  candidates: [{ id: "event-1", name: "Sample Event", slug: "sample", startDate: "2026-08-30", endDate: null }],
};

const COMPLETE_PROFILE = {
  ...INCOMPLETE_PROFILE,
  firstName: "A",
  lastName: "B",
  phone: "555-0100",
  emergencyContactName: "E",
  emergencyContactPhone: "555-0101",
  dietaryRestrictions: ["none"],
  tshirtSize: "M",
};

function ctx(attendanceResponse: string) {
  return {
    profile: INCOMPLETE_PROFILE,
    eventReadiness: {
      participation: { attendanceResponse },
      campDetails: { shelterWizardDone: false, transportMode: null },
      campLogisticsEnabled: false,
      requirements: [],
      hasConfirmedShelter: false,
    },
    org: { name: "Camp", logoUrl: null, heroUrl: null },
    unsignedDocs: [],
    questionnaireDefinitions: [],
    errors: { profile: null, eventReadiness: null, org: null, questionnaire: null },
  };
}

function completeCtx(questionnaireDefinitions: object[], customFields: Record<string, unknown>) {
  return {
    profile: { ...COMPLETE_PROFILE, customFields },
    eventReadiness: {
      participation: { attendanceResponse: "attending" },
      campDetails: { shelterWizardDone: true, transportMode: "personal_vehicle" },
      campLogisticsEnabled: false,
      requirements: [],
      hasConfirmedShelter: true,
    },
    org: { name: "Camp", logoUrl: null, heroUrl: null },
    unsignedDocs: [],
    questionnaireDefinitions,
    errors: { profile: null, eventReadiness: null, org: null, questionnaire: null },
  };
}

describe("MemberLayout not-attending gate skip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({ profileId: "user-1", orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockGetFeatureAccess.mockResolvedValue({});
    mockListMemberEvents.mockResolvedValue([{ id: "event-1", name: "Sample Event" }]);
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue(null);
  });

  it("shows the profile gate for an attending member with an incomplete profile", async () => {
    mockLoadMemberContext.mockResolvedValue(ctx("attending"));

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("PROFILE_GATE");
    expect(view.container.textContent).not.toContain("CHILDREN");
  });

  it.each(["/member/events", "/member/events/event-2"])(
    "renders %s instead of an onboarding gate so volunteers can register and cancel",
    async (pathname) => {
      vi.mocked(headers).mockResolvedValueOnce(
        new Headers({ "x-pathname": pathname, "x-playaos-event-id": "event-1" }),
      );
      mockLoadMemberContext.mockResolvedValue(ctx("attending"));

      const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

      expect(view.container.textContent).toContain("CHILDREN");
      expect(view.container.textContent).not.toContain("PROFILE_GATE");
    },
  );

  it("still gates a path that only shares the /member/events prefix", async () => {
    vi.mocked(headers).mockResolvedValueOnce(
      new Headers({ "x-pathname": "/member/eventsx", "x-playaos-event-id": "event-1" }),
    );
    mockLoadMemberContext.mockResolvedValue(ctx("attending"));

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("PROFILE_GATE");
  });

  it("renders the portal (no camp-prep gate) for a not-attending member even if their profile is incomplete", async () => {
    mockLoadMemberContext.mockResolvedValue(ctx("not_attending"));

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("PROFILE_GATE");
  });

  it("does not upsert a camp year when event readiness is unavailable", async () => {
    mockLoadMemberContext.mockResolvedValue({
      ...ctx("attending"),
      eventReadiness: null,
      errors: { profile: null, eventReadiness: new Error("read failed"), org: null, questionnaire: null },
    });

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("Refresh the page to try again.");
    expect(view.container.textContent).not.toContain("CHILDREN");
  });

  it("shows the questionnaire gate when a required answer is missing", async () => {
    mockLoadMemberContext.mockResolvedValue(
      completeCtx([{ key: "ticket", label: "Ticket", type: "text", required: true }], {}),
    );

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("QUESTIONNAIRE_GATE");
    expect(view.container.textContent).not.toContain("CHILDREN");
  });

  it.each([
    ["a pending participation", { status: "pending" }, "member"],
    ["an applicant", { status: "confirmed" }, "applicant"],
  ])("does not gate %s on event requirements", async (_label, participation, role) => {
    const base = completeCtx([], {});
    mockLoadMemberContext.mockResolvedValue({
      ...base,
      profile: { ...base.profile, role },
      eventReadiness: {
        ...base.eventReadiness,
        participation: { ...base.eventReadiness.participation, ...participation },
        requirements: [{ id: "r1", completionMode: "self_attest", completed: false }],
      },
    });

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).not.toContain("EVENT_REQUIREMENTS_GATE");
  });

  it("gates a confirmed attending member on an incomplete self-attested requirement", async () => {
    const base = completeCtx([], {});
    mockLoadMemberContext.mockResolvedValue({
      ...base,
      eventReadiness: {
        ...base.eventReadiness,
        participation: { ...base.eventReadiness.participation, status: "confirmed" },
        requirements: [{ id: "r1", completionMode: "self_attest", completed: false }],
      },
    });

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("EVENT_REQUIREMENTS_GATE");
  });

  it("renders the portal when the questionnaire is complete", async () => {
    mockLoadMemberContext.mockResolvedValue(
      completeCtx([{ key: "ticket", label: "Ticket", type: "text", required: true }], { ticket: "secured" }),
    );

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("QUESTIONNAIRE_GATE");
  });

  it("does not require a hidden conditional question", async () => {
    mockLoadMemberContext.mockResolvedValue(
      completeCtx(
        [
          { key: "shelter", label: "Shelter", type: "text", required: true },
          {
            key: "rv",
            label: "RV details",
            type: "text",
            required: true,
            visibleWhen: { key: "shelter", equals: "rv" },
          },
        ],
        { shelter: "tent" },
      ),
    );

    const view = await renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

    expect(view.container.textContent).toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("QUESTIONNAIRE_GATE");
  });
});

/** An annual (event-less) load: no event readiness, as loadMemberContext returns without an event. */
function annualCtx(profile: Record<string, unknown>) {
  return { ...completeCtx([], {}), profile, eventReadiness: null };
}

describe("MemberLayout request scope (playa-0i3qp.11.124)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({ profileId: "user-1", orgId: "org-1", role: "member" });
    mockGetFeatureAccess.mockResolvedValue({});
    mockListMemberEvents.mockResolvedValue([{ id: "event-1", name: "Sample Event" }]);
    mockReadUrlEventSelectionValue.mockResolvedValue(null);
  });

  const render = () => renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }));

  it.each([
    ["shirt size", { tshirtSize: null }],
    ["dietary restrictions", { dietaryRestrictions: null }],
  ])("runs the annual profile gate for a missing %s under an explicit configured year", async (_label, missing) => {
    mockGetMemberRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockReadUrlEventSelectionValue.mockResolvedValue("year:2026");
    mockLoadMemberContext.mockResolvedValue(annualCtx({ ...COMPLETE_PROFILE, ...missing }));

    const view = await render();

    expect(view.container.textContent).toContain("PROFILE_GATE");
    expect(view.container.textContent).not.toContain("CHILDREN");
    // The gate shell rendered ready under the link, so the year is remembered there too.
    expect(view.container.textContent).toContain("REMEMBER:[year:2026]");
    expect(mockLoadMemberContext).toHaveBeenCalledWith("user-1", "org-1", undefined);
  });

  it("opens a configured year's single event and still runs its attendance gate", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue("year:2026");
    mockLoadMemberContext.mockResolvedValue({
      ...completeCtx([], {}),
      eventReadiness: { ...completeCtx([], {}).eventReadiness, participation: { attendanceResponse: null } },
    });

    const view = await render();

    expect(view.container.textContent).toContain("ATTENDANCE_GATE");
    expect(view.container.textContent).not.toContain("Select an event above");
    expect(mockLoadMemberContext).toHaveBeenCalledWith("user-1", "org-1", "event-1");
  });

  it("asks for a choice, remembering nothing, when the year has several events", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue(SEVERAL_EVENTS_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue("year:2026");
    mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

    const view = await render();

    expect(view.container.textContent).toContain("Select an event above to continue");
    expect(view.container.textContent).not.toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("REMEMBER");
  });

  // The configured year has events, but none this member may use (prod: past members not yet
  // registered for the year's single event). The portal renders as for an annual year, not blocked.
  describe("a year with no event for this member (zero candidates)", () => {
    const NO_EVENT_SCOPE = { kind: "event_required", year: 2026, candidates: [] };

    it("renders the annual view with a non-blocking sign-up notice when the year has a joinable event", async () => {
      mockGetMemberRequestEventScope.mockResolvedValue(NO_EVENT_SCOPE);
      mockYearHasJoinableEvent.mockResolvedValue(true);
      mockListMemberEvents.mockResolvedValue([]);
      mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

      const view = await render();

      expect(view.container.textContent).toContain("CHILDREN");
      expect(view.container.textContent).toContain("You are not signed up for an event this year yet.");
      expect(view.container.querySelector('a[href="/member/events"]')).not.toBeNull();
      expect(view.container.textContent).not.toContain("Select an event above");
      expect(view.container.querySelector('[data-shell="gate"]')).toBeNull();
      expect(mockYearHasJoinableEvent).toHaveBeenCalledWith("org-1", 2026);
      // Annual reads, as today: no event readiness and the org's own nav features.
      expect(mockLoadMemberContext).toHaveBeenCalledWith("user-1", "org-1", undefined);
      expect(mockGetScopedEventFeatures).toHaveBeenCalledWith("org-1", null);
    });

    it("renders the annual view without a sign-up notice when the year's only event is draft, archived or another year's", async () => {
      mockGetMemberRequestEventScope.mockResolvedValue(NO_EVENT_SCOPE);
      mockYearHasJoinableEvent.mockResolvedValue(false);
      mockListMemberEvents.mockResolvedValue([]);
      mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

      const view = await render();

      expect(view.container.textContent).toContain("CHILDREN");
      expect(view.container.textContent).not.toContain("not signed up");
      expect(view.container.querySelector('a[href="/member/events"]')).toBeNull();
      expect(view.container.textContent).not.toContain("Select an event above");
    });

    it("keeps the annual profile gate a member had before", async () => {
      mockGetMemberRequestEventScope.mockResolvedValue(NO_EVENT_SCOPE);
      mockYearHasJoinableEvent.mockResolvedValue(true);
      mockLoadMemberContext.mockResolvedValue(annualCtx(INCOMPLETE_PROFILE));

      const view = await render();

      expect(view.container.textContent).toContain("PROFILE_GATE");
      expect(view.container.textContent).not.toContain("CHILDREN");
      expect(view.container.textContent).toContain("You are not signed up for an event this year yet.");
    });

    it("shows an applicant no sign-up notice", async () => {
      mockGetMemberRequestEventScope.mockResolvedValue(NO_EVENT_SCOPE);
      mockLoadMemberContext.mockResolvedValue(annualCtx({ ...COMPLETE_PROFILE, role: "applicant" }));

      const view = await render();

      expect(view.container.textContent).not.toContain("not signed up");
      expect(mockYearHasJoinableEvent).not.toHaveBeenCalled();
    });

    it("does not block a member whose own events are from other years", async () => {
      mockGetMemberRequestEventScope.mockResolvedValue(NO_EVENT_SCOPE);
      mockYearHasJoinableEvent.mockResolvedValue(true);
      mockListMemberEvents.mockResolvedValue([{ id: "event-2025", name: "Last Year" }]);
      mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

      const view = await render();

      expect(view.container.textContent).toContain("CHILDREN");
      expect(view.container.textContent).not.toContain("Select an event above");
    });
  });

  it("loads the nav's features for the event the scope resolved, not the raw selection (Copilot r4558693453)", async () => {
    // A year link: the raw selection names no event, the scope resolved the year's single event.
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue("year:2026");
    mockLoadMemberContext.mockResolvedValue(completeCtx([], {}));

    await render();

    expect(mockGetScopedEventFeatures).toHaveBeenCalledWith("org-1", "event-1");
  });

  it("loads the org's own features on the annual path", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
    mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

    await render();

    expect(mockGetScopedEventFeatures).toHaveBeenCalledWith("org-1", null);
  });

  it("clears the remembered selection on an explicit clear even when the year asks for a choice", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue(SEVERAL_EVENTS_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue("");
    mockLoadMemberContext.mockResolvedValue(annualCtx(COMPLETE_PROFILE));

    const view = await render();

    expect(view.container.textContent).toContain("Select an event above to continue");
    expect(view.container.textContent).toContain("REMEMBER:[]");
  });

  it("shows the year notice with no page content, gates or remembering for a link to another year", async () => {
    vi.mocked(headers).mockResolvedValueOnce(new Headers({ "x-pathname": "/member/bike-interest" }));
    mockGetMemberRequestEventScope.mockResolvedValue({ kind: "year_not_current", year: 2025, configuredYear: 2026 });
    mockReadUrlEventSelectionValue.mockResolvedValue("year:2025");
    mockLoadMemberContext.mockResolvedValue(annualCtx(INCOMPLETE_PROFILE));

    const view = await render();

    expect(view.container.textContent).toContain("This link is for 2025. Your camp is on 2026.");
    expect(view.container.querySelector("a")?.getAttribute("href")).toBe("/member/bike-interest?year=2026");
    expect(view.container.textContent).not.toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("PROFILE_GATE");
    expect(view.container.textContent).not.toContain("REMEMBER");
    expect(view.container.querySelector('[data-shell="gate"]')).not.toBeNull();
  });

  it("404s a rejected URL event before anything is remembered", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue({ kind: "event_not_found" });
    mockReadUrlEventSelectionValue.mockResolvedValue("00000000-0000-4000-8000-000000000099");

    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadMemberContext).not.toHaveBeenCalled();
  });

  it.each([
    ["a URL event", "event-1", "REMEMBER:[event-1]"],
    ["an explicit clear", "", "REMEMBER:[]"],
  ])("remembers %s once the portal rendered ready", async (_label, value, marker) => {
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue(value);
    mockLoadMemberContext.mockResolvedValue(completeCtx([], {}));

    const view = await render();

    expect(view.container.textContent).toContain("CHILDREN");
    expect(view.container.textContent).toContain(marker);
  });

  it("remembers nothing for a request that used the cookie or no selection", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockLoadMemberContext.mockResolvedValue(completeCtx([], {}));

    const view = await render();

    expect(view.container.textContent).toContain("CHILDREN");
    expect(view.container.textContent).not.toContain("REMEMBER");
  });

  it("remembers nothing when the selected event's readiness could not load", async () => {
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockReadUrlEventSelectionValue.mockResolvedValue("event-1");
    mockLoadMemberContext.mockResolvedValue({
      ...ctx("attending"),
      eventReadiness: null,
      errors: { profile: null, eventReadiness: new Error("read failed"), org: null, questionnaire: null },
    });

    const view = await render();

    expect(view.container.textContent).toContain("Refresh the page to try again.");
    expect(view.container.textContent).not.toContain("REMEMBER");
  });
});

describe("MemberLayout disabled-feature redirect keeps the URL selection (Copilot r4558852227)", () => {
  const EVENT_B = "00000000-0000-4000-8000-0000000000b2";

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue({ profileId: "user-1", orgId: "org-1", role: "member" });
    mockGetFeatureAccess.mockResolvedValue({});
    mockListMemberEvents.mockResolvedValue([{ id: "event-1", name: "Sample Event" }]);
    mockReadUrlEventSelectionValue.mockResolvedValue(null);
    mockGetMemberRequestEventScope.mockResolvedValue(EVENT_SCOPE);
    mockLoadMemberContext.mockResolvedValue(completeCtx([], {}));
    mockIsPathAllowed.mockReturnValue(false);
  });

  // The headers portal middleware forwards for /member/packing with each query.
  it.each([
    ["an explicit clear (?year=)", { "x-playaos-event-context-source": "url" }, "/member/dashboard?eventId="],
    [
      "another event (?eventId=B)",
      { "x-playaos-event-id": EVENT_B, "x-playaos-event-context-source": "url" },
      `/member/dashboard?eventId=${EVENT_B}`,
    ],
    [
      "a year (?year=2026)",
      { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" },
      "/member/dashboard?year=2026",
    ],
    [
      "a remembered event (no query)",
      { "x-playaos-event-id": EVENT_B, "x-playaos-event-context-source": "preference" },
      "/member/dashboard",
    ],
  ])("sends packing with %s to the dashboard", async (_label, forwarded, target) => {
    vi.mocked(headers).mockResolvedValue(new Headers({ "x-pathname": "/member/packing", ...forwarded }));
    vi.mocked(redirect).mockImplementationOnce((url: string) => {
      throw new Error(`REDIRECT:${url}`);
    });

    await expect(renderServerComponent(MemberLayout({ children: <div>CHILDREN</div> }))).rejects.toThrow(
      `REDIRECT:${target}`,
    );
    expect(mockIsPathAllowed).toHaveBeenCalledWith({}, "/member/packing");
  });

  afterEach(() => {
    mockIsPathAllowed.mockReturnValue(true);
    vi.mocked(headers).mockImplementation(
      async () => new Headers({ "x-pathname": "/member/dashboard", "x-playaos-event-id": "event-1" }),
    );
  });
});
