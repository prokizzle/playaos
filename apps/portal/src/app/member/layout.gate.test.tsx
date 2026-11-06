// @vitest-environment jsdom
import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../test/server-component";

const {
  mockRequireOrgContext,
  mockGetActiveYear,
  mockLoadMemberContext,
  mockGetFeatureAccess,
  mockUpsertCampYear,
  mockListMemberEvents,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockLoadMemberContext: vi.fn(),
  mockGetFeatureAccess: vi.fn(),
  mockUpsertCampYear: vi.fn(),
  mockListMemberEvents: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "x-pathname": "/member/dashboard", "x-playaos-event-id": "event-1" })),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  usePathname: () => "/member/dashboard",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/link", () => ({ default: ({ children }: { children?: ReactNode }) => children }));

vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mockRequireOrgContext }));
vi.mock("@playa-os/db/queries", () => ({ listMemberEvents: mockListMemberEvents }));
vi.mock("@/lib/request-event-context", () => ({
  getRequestEventContext: vi.fn().mockResolvedValue({ id: "event-1", name: "Sample Event", status: "published" }),
  MEMBER_EVENT_OPTIONS: { allowEvent: (event: { status: string }) => event.status === "published" },
}));
// Capability-filtered nav: every feature on, so the gates under test are unaffected.
vi.mock("@/lib/event-features", async () => {
  const { ORG_FEATURES } = await import("@playa-os/casl/abilities");
  return { getRequestEventFeatures: vi.fn().mockResolvedValue(Object.fromEntries(ORG_FEATURES.map((f) => [f, true]))) };
});
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ upsertCampYear: mockUpsertCampYear }));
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
vi.mock("@playa-os/portal-data/settings/member-features", () => ({ isPathAllowed: () => true }));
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
vi.mock("@playa-os/db/queries", () => ({ listMemberEvents: vi.fn().mockResolvedValue([]) }));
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

    expect(mockUpsertCampYear).not.toHaveBeenCalled();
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
