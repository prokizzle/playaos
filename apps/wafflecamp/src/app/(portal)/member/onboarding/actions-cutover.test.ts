import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createShelter,
  updateState,
  requireMember,
  legacyAuth,
  updateUser,
  invalidate,
  selection,
  getOnboarding,
  shelterSearch,
  shelterJoin,
  shelterPayer,
  shelterPending,
  shelterResolve,
} = vi.hoisted(() => ({
  shelterSearch: vi.fn(),
  shelterJoin: vi.fn(),
  shelterPayer: vi.fn(),
  shelterPending: vi.fn(),
  shelterResolve: vi.fn(),
  selection: vi.fn(),
  getOnboarding: vi.fn(),
  createShelter: vi.fn(),
  updateState: vi.fn(),
  requireMember: vi.fn(),
  legacyAuth: vi.fn(),
  updateUser: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
vi.mock("@/lib/playaos/flag", () => ({ resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: requireMember }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: legacyAuth }));
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error };
    }
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({ auth: { updateUser } }),
  createServiceClient: vi.fn(),
}));
vi.mock("@/lib/cache", () => ({ invalidate: { memberProfile: invalidate } }));
vi.mock("@/lib/email/client", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));

const EVENT_2028 = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
const EVENT_B2 = "33333333-3333-4333-8333-333333333333";
/** The scopes a page could have rendered: the configured camp year, or a selected event. */
const ANNUAL = { year: 2027 };
const RENDERED_2028 = { year: 2028, eventId: EVENT_2028 };
const STALE = "This page is out of date. Reload and try again.";

function snapshotFor(year: number, eventId: string | null) {
  return { year, eventId, gates: { year, eventId } };
}

import {
  createShelterAndMarkWizardDone,
  getPendingPayerRequests,
  markShelterWizardDone,
  requestJoinShelter,
  requestPayerShelter,
  resolvePendingPayerRequests,
  searchShelters,
  setAttendanceResponse,
  setPasswordAndMarkDone,
  skipPasswordGate,
  updateRequiredFields,
} from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  updateState.mockReset();
  requireMember.mockResolvedValue({
    member: { id: "api-member" },
    domains: {
      onboarding: { updateState },
      memberPortal: { getOnboarding },
      shelters: {
        createWizardShelter: createShelter,
        search: shelterSearch,
        requestJoin: shelterJoin,
        requestPayer: shelterPayer,
        pendingPayerRequests: shelterPending,
        resolvePayerRequests: shelterResolve,
      },
    },
  });
  legacyAuth.mockResolvedValue({ id: "auth-user" });
  updateUser.mockResolvedValue({ error: null });
  selection.mockResolvedValue({ kind: "none" });
  getOnboarding
    .mockReset()
    .mockImplementation(async (scope?: { eventId: string }) =>
      scope?.eventId ? snapshotFor(2028, scope.eventId) : snapshotFor(2027, null),
    );
});
describe("onboarding completion cutover", () => {
  it("preserves profile field mapping and selected transport mode", async () => {
    await updateRequiredFields(
      {
        first_name: "A",
        last_name: "B",
        phone: "123",
        emergency_contact_name: "C",
        emergency_contact_phone: "456",
        dietary_restrictions: ["vegan"],
        tshirt_size: "M",
        transport_mode: "burner_air",
      },
      ANNUAL,
    );
    expect(updateState).toHaveBeenCalledWith("api-member", {
      firstName: "A",
      lastName: "B",
      phone: "123",
      emergencyContactName: "C",
      emergencyContactPhone: "456",
      dietaryRestrictions: ["vegan"],
      tshirtSize: "M",
      transportMode: "burner_air",
      year: 2027,
    });
    expect(legacyAuth).not.toHaveBeenCalled();
  });
  it("writes completion flags and attendance through facade", async () => {
    await skipPasswordGate();
    await markShelterWizardDone(ANNUAL);
    await setAttendanceResponse("undecided", ANNUAL);
    expect(updateState).toHaveBeenCalledWith("api-member", { onboardingPasswordDone: true });
    expect(updateState).toHaveBeenCalledWith("api-member", { shelterWizardDone: true, year: 2027 });
    expect(updateState).toHaveBeenCalledWith("api-member", {
      attendanceResponse: "undecided",
      year: 2027,
    });
    expect(legacyAuth).not.toHaveBeenCalled();
  });
  it("uses the API camp year for a new shelter even when the calendar year differs", async () => {
    createShelter.mockResolvedValue({ shareUrl: null });
    const input = { name: "Desert home", shelter_type: "tent", max_occupants: 2 };
    await createShelterAndMarkWizardDone(input, ANNUAL);
    expect(createShelter).toHaveBeenCalledWith("api-member", input, 2027, undefined);
  });
  it("writes to the event the form rendered, not the event the cookie selects since (playa-0i3qp.11.109)", async () => {
    // Another tab has since remembered event B; this form rendered the 2028 event.
    selection.mockResolvedValue({ kind: "event", eventId: EVENT_B, source: "cookie" });
    createShelter.mockResolvedValue({ shareUrl: null });

    await markShelterWizardDone(RENDERED_2028);
    await setAttendanceResponse("attending", RENDERED_2028);
    await createShelterAndMarkWizardDone(
      { name: "Desert home", shelter_type: "tent", max_occupants: 2 },
      RENDERED_2028,
    );

    expect(selection).not.toHaveBeenCalled();
    expect(getOnboarding).toHaveBeenCalledWith(RENDERED_2028);
    expect(getOnboarding).not.toHaveBeenCalledWith(expect.objectContaining({ eventId: EVENT_B }));
    expect(updateState).toHaveBeenCalledWith("api-member", {
      shelterWizardDone: true,
      year: 2028,
      eventId: EVENT_2028,
    });
    expect(updateState).toHaveBeenCalledWith("api-member", {
      attendanceResponse: "attending",
      year: 2028,
      eventId: EVENT_2028,
    });
    expect(createShelter).toHaveBeenCalledWith("api-member", expect.anything(), 2028, EVENT_2028);
  });
  it("sends the event, not just its year, to every shelter call when two events share the year (playa-0i3qp.11.109)", async () => {
    // Both events run in 2028; a year alone would be ambiguous (EVENT_REQUIRED).
    const rendered = { year: 2028, eventId: EVENT_B2 };
    shelterSearch.mockResolvedValue([]);
    shelterPending.mockResolvedValue([]);
    shelterPayer.mockResolvedValue({ existingShelterId: null });

    await searchShelters("tent", rendered);
    await requestJoinShelter("shelter-1", rendered);
    await requestPayerShelter("payer-1", rendered);
    await getPendingPayerRequests(rendered);
    await resolvePendingPayerRequests("shelter-1", [{ assignmentId: "a-1", approved: true }], rendered);

    expect(shelterSearch).toHaveBeenCalledWith("tent", 2028, EVENT_B2);
    expect(shelterJoin).toHaveBeenCalledWith("api-member", "shelter-1", 2028, EVENT_B2);
    expect(shelterPayer).toHaveBeenCalledWith("api-member", "payer-1", 2028, EVENT_B2);
    expect(shelterPending).toHaveBeenCalledWith("api-member", 2028, EVENT_B2);
    expect(shelterResolve).toHaveBeenCalledWith(
      "api-member",
      "shelter-1",
      [{ assignmentId: "a-1", approved: true }],
      2028,
      EVENT_B2,
    );
  });
  it("refuses a rendered scope that is missing, malformed, or no longer resolves (playa-0i3qp.11.109)", async () => {
    const stale = expect.objectContaining({ message: STALE });
    expect(await setAttendanceResponse("attending")).toMatchObject({ success: false, error: stale });
    expect(await setAttendanceResponse("attending", { year: 2028, eventId: "nope" })).toMatchObject({
      success: false,
      error: stale,
    });
    // The configured camp year moved on since the annual page rendered.
    expect(await setAttendanceResponse("attending", { year: 2026 })).toMatchObject({ success: false, error: stale });
    // The event resolves to another year, or the API no longer lets this member read it.
    getOnboarding.mockResolvedValueOnce(snapshotFor(2029, EVENT_2028));
    expect(await setAttendanceResponse("attending", RENDERED_2028)).toMatchObject({ success: false, error: stale });
    getOnboarding.mockRejectedValueOnce(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    expect(await setAttendanceResponse("attending", RENDERED_2028)).toMatchObject({ success: false, error: stale });
    await expect(searchShelters("tent", { year: 2028 })).rejects.toThrow(STALE);
    expect(updateState).not.toHaveBeenCalled();
  });
  it("rejects local password writes without calling legacy auth for a PlayaOS session", async () => {
    legacyAuth.mockRejectedValueOnce(new Error("Not authenticated"));
    const result = await setPasswordAndMarkDone("long-password");
    expect(result.success).toBe(false);
    expect(result).toMatchObject({
      error: expect.objectContaining({ message: expect.stringContaining("account settings") }),
    });
    expect(legacyAuth).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
    expect(updateState).not.toHaveBeenCalled();
  });
});
