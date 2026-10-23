import type { MemberBootstrap } from "@playaos/api-client";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "@/test/server-component";

import type { MemberContext, UnsignedDocument } from "./load-member-context";

// ── Hoisted mocks ───────────────────────────────────────────────────────────

const { mockBackend, mockRedirect, mockLogError, mockLoadMemberContext, mockGetMemberToken } = vi.hoisted(() => ({
  mockBackend: vi.fn(),
  mockRedirect: vi.fn((_url: string): never => {
    throw new Error("NEXT_REDIRECT");
  }),
  mockLogError: vi.fn(),
  mockLoadMemberContext: vi.fn(),
  mockGetMemberToken: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: (url: string) => mockRedirect(url) }));
vi.mock("@/lib/errors/logger", () => ({ logError: (...args: unknown[]) => mockLogError(...args) }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: () => mockGetMemberToken() }));
vi.mock("@/lib/playaos", () => ({
  getPlayaos: () => ({ memberPortal: { getContext: () => mockLoadMemberContext() } }),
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

import MemberLayout from "./layout";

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
