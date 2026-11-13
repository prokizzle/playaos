import type { MemberBootstrap, MemberDashboard, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadMemberContext } from "@/app/(portal)/member/load-member-context";
import { createClient } from "@/lib/supabase/server";

import { buildMemberPortalDomain } from "./member-portal";

vi.mock("@/lib/cms", () => ({ getOnboardingSteps: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/app/(portal)/member/load-member-context", () => ({ loadMemberContext: vi.fn() }));
vi.mock("./member-dashboard-legacy", () => ({ loadLegacyMemberDashboard: vi.fn() }));

const bootstrap: MemberBootstrap = {
  year: 2027,
  eventId: null,
  gates: { year: 2027, eventId: null, steps: [], nextGate: "documents", remainingCount: 1, totalCount: 5 },
  profile: {
    id: "self",
    name: "Camper",
    firstName: "Camper",
    lastName: "Name",
    email: "member@example.com",
    role: "member",
    isDeveloper: false,
    phone: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    dietaryRestrictions: ["vegan"],
    tshirtSize: "M",
    profilePhotoPath: null,
    onboardingPasswordDone: true,
    playaName: null,
    homeCity: null,
    bio: null,
    referralCode: "ref",
    otherAllergies: null,
    hasEpipen: false,
  },
  campYear: { attendanceResponse: "attending", transportMode: "car", shelterWizardDone: true },
  confirmedShelterAssignment: { id: "assignment" },
  unsignedDocuments: [
    {
      id: "doc",
      name: "Contract",
      description: null,
      filePath: null,
      externalUrl: null,
      content: {
        title: "<script>title</script>",
        sections: [
          { id: "section", heading: "Terms", body: '<img src=x onerror="alert(1)">\nRead carefully', required: true },
        ],
      },
    },
  ],
};
beforeEach(() => vi.clearAllMocks());
describe("member portal", () => {
  it("passes the canonical dashboard through once without replacing a failed read with empty data", async () => {
    const data: MemberDashboard = {
      year: 2027,
      eventId: null,
      profile: bootstrap.profile,
      gateInput: {
        hasPaidBaseDues: true,
        hasPaidRvDues: false,
        ownsRvShelter: false,
        hasSignedWaiver: true,
        arrivalDate: null,
        departureDate: null,
        rvLengthFt: null,
        rvAmperage: null,
        name: "Camper",
        phone: null,
        emergencyContactName: null,
        emergencyContactPhone: null,
        dietaryRestrictions: ["vegan"],
        tshirtSize: "M",
        transportMode: null,
        isAdmin: false,
        hasInterviewerSetup: false,
        hasProfilePhoto: false,
      },
      pendingDocuments: [],
      hasShelterAssignment: false,
      upcomingShiftCount: 3,
      importantDates: [],
      upcomingMeetings: [],
      campSettings: {},
      yearsAttended: [2027],
    };
    const read = vi.fn().mockResolvedValue(data);
    const getClient = () => ({ members: { dashboard: read } }) as unknown as PlayaOSClient;
    const domain = buildMemberPortalDomain(getClient, "playaos");
    expect((await domain.getDashboard()).publicDashboard).toBe(data);
    expect(read).toHaveBeenCalledTimes(1);
    read.mockRejectedValue(new Error("dashboard unavailable"));
    await expect(domain.getDashboard()).rejects.toThrow("dashboard unavailable");
  });
  it("reads self bootstrap, preserves gate flags, and escapes structured document text", async () => {
    const read = vi.fn().mockResolvedValue(bootstrap);
    const getClient = () => ({ members: { bootstrap: read } }) as unknown as PlayaOSClient;
    const result = await buildMemberPortalDomain(getClient, "playaos").getContext();
    expect(read).toHaveBeenCalledWith(undefined);
    expect(result.profile).toMatchObject({ dietary_restrictions: ["vegan"], onboarding_password_done: true });
    expect(result.campYear).toEqual({
      attendance_response: "attending",
      transport_mode: "car",
      shelter_wizard_done: true,
    });
    expect(result.shelterAssignmentData).toEqual({ id: "assignment" });
    expect(result.unsignedDocs[0].html_content).toContain("&lt;img");
    expect(result.unsignedDocs[0].html_content).not.toContain("<script>");
    expect(createClient).not.toHaveBeenCalled();
  });
  it("reads the shell for the selected event and lists the camp's published events", async () => {
    const scope = { eventId: "11111111-1111-4111-8111-111111111111" };
    const read = vi.fn().mockResolvedValue(bootstrap);
    const list = vi.fn().mockResolvedValue([]);
    const getClient = () => ({ members: { bootstrap: read }, events: { list } }) as unknown as PlayaOSClient;
    const domain = buildMemberPortalDomain(getClient, "playaos");
    await domain.getContext(scope);
    await domain.getOnboarding(scope);
    expect(read).toHaveBeenNthCalledWith(1, scope);
    expect(read).toHaveBeenNthCalledWith(2, scope);
    await expect(domain.listPublishedEvents()).resolves.toEqual([]);
    expect(list).toHaveBeenCalledWith({ status: "published" });
  });
  it("returns the canonical snapshot without rebuilding gate decisions", async () => {
    const read = vi.fn().mockResolvedValue(bootstrap);
    const client = () => ({ members: { bootstrap: read } }) as unknown as PlayaOSClient;
    expect(await buildMemberPortalDomain(client, "playaos").getOnboarding()).toBe(bootstrap);
    const context = await buildMemberPortalDomain(client, "playaos").getContext();
    expect(context.onboarding).toBe(bootstrap);
  });
  it("propagates gate failures instead of treating them as no pending documents", async () => {
    const getClient = () =>
      ({ members: { bootstrap: vi.fn().mockRejectedValue(new Error("offline")) } }) as unknown as PlayaOSClient;
    await expect(buildMemberPortalDomain(getClient, "playaos").getContext()).rejects.toThrow("offline");
  });
  it("keeps legacy gate reads scoped to the cookie session", async () => {
    const client = {
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "legacy-self" } } } }) },
    };
    vi.mocked(createClient).mockResolvedValue(client as never);
    vi.mocked(loadMemberContext).mockResolvedValue({} as never);
    const api = vi.fn();
    await buildMemberPortalDomain(api, "legacy").getContext();
    expect(loadMemberContext).toHaveBeenCalledWith(client, "legacy-self", new Date().getFullYear());
    expect(api).not.toHaveBeenCalled();
  });
});
