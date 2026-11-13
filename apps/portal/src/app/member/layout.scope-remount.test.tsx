// @vitest-environment jsdom
import type { ReactNode } from "react";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  // The real gates render this Button: a plain button keeps their submit and click paths.
  Button: ({
    children,
    loading: _loading,
    loadingLabel: _loadingLabel,
    variant: _variant,
    size: _size,
    asChild: _asChild,
    ...props
  }: Record<string, unknown> & { children?: ReactNode }) => <button {...props}>{children}</button>,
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
vi.mock("./onboarding/event-requirements-gate", () => ({
  EventRequirementsGate: () => <div>EVENT_REQUIREMENTS_GATE</div>,
}));
vi.mock("./onboarding/password-gate", () => ({ PasswordGate: () => <div>PASSWORD_GATE</div> }));
vi.mock("./onboarding/questionnaire-gate", () => ({ QuestionnaireGate: () => <div>QUESTIONNAIRE_GATE</div> }));
// The signature dialog is not under test: one click signs the document it was opened for.
vi.mock("@/components/documents/sign-document-dialog", () => ({
  SignDocumentDialog: ({
    document,
    actions,
  }: {
    document: { id: string };
    actions: { sign: (id: string, data: string) => Promise<unknown> };
  }) => (
    <button type="button" onClick={() => void actions.sign(document.id, "signature")}>
      Confirm signature
    </button>
  ),
}));
// loadMemberContext + isNotAttending: mock the loader; isNotAttending stays real.
vi.mock("./load-member-context", () => ({ loadMemberContext: mockLoadMemberContext }));

import { signDocument } from "./documents/actions";
import MemberLayout from "./layout";
import { createShelterAndMarkWizardDone, updateRequiredFields } from "./onboarding/actions";

// playa-0i3qp.11.136: the gate area is keyed on the rendered event. A gate's local state (typed
// values, documents signed in this visit) and the shelter wizard's store belong to one event: after
// the scope changes, the next event's gate starts fresh and its action is bound to that event.
const EVENT_A = { id: "event-a", name: "Event A", status: "published" };
const EVENT_B = { id: "event-b", name: "Event B", status: "published" };

const PROFILE = {
  role: "member",
  name: "Pat Doe",
  email: "pat@x.com",
  firstName: "Pat",
  lastName: "Doe",
  phone: null,
  emergencyContactName: "E",
  emergencyContactPhone: "555-0101",
  dietaryRestrictions: ["none"],
  tshirtSize: "M",
  customFields: {},
};
const COMPLETE_PROFILE = { ...PROFILE, phone: "555-0100" };
const WAIVER = { id: "doc-waiver", name: "Camp waiver", description: null };

function context({
  profile = PROFILE,
  unsignedDocs = [] as object[],
  wizard = false,
}: {
  profile?: object;
  unsignedDocs?: object[];
  wizard?: boolean;
} = {}) {
  return {
    profile,
    eventReadiness: {
      participation: { attendanceResponse: "attending", status: "confirmed" },
      campDetails: { shelterWizardDone: !wizard, transportMode: "personal_vehicle" },
      campLogisticsEnabled: wizard,
      requirements: [],
      hasConfirmedShelter: false,
    },
    org: { name: "Camp", logoUrl: null, heroUrl: null },
    unsignedDocs,
    questionnaireDefinitions: [],
    errors: { profile: null, eventReadiness: null, org: null, questionnaire: null },
  };
}

/** Resolve the layout for one event, as the RSC runtime does on each navigation. */
async function layoutFor(event: typeof EVENT_A, memberContext: ReturnType<typeof context>) {
  mockGetMemberRequestEventScope.mockResolvedValue({ kind: "event", event, year: 2026 });
  mockLoadMemberContext.mockResolvedValue(memberContext);
  return MemberLayout({ children: <div>CHILDREN</div> });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireOrgContext.mockResolvedValue({ profileId: "user-1", orgId: "org-1" });
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockGetFeatureAccess.mockResolvedValue({});
  mockListMemberEvents.mockResolvedValue([EVENT_A, EVENT_B]);
  mockReadUrlEventSelectionValue.mockResolvedValue(null);
  vi.mocked(updateRequiredFields).mockResolvedValue({ success: true, data: undefined });
  vi.mocked(signDocument).mockResolvedValue({ success: true, data: undefined });
  vi.mocked(createShelterAndMarkWizardDone).mockResolvedValue({ success: true, data: undefined });
});

afterEach(cleanup);

describe("MemberLayout remounts its gates when the rendered event changes", () => {
  it("ProfileGate: B starts from B's profile, and B's save is bound to B without A's typed value", async () => {
    const view = render(await layoutFor(EVENT_A, context()));
    fireEvent.change(screen.getByLabelText(/phone/i), { target: { value: "555-AAAA" } });

    view.rerender(await layoutFor(EVENT_B, context()));

    const phone = screen.getByLabelText(/phone/i) as HTMLInputElement;
    expect(phone.value).toBe("");
    fireEvent.change(phone, { target: { value: "555-BBBB" } });
    fireEvent.submit(phone.closest("form") as HTMLFormElement);

    await waitFor(() => expect(updateRequiredFields).toHaveBeenCalledOnce());
    const [eventId, fields] = vi.mocked(updateRequiredFields).mock.calls[0] as unknown as [string, { phone: string }];
    expect(eventId).toBe(EVENT_B.id);
    expect(fields.phone).toBe("555-BBBB");
    expect(JSON.stringify(vi.mocked(updateRequiredFields).mock.calls)).not.toContain("555-AAAA");
  });

  it("DocumentSigningGate: a document signed under A is not shown as signed under B", async () => {
    const docs = [WAIVER, { id: "doc-photo", name: "Photo release", description: null }];
    const view = render(await layoutFor(EVENT_A, context({ profile: COMPLETE_PROFILE, unsignedDocs: docs })));
    fireEvent.click(screen.getAllByRole("button", { name: "Sign" })[0] as HTMLElement);
    fireEvent.click(screen.getByRole("button", { name: "Confirm signature" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Sign" })).toHaveLength(1));
    expect(signDocument).toHaveBeenCalledWith(EVENT_A.id, WAIVER.id, "signature");

    view.rerender(await layoutFor(EVENT_B, context({ profile: COMPLETE_PROFILE, unsignedDocs: docs })));

    // B still needs both documents: A's signature in this visit says nothing about B's.
    expect(screen.getAllByRole("button", { name: "Sign" })).toHaveLength(2);
  });

  it("ShelterWizard: B's wizard starts at the first step with an empty form, not A's store", async () => {
    const view = render(await layoutFor(EVENT_A, context({ profile: COMPLETE_PROFILE, wizard: true })));
    fireEvent.click(screen.getByRole("button", { name: /bringing my own tent or shelter/i }));
    fireEvent.change(screen.getByPlaceholderText("e.g. Camp Cozy Corner"), { target: { value: "Event A tent" } });

    view.rerender(await layoutFor(EVENT_B, context({ profile: COMPLETE_PROFILE, wizard: true })));

    expect(screen.queryByPlaceholderText("e.g. Camp Cozy Corner")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /bringing my own tent or shelter/i }));
    expect((screen.getByPlaceholderText("e.g. Camp Cozy Corner") as HTMLInputElement).value).toBe("");
    expect(screen.queryByDisplayValue("Event A tent")).toBeNull();
  });
});
