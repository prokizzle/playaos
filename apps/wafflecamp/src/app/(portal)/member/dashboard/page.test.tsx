import { ApiClientError, type MemberDashboard as DashboardData } from "@playaos/api-client";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShellScopeProvider } from "@/components/member/shell-scope";
import { checkAllGates } from "@/lib/gates";
import { getPlayaos } from "@/lib/playaos";
import { getEventSelection } from "@/lib/playaos/event-selection-server";
import { getMemberToken } from "@/lib/playaos/token";

import DashboardPage from "./page";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh }),
}));
vi.mock("next/headers", () => ({ cookies: vi.fn().mockResolvedValue({ get: () => undefined }) }));
vi.mock("next/image", () => ({ default: ({ alt, src }: { alt: string; src: string }) => <img alt={alt} src={src} /> }));
vi.mock("@/lib/playaos", () => ({ getPlayaos: vi.fn() }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn() }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: vi.fn() }));
vi.mock("@/app/(portal)/member/profile/actions", () => ({ uploadPhoto: vi.fn() }));
vi.mock("../onboarding/photo-gate-step", () => ({ PhotoGateStep: () => <p>Upload your camp photo</p> }));

function response() {
  const publicDashboard: DashboardData = {
    year: 2027,
    eventId: null,
    profile: {
      id: "self",
      name: "Jane Doe",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@example.com",
      role: "member",
      isDeveloper: false,
      phone: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      dietaryRestrictions: ["vegan"],
      tshirtSize: null,
      profilePhotoPath: null,
      onboardingPasswordDone: true,
      playaName: "Spark",
      homeCity: "Oakland",
      bio: "Hello camp",
      referralCode: "invite",
      otherAllergies: null,
      hasEpipen: false,
    },
    gateInput: {
      hasPaidBaseDues: true,
      hasPaidRvDues: false,
      ownsRvShelter: false,
      hasSignedWaiver: true,
      arrivalDate: null,
      departureDate: null,
      rvLengthFt: null,
      rvAmperage: null,
      name: "Jane Doe",
      phone: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      dietaryRestrictions: ["vegan"],
      tshirtSize: null,
      transportMode: null,
      isAdmin: false,
      hasInterviewerSetup: false,
      hasProfilePhoto: false,
    },
    pendingDocuments: [{ id: "agreement", name: "Camp agreement" }],
    hasShelterAssignment: false,
    upcomingShiftCount: 7,
    importantDates: [],
    upcomingMeetings: [
      {
        id: "orientation",
        title: "Camp Orientation",
        isMandatory: true,
        earliestDate: "2027-08-02T02:00:00Z",
        hasRsvped: false,
      },
    ],
    campSettings: {},
    yearsAttended: [2026],
  };
  return {
    publicDashboard,
    profile: {
      name: "Jane Doe",
      email: "jane@example.com",
      first_name: "Jane",
      playa_name: "Spark",
      home_city: "Oakland",
      bio: "Hello camp",
      profile_photo_path: null,
      referral_code: "invite",
      dietary_restrictions: ["vegan"],
      other_allergies: null,
      has_epipen: false,
    },
    yearsAttended: publicDashboard.yearsAttended,
    upcomingShiftCount: 0,
    importantDates: [],
    pendingDocuments: publicDashboard.pendingDocuments,
    upcomingMeetings: [],
    gateStatuses: checkAllGates(publicDashboard.gateInput),
    onboardingStatus: { pay_dues: true, pay_rv_dues: false, owns_rv_shelter: false, has_shelter: false },
    campSettings: {},
    cmsOnboardingSteps: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getMemberToken).mockResolvedValue("member-token");
  vi.mocked(getEventSelection).mockResolvedValue({ kind: "none" });
});

describe("member dashboard shared adoption", () => {
  it("renders canonical widgets with Wafflecamp artwork, profile, dietary, photo and referral slots", async () => {
    const read = vi.fn().mockResolvedValue(response());
    vi.mocked(getPlayaos).mockReturnValue({ memberPortal: { getDashboard: read } } as never);
    render(await DashboardPage());
    expect(getPlayaos).toHaveBeenCalledWith("member-token");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(undefined);
    expect(screen.getByText("7 upcoming")).toBeInTheDocument();
    expect(screen.getByText("Camp Orientation")).toBeInTheDocument();
    // The UTC date is August 2; Wafflecamp's formatter retains the Pacific August 1 date.
    expect(screen.getByText(/Aug 1/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Welcome back, Jane/ })).toBeInTheDocument();
    expect(document.querySelector('img[src="/images/mascots/acid-cat-1.webp"]')).toBeInTheDocument();
    expect(screen.getByText("Spark")).toBeInTheDocument();
    expect(screen.getByText("Your Dietary Info")).toBeInTheDocument();
    expect(screen.getByText("Vegan")).toBeInTheDocument();
    expect(screen.getByText("Upload your camp photo")).toBeInTheDocument();
    expect(screen.getByText(/\/apply\?ref=invite/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Documents" })).toHaveAttribute("href", "/member/documents");
  });

  it("propagates an unavailable dashboard instead of rendering fabricated empty widgets", async () => {
    const read = vi.fn().mockRejectedValue(new Error("Dashboard unavailable"));
    vi.mocked(getPlayaos).mockReturnValue({ memberPortal: { getDashboard: read } } as never);
    await expect(DashboardPage()).rejects.toThrow("Dashboard unavailable");
  });

  it("reads the dashboard for the shell's selected event", async () => {
    const eventId = "11111111-1111-4111-8111-111111111111";
    vi.mocked(getEventSelection).mockResolvedValue({ kind: "event", eventId, source: "cookie" });
    const read = vi.fn().mockResolvedValue(response());
    vi.mocked(getPlayaos).mockReturnValue({ memberPortal: { getDashboard: read } } as never);
    render(await DashboardPage());
    expect(read).toHaveBeenCalledWith({ eventId });
  });

  // A fresh layout shows the picker in place of this page. A layout retained from a soft navigation
  // still shows its shell, so this page must not be blank there: it shows the reload notice, whose
  // full load lets the layout ask for the event (#2509 review round 4).
  it("shows the reload notice, never a blank page, when the request asks which event", async () => {
    const read = vi
      .fn()
      .mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event"));
    const listPublishedEvents = vi.fn().mockResolvedValue([]);
    vi.mocked(getPlayaos).mockReturnValue({ memberPortal: { getDashboard: read, listPublishedEvents } } as never);
    render(
      <ShellScopeProvider scope={{ eventId: "11111111-1111-4111-8111-111111111111", year: 2031 }}>
        {await DashboardPage()}
      </ShellScopeProvider>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
    expect(screen.getByRole("link", { name: "Reload page" })).toHaveAttribute("href", window.location.href);
  });

  // Shell rendered for A, cookie flipped to B in another tab, soft navigation here (#2509 review,
  // r4559518328): B's dashboard must not render under A's retained gates.
  it("does not show another event's dashboard under the shell's gates", async () => {
    const eventA = "11111111-1111-4111-8111-111111111111";
    const eventB = "22222222-2222-4222-8222-222222222222";
    vi.mocked(getEventSelection).mockResolvedValue({ kind: "event", eventId: eventB, source: "cookie" });
    const read = vi.fn().mockResolvedValue(response());
    vi.mocked(getPlayaos).mockReturnValue({ memberPortal: { getDashboard: read } } as never);
    render(<ShellScopeProvider scope={{ eventId: eventA, year: 2031 }}>{await DashboardPage()}</ShellScopeProvider>);
    expect(screen.queryByText("7 upcoming")).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
