import { ApiClientError, type EventSummary, type MemberBootstrap } from "@playaos/api-client";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "@/test/server-component";

import type { MemberContext, UnsignedDocument } from "./load-member-context";

// ── Hoisted mocks ───────────────────────────────────────────────────────────

const {
  mockBackend,
  mockRedirect,
  mockNotFound,
  mockLogError,
  mockLoadMemberContext,
  mockListPublishedEvents,
  mockGetEventSelection,
  mockGetMemberToken,
  mockRememberEventSelection,
  mockForgetEventSelection,
} = vi.hoisted(() => ({
  mockRememberEventSelection: vi.fn(),
  mockForgetEventSelection: vi.fn(),
  mockBackend: vi.fn(),
  mockNotFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockListPublishedEvents: vi.fn(),
  mockGetEventSelection: vi.fn(),
  mockRedirect: vi.fn((_url: string): never => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockLogError: vi.fn(),
  mockLoadMemberContext: vi.fn(),
  mockGetMemberToken: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: (url: string) => mockRedirect(url), notFound: () => mockNotFound() }));
vi.mock("@/lib/errors/logger", () => ({ logError: (...args: unknown[]) => mockLogError(...args) }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: () => mockGetMemberToken() }));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({
    memberPortal: {
      getContext: (scope?: { eventId: string }) => mockLoadMemberContext(scope),
      listPublishedEvents: () => mockListPublishedEvents(),
    },
  }),
}));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: () => mockGetEventSelection() }));
vi.mock("@/lib/playaos/remember-event-selection", () => ({
  rememberEventSelection: mockRememberEventSelection,
  forgetEventSelection: mockForgetEventSelection,
}));

vi.mock("@/lib/playaos/env", () => ({
  getPlayaosPortalUrl: () => "https://wafflecamp.playaos.app/member/settings/account",
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => mockBackend() }));
vi.mock("./onboarding/playaos-onboarding", () => ({
  PlayaosOnboarding: ({
    snapshot,
    header,
    readyContent,
  }: {
    snapshot: MemberBootstrap;
    header: React.ReactNode;
    readyContent?: React.ReactNode;
  }) => (
    <div data-testid="shared-experience">
      {readyContent ?? (
        <div data-testid="shared-gates">
          {snapshot.gates.nextGate}
          {header}
          <ShellPinnedLink />
        </div>
      )}
    </div>
  ),
}));

// Stub child components and onboarding actions — they have heavy dependency graphs
// that would each pull in supabase, sentry, etc. The render tests only need to verify
// which gate component the layout selects, not the gate's internals.
vi.mock("./onboarding/attendance-gate", () => ({
  AttendanceGate: ({ memberName }: { memberName: string }) => (
    <div data-testid="attendance-gate">attendance-gate:{memberName}</div>
  ),
}));
vi.mock("./onboarding/document-signing-gate", () => ({
  DocumentSigningGate: ({ documents }: { documents: UnsignedDocument[] }) => (
    <div data-testid="document-signing-gate">docs:{documents.length}</div>
  ),
}));
vi.mock("./onboarding/password-gate", () => ({
  PasswordGate: () => <div data-testid="password-gate" />,
}));
vi.mock("./onboarding/profile-gate", () => ({
  ProfileGate: () => <div data-testid="profile-gate" />,
}));
vi.mock("./onboarding/shelter-wizard", () => ({
  ShelterWizard: () => <div data-testid="shelter-wizard" />,
}));
vi.mock("./onboarding/actions", () => ({
  createRvShelterAndMarkWizardDone: vi.fn(),
  createShelterAndMarkWizardDone: vi.fn(),
  getPendingPayerRequests: vi.fn(),
  markShelterWizardDone: vi.fn(),
  requestJoinShelter: vi.fn(),
  requestPayerShelter: vi.fn(),
  resolvePendingPayerRequests: vi.fn(),
  searchMembers: vi.fn(),
  searchShelters: vi.fn(),
  setAttendanceResponse: vi.fn(),
  setPasswordAndMarkDone: vi.fn(),
  skipPasswordGate: vi.fn(),
  updateRequiredFields: vi.fn(),
}));
vi.mock("./documents/actions", () => ({
  getDocumentDownloadUrl: vi.fn(),
  signDocument: vi.fn(),
}));
vi.mock("@/components/member-nav", () => ({ MemberNav: () => <div data-testid="member-nav" /> }));
vi.mock("@/components/notification-toast-listener", () => ({
  NotificationToastListener: () => null,
}));
vi.mock("@/components/ui/toast", () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/user-menu", () => ({ UserMenu: () => <div data-testid="user-menu" /> }));
vi.mock("@/components/bike-interest-modal/gate", () => ({
  BikeInterestModalGate: () => null,
}));

import { useShellHref } from "@/components/member/shell-scope";

import MemberLayout from "./layout";

/** A gate's in-app link: pinned to the shell scope only when the gate renders under it. */
function ShellPinnedLink() {
  return <a href={useShellHref()("/member/documents")}>gate link</a>;
}

// ── Fixtures ────────────────────────────────────────────────────────────────

function makeContext(overrides: Partial<MemberContext> = {}): MemberContext {
  return {
    profile: {
      name: "Alice",
      email: "alice@example.com",
      role: "member",
      first_name: "Alice",
      last_name: "Smith",
      phone: "555-0100",
      emergency_contact_name: "Bob",
      emergency_contact_phone: "555-0101",
      dietary_restrictions: ["none"],
      tshirt_size: "M",
      onboarding_password_done: true,
    },
    campYear: { transport_mode: "car", attendance_response: "attending", shelter_wizard_done: true },
    shelterAssignmentData: { id: "assign-1" },
    unsignedDocs: [],
    brokenDocCount: 0,
    errors: { profile: null, campYear: null, shelterIds: null, shelterAssignment: null },
    ...overrides,
  };
}

function renderLayout(ctx: MemberContext) {
  mockLoadMemberContext.mockResolvedValueOnce(ctx);
  return renderServerComponent(MemberLayout({ children: <div data-testid="children">child-content</div> }));
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("MemberLayout", () => {
  beforeEach(() => {
    mockRedirect.mockReset().mockImplementation((_url: string): never => {
      throw new Error("NEXT_REDIRECT");
    });
    mockBackend.mockReset().mockReturnValue("legacy");
    mockLogError.mockReset();
    mockLoadMemberContext.mockReset();
    mockListPublishedEvents.mockReset().mockResolvedValue([]);
    mockGetEventSelection.mockReset().mockResolvedValue({ kind: "none" });
    mockRememberEventSelection.mockReset().mockResolvedValue(undefined);
    mockForgetEventSelection.mockReset().mockResolvedValue(undefined);
    mockGetMemberToken.mockReset().mockResolvedValue("member-token");
  });
  afterEach(() => cleanup());

  it("redirects to /login when there is no authenticated user", async () => {
    mockGetMemberToken.mockResolvedValueOnce(null);

    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/login");
    expect(mockLoadMemberContext).not.toHaveBeenCalled();
  });

  it("uses the API gate rather than local member field guesses", async () => {
    mockBackend.mockReturnValue("playaos");
    const ctx = makeContext();
    ctx.onboarding = { gates: { nextGate: "profile" } } as MemberBootstrap;
    const view = await renderLayout(ctx);
    expect(view.getByTestId("shared-gates")).toHaveTextContent("profile");
    expect(view.queryByTestId("children")).toBeNull();
  });
  it("trusts an API-complete plan even when local legacy flags look incomplete", async () => {
    mockBackend.mockReturnValue("playaos");
    const ctx = makeContext({ campYear: null, unsignedDocs: [{ id: "old", name: "Stale", description: null }] });
    if (ctx.profile) ctx.profile.onboarding_password_done = false;
    ctx.onboarding = { gates: { nextGate: null } } as MemberBootstrap;
    const view = await renderLayout(ctx);
    expect(view.getByTestId("children")).toBeInTheDocument();
    expect(view.queryByTestId("shared-gates")).toBeNull();
  });
  it("fails closed when the API plan is missing", async () => {
    mockBackend.mockReturnValue("playaos");
    mockLoadMemberContext.mockResolvedValue(makeContext());
    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("onboarding");
  });

  it("keeps the admin dashboard available to a super admin behind member onboarding", async () => {
    const ctx = makeContext();
    if (!ctx.profile) throw new Error("Missing test profile");
    ctx.profile.role = "super_admin";
    ctx.profile.is_developer = false;
    ctx.profile.onboarding_password_done = false;
    const { getByRole, getByTestId } = await renderLayout(ctx);
    expect(getByTestId("password-gate")).toBeInTheDocument();
    expect(getByRole("link", { name: "Admin Panel" })).toHaveAttribute("href", "/admin/dashboard");
  });

  it.each([
    null,
    "undecided",
    "not_attending",
  ] as const)("keeps the super-admin dashboard link through attendance takeover (%s)", async (attendanceResponse) => {
    const ctx = makeContext({ campYear: { attendance_response: attendanceResponse } });
    if (!ctx.profile) throw new Error("Missing test profile");
    ctx.profile.role = "super_admin";
    ctx.profile.is_developer = false;
    const { getByRole, getByTestId } = await renderLayout(ctx);
    expect(getByTestId("attendance-gate")).toBeInTheDocument();
    expect(getByRole("link", { name: "Admin Panel" })).toHaveAttribute("href", "/admin/dashboard");
  });

  it("renders the AttendanceGate when the member hasn't answered attendance", async () => {
    const ctx = makeContext({ campYear: { attendance_response: null } });
    const { getByTestId, queryByTestId, queryByRole } = await renderLayout(ctx);

    expect(getByTestId("attendance-gate")).toBeInTheDocument();
    expect(queryByTestId("children")).toBeNull();
    expect(queryByRole("link", { name: "Admin Panel" })).toBeNull();
    expect(queryByTestId("document-signing-gate")).toBeNull();
  });

  it("renders the DocumentSigningGate when the member has unsigned docs", async () => {
    const ctx = makeContext({
      unsignedDocs: [{ id: "d1", name: "Waiver", description: null }],
    });
    const { getByTestId, queryByTestId } = await renderLayout(ctx);

    expect(getByTestId("document-signing-gate")).toHaveTextContent("docs:1");
    expect(queryByTestId("children")).toBeNull();
  });

  it("shows AttendanceGate (full portal takeover) for not_attending members", async () => {
    // not_attending now takes over the entire portal — no drawer, no other
    // gates, just the AttendanceGate. The member can change their answer at
    // any time. Same behavior for undecided.
    const ctx = makeContext({
      campYear: { attendance_response: "not_attending" },
      profile: {
        name: "Alice",
        email: "alice@example.com",
        role: "member",
        // Intentionally incomplete — would normally trigger ProfileGate but
        // the AttendanceGate takeover suppresses every downstream gate.
        first_name: null,
        last_name: null,
        onboarding_password_done: true,
      },
    });
    const { getByTestId, queryByTestId } = await renderLayout(ctx);

    expect(getByTestId("attendance-gate")).toBeInTheDocument();
    expect(queryByTestId("children")).toBeNull();
    expect(queryByTestId("document-signing-gate")).toBeNull();
    expect(queryByTestId("profile-gate")).toBeNull();
    expect(queryByTestId("shelter-wizard")).toBeNull();
  });

  it("shows AttendanceGate (full portal takeover) for undecided members", async () => {
    const ctx = makeContext({
      campYear: { attendance_response: "undecided" },
      profile: {
        name: "Alice",
        email: "alice@example.com",
        role: "member",
        first_name: "Alice",
        last_name: "Smith",
        onboarding_password_done: true,
      },
    });
    const { getByTestId, queryByTestId } = await renderLayout(ctx);

    expect(getByTestId("attendance-gate")).toBeInTheDocument();
    expect(queryByTestId("children")).toBeNull();
  });

  it("renders children when all gates are satisfied", async () => {
    const { getByTestId } = await renderLayout(makeContext());
    expect(getByTestId("children")).toBeInTheDocument();
  });

  it("logs non-blocking loader errors via the captured errors object", async () => {
    const profileError = { message: "rls denied" };
    const ctx = makeContext({
      errors: { profile: profileError, campYear: null, shelterIds: null, shelterAssignment: null },
    });
    await renderLayout(ctx);

    expect(mockLogError).toHaveBeenCalledWith(profileError, { action: "MemberLayout/profileFetch" });
  });
});

describe("MemberLayout event selection (playa-0i3qp.11.109)", () => {
  const EVENT_A = "11111111-1111-4111-8111-111111111111";
  const event = (id: string, name: string, startDate: string): EventSummary => ({
    id,
    name,
    status: "published",
    startDate,
    endDate: null,
    timezone: null,
  });

  beforeEach(() => {
    mockBackend.mockReset().mockReturnValue("legacy");
    mockNotFound.mockReset().mockImplementation((): never => {
      throw new Error("NEXT_NOT_FOUND");
    });
    mockLoadMemberContext.mockReset();
    mockListPublishedEvents.mockReset().mockResolvedValue([]);
    mockGetEventSelection.mockReset().mockResolvedValue({ kind: "none" });
    mockRememberEventSelection.mockReset().mockResolvedValue(undefined);
    mockForgetEventSelection.mockReset().mockResolvedValue(undefined);
    mockGetMemberToken.mockReset().mockResolvedValue("member-token");
  });
  afterEach(() => cleanup());

  it("reads the configured camp year when no event is selected", async () => {
    await renderLayout(makeContext());
    expect(mockLoadMemberContext).toHaveBeenCalledWith(undefined);
  });

  it("reads the shell for the selected event", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie" });
    const view = await renderLayout(makeContext());
    expect(mockLoadMemberContext).toHaveBeenCalledWith({ eventId: EVENT_A });
    expect(view.getByTestId("children")).toBeInTheDocument();
  });

  it("asks for the event when the camp year has several, offering the 409's published candidates", async () => {
    const UNDATED = "22222222-2222-4222-8222-222222222222";
    const DRAFT = "44444444-4444-4444-8444-444444444444";
    mockLoadMemberContext.mockRejectedValue(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
        year: 2027,
        candidates: [
          { id: EVENT_A, name: "Main burn" },
          { id: UNDATED, name: "Pop-up" },
          { id: DRAFT, name: "Secret draft" },
        ],
      }),
    );
    mockListPublishedEvents.mockResolvedValue([
      event(EVENT_A, "Main burn", "2027-08-24"),
      { ...event(UNDATED, "Pop-up", "2027-01-01"), startDate: null },
      event("33333333-3333-4333-8333-333333333333", "Last year", "2026-08-25"),
    ]);
    const view = await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    expect(view.getByRole("heading", { name: "Which event are you here for?" })).toBeInTheDocument();
    expect(view.getByRole("link", { name: /Main burn/ })).toHaveAttribute("href", `?eventId=${EVENT_A}&year=2027`);
    // An undated event mapped to the year is offered, with the year its link needs to resolve.
    expect(view.getByRole("link", { name: /Pop-up/ })).toHaveAttribute("href", `?eventId=${UNDATED}&year=2027`);
    expect(view.queryByRole("link", { name: /Last year/ })).toBeNull();
    expect(view.queryByText("Secret draft")).toBeNull();
    expect(view.queryByTestId("children")).toBeNull();
  });

  it("offers every published event by id alone when the 409 names no candidates (#2509 review)", async () => {
    const UNDATED = "22222222-2222-4222-8222-222222222222";
    mockLoadMemberContext.mockRejectedValue(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
        year: 2027,
        candidates: [],
      }),
    );
    mockListPublishedEvents.mockResolvedValue([
      event(EVENT_A, "Main burn", "2028-08-24"),
      { ...event(UNDATED, "Pop-up", "2027-01-01"), startDate: null },
    ]);
    const view = await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    // The 409's year is not known to belong to a fallback event: a 2028 event linked with
    // year=2027 would fail the API's year check, so no fallback choice carries a year.
    expect(view.getByRole("link", { name: /Main burn/ })).toHaveAttribute("href", `?eventId=${EVENT_A}`);
    expect(view.getByRole("link", { name: /Pop-up/ })).toHaveAttribute("href", `?eventId=${UNDATED}`);
  });

  it("shows a notice, not the error boundary, when the picker's events.list is refused (#2509 review)", async () => {
    mockLoadMemberContext.mockRejectedValue(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
        year: 2027,
        candidates: [{ id: EVENT_A, name: "Main burn" }],
      }),
    );
    mockListPublishedEvents.mockRejectedValue(
      new ApiClientError(403, "FORBIDDEN", "API key missing required scope: org:read"),
    );
    const view = await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    expect(view.getByText("We could not load this year's events. Try again in a moment.")).toBeInTheDocument();
    expect(view.getByRole("link", { name: "Reload" })).toHaveAttribute("href", "/member/dashboard");
    expect(view.queryByRole("heading", { name: "Which event are you here for?" })).toBeNull();
    expect(view.queryByText("No event is open right now. Check back soon.")).toBeNull();
    expect(view.queryByTestId("children")).toBeNull();
    expect(mockLogError).toHaveBeenCalledWith(expect.any(ApiClientError), {
      action: "loadForEventSelection/listPublishedEvents",
      extra: { status: 403 },
    });
    expect(mockRememberEventSelection).not.toHaveBeenCalled();
    expect(mockForgetEventSelection).not.toHaveBeenCalled();
  });

  it("asks again when the remembered event is gone", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie" });
    mockLoadMemberContext.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    const view = await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    expect(view.getByText("No event is open right now. Check back soon.")).toBeInTheDocument();
  });

  it("remembers a link's event, with its year, only once the read under it succeeded (#2509 review)", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
    await renderLayout(makeContext());
    expect(mockRememberEventSelection).toHaveBeenCalledWith(`${EVENT_A}:2027`);
  });

  // #2509 review, trace C: the bootstrap answers 200 for an event the member is not in, with
  // `campYear` null (no visible participation). The link shows that event for this visit only.
  it("renders a non-participant's linked event but does not remember it", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
    await renderLayout(makeContext({ campYear: null }));
    expect(mockLoadMemberContext).toHaveBeenCalledWith({ eventId: EVENT_A, year: 2027 });
    expect(mockRememberEventSelection).not.toHaveBeenCalled();
  });

  it("remembers a link's event while an onboarding gate is unfinished (#2509 review)", async () => {
    mockBackend.mockReturnValue("playaos");
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
    const ctx = makeContext();
    ctx.onboarding = { gates: { nextGate: "profile" } } as MemberBootstrap;
    const view = await renderLayout(ctx);
    expect(view.getByTestId("shared-gates")).toHaveTextContent("profile");
    expect(mockRememberEventSelection).toHaveBeenCalledTimes(1);
    expect(mockRememberEventSelection).toHaveBeenCalledWith(`${EVENT_A}:2027`);
  });

  it("puts an unfinished onboarding gate under the shell scope, so its links name the event (#2509 round 4)", async () => {
    mockBackend.mockReturnValue("playaos");
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie", year: 2027 });
    const ctx = makeContext();
    ctx.onboarding = { year: 2027, eventId: EVENT_A, gates: { nextGate: "profile" } } as MemberBootstrap;
    const view = await renderLayout(ctx);
    expect(view.getByRole("link", { name: "gate link" })).toHaveAttribute(
      "href",
      `/member/documents?eventId=${EVENT_A}&year=2027`,
    );
  });

  // A remembered pair the API now refuses with 400 (its event moved to another year): the shell
  // reads the configured camp year and clears that cookie value, never a permanent error.
  it("drops a remembered event the API refuses with 400 and renders the default scope (#2509 round 4)", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie", year: 2027 });
    mockLoadMemberContext
      .mockRejectedValueOnce(new ApiClientError(400, "VALIDATION", "year does not match the event"))
      .mockResolvedValueOnce(makeContext());
    const view = await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    expect(view.getByTestId("children")).toBeInTheDocument();
    expect(mockLoadMemberContext.mock.calls).toEqual([[{ eventId: EVENT_A, year: 2027 }], [undefined]]);
    expect(mockForgetEventSelection).toHaveBeenCalledWith(`${EVENT_A}:2027`);
    expect(mockRememberEventSelection).not.toHaveBeenCalled();
  });

  it("does not re-remember an event the cookie already holds", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie" });
    await renderLayout(makeContext());
    expect(mockRememberEventSelection).not.toHaveBeenCalled();
  });

  it.each([
    ["an event of another year (400)", new ApiClientError(400, "VALIDATION", "year does not match the event")],
    ["a hidden event (404)", new ApiClientError(404, "NOT_FOUND", "Event not found")],
    ["an ambiguous year (409)", new ApiClientError(409, "EVENT_REQUIRED", "Pick one", undefined, { year: 2027 })],
  ])("does not keep a link pair the read rejects: %s (#2509 review)", async (_label, error) => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
    mockLoadMemberContext.mockRejectedValue(error);
    try {
      await renderServerComponent(MemberLayout({ children: <div data-testid="children" /> }));
    } catch {
      // 404 and 400 are notFound(); 409 is the picker. Either way nothing is remembered.
    }
    expect(mockRememberEventSelection).not.toHaveBeenCalled();
  });

  it("is 404 when the link names an event this member cannot see", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link" });
    mockLoadMemberContext.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockListPublishedEvents).not.toHaveBeenCalled();
  });

  it("is 404 when the link names a same-camp draft event", async () => {
    // Shell-level coverage only: the API answers 404 for a draft on a member read once #2508
    // (playa-0i3qp.11.126) is on main; until then this mocks the API's guarantee.
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link" });
    mockLoadMemberContext.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadMemberContext).toHaveBeenCalledWith({ eventId: EVENT_A });
    expect(mockListPublishedEvents).not.toHaveBeenCalled();
  });

  it("reads an undated event with the year its link carried", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
    await renderLayout(makeContext());
    expect(mockLoadMemberContext).toHaveBeenCalledWith({ eventId: EVENT_A, year: 2027 });
  });

  it("is 404 for a malformed link selection without reading any scope", async () => {
    mockGetEventSelection.mockResolvedValue({ kind: "invalid" });
    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockLoadMemberContext).not.toHaveBeenCalled();
  });

  it("rethrows other API failures", async () => {
    mockLoadMemberContext.mockRejectedValue(new ApiClientError(503, "UNAVAILABLE", "down"));
    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("down");
  });
});
