// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  legacy: vi.fn(() => {
    throw new Error("LEGACY_PATH");
  }),
  checklist: vi.fn().mockResolvedValue({ categories: [], items: [] }),
  dates: vi.fn().mockResolvedValue([]),
  phases: vi.fn().mockResolvedValue(null),
  signatures: vi.fn().mockResolvedValue([]),
  activeMembers: vi.fn().mockResolvedValue([]),
  accountsPage: vi.fn().mockResolvedValue({ duplicates: [], needsAttention: [], orphans: [] }),
  accountsOperate: vi.fn().mockResolvedValue(undefined),
  bikes: vi.fn().mockResolvedValue({ inventory: [], bikeTypes: [], rentals: [] }),
  interest: vi.fn().mockResolvedValue([]),
  webhookPage: vi.fn().mockResolvedValue({ logs: [], queueStatus: [] }),
  webhookRetry: vi.fn().mockResolvedValue(undefined),
  webhookMatch: vi.fn().mockResolvedValue(undefined),
  webhookCandidates: vi.fn().mockResolvedValue([]),
  webhookRetryAll: vi.fn().mockResolvedValue({ queued: 2, failed: 0 }),
  summerPage: vi.fn().mockResolvedValue({ event: null, rsvp: null, attendees: [] }),
  summerSubmit: vi.fn().mockResolvedValue(undefined),
  summerCancel: vi.fn().mockResolvedValue(undefined),
  meetings: vi.fn().mockResolvedValue([]),
  patch: vi.fn().mockResolvedValue(undefined),
  directory: vi.fn().mockResolvedValue([]),
  preferences: vi.fn().mockResolvedValue({ emailMarketingOptIn: false, adminNotifications: {} }),
  packing: vi.fn().mockResolvedValue({ categories: [], items: [] }),
  selfProfile: vi.fn().mockResolvedValue({ burningManBefore: false }),
  selfProfileDetails: vi.fn().mockResolvedValue({ campYear: null }),
  shelters: vi.fn().mockResolvedValue([]),
  members: vi.fn().mockResolvedValue({ members: [], total: 0 }),
  settings: vi.fn().mockResolvedValue({
    slotLimits: {},
    contract: { campName: "Camp", legalEntity: "Camp", logoUrl: null, addressLines: [], footerText: null },
  }),
  dues: vi.fn().mockResolvedValue([]),
  selection: vi.fn(async () => ({ kind: "none" }) as const),
}));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: () => mocks.selection() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.legacy, createServiceClient: mocks.legacy }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "token" }));
vi.mock("@/lib/playaos", () => ({ getPlayaos: () => domains }));
const BIKE_EVENT = "11111111-1111-4111-8111-111111111111";
const domains = {
  documents: { listSignatures: mocks.signatures, listActiveMembers: mocks.activeMembers },
  accounts: { page: mocks.accountsPage, operate: mocks.accountsOperate },
  bikes: { getAdminPageData: mocks.bikes, listInterest: mocks.interest },
  webhooks: {
    page: mocks.webhookPage,
    retry: mocks.webhookRetry,
    match: mocks.webhookMatch,
    candidates: mocks.webhookCandidates,
    retryFailed: mocks.webhookRetryAll,
  },
  summerCamp: { page: mocks.summerPage, submit: mocks.summerSubmit, cancel: mocks.summerCancel },
  meetings: { listMeetings: mocks.meetings },
  onboarding: { getChecklist: mocks.checklist },
  members: {
    getById: mocks.selfProfile,
    getSelfProfile: mocks.selfProfile,
    getSelfProfileDetails: mocks.selfProfileDetails,
    patchSelfProfile: mocks.patch,
    listAdmin: mocks.members,
    listDirectory: mocks.directory,
  },
  importantDates: { getActiveYear: vi.fn().mockResolvedValue(2027), list: mocks.dates, getEventPhases: mocks.phases },
  shelters: { listAdmin: mocks.shelters },
  campSettings: { admin: mocks.settings },
  dues: { listStatus: mocks.dues },
  preferences: { get: mocks.preferences },
  memberPacking: { getList: mocks.packing },
};
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({ domains, member: { id: "member", role: "admin" } })),
  requirePlayaosAdmin: vi.fn(async () => domains),
}));
vi.mock("@/app/(portal)/admin/documents/[id]/document-detail-tabs", () => ({ DocumentDetailTabs: () => null }));
vi.mock("@/app/(portal)/admin/documents/actions", () => ({
  getDocumentById: async () => ({
    success: true,
    data: { document: { id: "doc", name: "Contract", year: 2026, document_type: "required", is_active: true } },
  }),
  getDocumentSections: async () => ({ success: true, data: [] }),
  deleteDocument: vi.fn(),
  deleteSignature: vi.fn(),
  getRenderedContract: vi.fn(),
  getSignatureDownloadUrl: vi.fn(),
  saveDocumentSections: vi.fn(),
  updateDocumentMetadata: vi.fn(),
}));
vi.mock("@/lib/dustjunkie/reservations", () => ({
  getCampReservations: async () => [],
  findInterestedNotReserved: () => [],
}));
// Isolate legacy payment/email/push imports; calling any replay handler still fails this cutover test.
vi.mock("@/lib/webhooks/givebutter", () => ({
  processGivebutterPayment: mocks.legacy,
  processGivebutterRefundCreated: mocks.legacy,
  processGivebutterTicket: mocks.legacy,
}));
vi.mock("@/app/(portal)/admin/webhooks/WebhookLogsTable", () => ({ WebhookLogsTable: () => null }));
vi.mock("@/app/(portal)/member/summer-camp/pre-signup-view", () => ({ PreSignupView: () => null }));
vi.mock("@/app/(portal)/member/summer-camp/post-signup-view", () => ({ PostSignupView: () => null }));
vi.mock("@/app/(portal)/member/meetings/meeting-rsvp-card", () => ({ MeetingRsvpCard: () => null }));
vi.mock("@/app/(portal)/member/meetings/actions", () => ({ rsvpToMeeting: vi.fn(), cancelRsvp: vi.fn() }));
vi.mock("@/app/(portal)/member/shopping/shopping-list", () => ({ ShoppingList: () => null }));
vi.mock("@/app/(portal)/member/packing/actions", () => ({
  addCustomItem: vi.fn(),
  deleteCustomItem: vi.fn(),
  updateItemStatus: vi.fn(),
}));
vi.mock("@/app/(portal)/member/profile/actions", () => ({ updateAdminNotificationPreferences: vi.fn() }));
vi.mock("@/lib/errors/helpers", async (original) => ({
  ...(await original<typeof import("@/lib/errors/helpers")>()),
  requireAuth: mocks.legacy,
}));
vi.mock("@/lib/cache", () => ({
  invalidate: {
    bikeInterest: vi.fn(),
    memberSummerCamp: vi.fn(),
    adminWebhooks: vi.fn(),
    adminProfiles: vi.fn(),
    adminAccounts: vi.fn(),
    adminApplications: vi.fn(),
  },
}));
vi.mock("@/app/(portal)/member/checklist/actions", () => ({
  addCustomChecklistItem: vi.fn(),
  deleteCustomChecklistItem: vi.fn(),
  toggleChecklistItem: vi.fn(),
  toggleCustomChecklistItem: vi.fn(),
}));
vi.mock("@/app/(portal)/member/checklist/checklist", () => ({ Checklist: () => null }));
vi.mock("@/app/(portal)/admin/shelters/actions", () => ({
  adminAssignToShelter: vi.fn(),
  adminDeleteShelter: vi.fn(),
  adminSetAssignmentStatus: vi.fn(),
  adminTransferOwnership: vi.fn(),
  removeShelterAssignment: vi.fn(),
  updateShelter: vi.fn(),
}));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));
vi.mock("@/components/member/admin-notification-preferences", () => ({ AdminNotificationPreferences: () => null }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/components/admin/shelters-table", () => ({ SheltersTable: () => null }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

beforeEach(() => vi.clearAllMocks());
describe("member-bound page cutover", () => {
  it("renders checklist and derives first-timer eligibility from the member profile", async () => {
    const { default: page } = await import("@/app/(portal)/member/checklist/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.checklist).toHaveBeenCalledWith({ isFirstTimer: true, year: 2027 });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("loads important dates without reading a legacy session", async () => {
    const { default: page } = await import("@/app/(portal)/member/important-dates/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.dates).toHaveBeenCalledWith({ year: 2027 });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("loads shelters for the 2027 active season alongside current member and dues projections", async () => {
    const { default: page } = await import("@/app/(portal)/admin/shelters/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.shelters).toHaveBeenCalledWith(2027);
    expect(mocks.settings).toHaveBeenCalled();
    expect(mocks.members).toHaveBeenCalledWith({
      status: "active",
      includeAllRoles: true,
      sortBy: "name",
      sortOrder: "asc",
      limit: 100,
      offset: 0,
    });
    expect(mocks.dues).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("renders the directory using verified viewer authorization", async () => {
    const { default: page } = await import("@/app/(portal)/member/directory/page");
    await expect(page({ searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
    expect(mocks.directory).toHaveBeenCalledTimes(2);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("renders bike interest using the current member's camp year", async () => {
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.selfProfile).toHaveBeenCalledWith("member", 2027);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("writes bike interest to the member-bound profile operation", async () => {
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    await expect(submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "ebike" })).resolves.toEqual({
      success: true,
      data: { year: 2027 },
    });
    expect(mocks.patch).toHaveBeenCalledWith("member", {
      year: 2027,
      campYear: { wantsBikeRental: true, bikeTypePreference: "ebike" },
    });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("reads bike interest for the event the nudge link names", async () => {
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    mocks.selfProfileDetails.mockResolvedValueOnce({
      campYear: { wantsBikeRental: true, bikeTypePreference: "pedal" },
    });
    await expect(page({ searchParams: Promise.resolve({ eventId: BIKE_EVENT }) })).resolves.toBeTruthy();
    expect(mocks.selfProfileDetails).toHaveBeenCalledWith(undefined, BIKE_EVENT);
    expect(mocks.selfProfile).not.toHaveBeenCalledWith("member", 2027);
  });
  it("round-trips an unmapped, undated event's nudge year through the read and the save", async () => {
    // The query nudgeBikeInterest builds for an event with no year of its own, nudged with year 2031.
    const searchParams = Object.fromEntries(new URLSearchParams(`eventId=${BIKE_EVENT}&year=2031`));
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page({ searchParams: Promise.resolve(searchParams) })).resolves.toBeTruthy();
    expect(mocks.selfProfileDetails).toHaveBeenCalledWith(2031, BIKE_EVENT);

    const { parseBikeInterestScope } = await import("@/app/(portal)/member/bike-interest/scope");
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    const scope = parseBikeInterestScope(searchParams);
    await expect(submitBikeInterest({ wants_bike_rental: false }, scope)).resolves.toMatchObject({ success: true });
    expect(mocks.patch).toHaveBeenCalledWith("member", {
      eventId: BIKE_EVENT,
      year: 2031,
      campYear: { wantsBikeRental: false, bikeTypePreference: null },
    });
  });
  it("reads bike interest for the shell's selected event when the link names no scope", async () => {
    mocks.selection.mockResolvedValueOnce({ kind: "event", eventId: BIKE_EVENT, source: "cookie" } as never);
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page({ searchParams: Promise.resolve({}) })).resolves.toBeTruthy();
    expect(mocks.selfProfileDetails).toHaveBeenCalledWith(undefined, BIKE_EVENT);
    expect(mocks.selfProfile).not.toHaveBeenCalled();
  });
  it("keeps the link's scope without reading the shell's selected event", async () => {
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page({ searchParams: Promise.resolve({ year: "2026" }) })).resolves.toBeTruthy();
    expect(mocks.selfProfile).toHaveBeenCalledWith("member", 2026);
    expect(mocks.selection).not.toHaveBeenCalled();
  });
  it("reads bike interest for the annual year the nudge link names", async () => {
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page({ searchParams: Promise.resolve({ year: "2026" }) })).resolves.toBeTruthy();
    expect(mocks.selfProfile).toHaveBeenCalledWith("member", 2026);
  });
  it("ignores a malformed scope and reads the configured year", async () => {
    const { default: page } = await import("@/app/(portal)/member/bike-interest/page");
    await expect(page({ searchParams: Promise.resolve({ eventId: "not-a-uuid" }) })).resolves.toBeTruthy();
    expect(mocks.selfProfile).toHaveBeenCalledWith("member", 2027);
    expect(mocks.selfProfileDetails).not.toHaveBeenCalled();
  });
  it("saves bike interest to the event the nudge link names", async () => {
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    await expect(submitBikeInterest({ wants_bike_rental: false }, { eventId: BIKE_EVENT })).resolves.toEqual({
      success: true,
      data: { year: null },
    });
    expect(mocks.patch).toHaveBeenCalledWith("member", {
      eventId: BIKE_EVENT,
      campYear: { wantsBikeRental: false, bikeTypePreference: null },
    });
  });
  it("saves bike interest to the annual year the nudge link names", async () => {
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    await expect(submitBikeInterest({ wants_bike_rental: false }, { year: 2026 })).resolves.toEqual({
      success: true,
      data: { year: 2026 },
    });
    expect(mocks.patch).toHaveBeenCalledWith("member", expect.objectContaining({ year: 2026 }));
  });
  it("refuses a malformed bike-interest scope", async () => {
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    const bad = { eventId: "x" } as unknown as { eventId: string };
    await expect(submitBikeInterest({ wants_bike_rental: false }, bad)).resolves.toMatchObject({ success: false });
    expect(mocks.patch).not.toHaveBeenCalled();
  });
  it("renders notification settings without legacy auth", async () => {
    const { default: page } = await import("@/app/(portal)/admin/settings/notifications/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.preferences).toHaveBeenCalledWith("member");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("renders shopping items from the composed packing list", async () => {
    const { default: page } = await import("@/app/(portal)/member/shopping/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.packing).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("loads 2027 active-season meetings and the acting member RSVP without legacy reads", async () => {
    const { default: page } = await import("@/app/(portal)/member/meetings/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.meetings).toHaveBeenCalledWith({ year: 2027 });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("renders summer-camp using the verified member projection", async () => {
    const { default: page } = await import("@/app/(portal)/member/summer-camp/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.summerPage).toHaveBeenCalledWith("member", 2027);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("saves and cancels summer RSVP without legacy or analytics reads", async () => {
    const { submitRSVP, cancelRSVP } = await import("@/app/(portal)/member/summer-camp/actions");
    const form = new FormData();
    form.set("nights_attending", '["2026-07-10"]');
    form.set("notes", "Tent");
    await expect(submitRSVP("event", form)).resolves.toMatchObject({ success: true });
    expect(mocks.summerSubmit).toHaveBeenCalledWith("event", {
      nightsAttending: ["2026-07-10"],
      isDayTripOnly: false,
      dietaryRestrictions: null,
      notes: "Tent",
    });
    await expect(cancelRSVP("rsvp")).resolves.toMatchObject({ success: true });
    expect(mocks.summerCancel).toHaveBeenCalledWith("rsvp");
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("renders admin webhook page without constructing a legacy service client", async () => {
    const { default: page } = await import("@/app/(portal)/admin/webhooks/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.webhookPage).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("enqueues webhook retry/match operations and loads candidates without legacy replay", async () => {
    const actions = await import("@/app/(portal)/admin/webhooks/actions");
    await expect(actions.retryWebhook("log")).resolves.toMatchObject({ success: true });
    await expect(
      actions.matchFailedWebhook("log", { kind: "email", email: "member@test.invalid" }),
    ).resolves.toMatchObject({ success: true });
    await expect(actions.retryAllFailed()).resolves.toEqual({ success: true, data: { queued: 2, failed: 0 } });
    await expect(
      actions.adminRankWebhookCandidates({ firstName: "Camper", lastName: null, phone: null }),
    ).resolves.toEqual([]);
    expect(mocks.webhookRetry).toHaveBeenCalledWith("log");
    expect(mocks.webhookMatch).toHaveBeenCalledWith("log", { kind: "email", email: "member@test.invalid" });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("loads admin bike fleet and interest without constructing a legacy client", async () => {
    const { default: page } = await import("@/app/(portal)/admin/bikes/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.bikes).toHaveBeenCalledWith(2027);
    expect(mocks.interest).toHaveBeenCalledWith(2027);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("loads every bike-interest response through the authenticated facade", async () => {
    const { default: page } = await import("@/app/(portal)/admin/bikes/all-responses/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.interest).toHaveBeenCalledWith(2027);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("reads account review and sends mutations only through the admin-bound API", async () => {
    const actions = await import("@/app/(portal)/admin/accounts/actions");
    await expect(actions.detectDuplicates()).resolves.toEqual([]);
    await expect(actions.getNeedsAttention()).resolves.toEqual([]);
    await expect(actions.getOrphans()).resolves.toEqual([]);
    for (const result of [
      await actions.promoteToActive(["member"]),
      await actions.dismissDuplicate("a", "b"),
      await actions.deleteProfiles(["orphan"]),
      await actions.mergeAccounts("a", "b"),
    ])
      expect(result).toMatchObject({ success: true });
    expect(mocks.accountsOperate).toHaveBeenCalledWith({ action: "merge", primaryId: "a", duplicateId: "b" });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("returns account API rejection without falling back to legacy deletion", async () => {
    mocks.accountsOperate.mockRejectedValueOnce(new Error("Linked accounts cannot be deleted"));
    const { deleteProfiles } = await import("@/app/(portal)/admin/accounts/actions");
    await expect(deleteProfiles(["linked"])).resolves.toMatchObject({ success: false });
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("renders document contracts using camp settings rather than app_config", async () => {
    const { default: page } = await import("@/app/(portal)/admin/documents/[id]/page");
    await expect(page({ params: Promise.resolve({ id: "doc" }) })).resolves.toBeTruthy();
    expect(mocks.settings).toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("loads report event phase dates through the authenticated domain", async () => {
    const { default: page } = await import("@/app/(portal)/admin/reports/meals/page");
    await expect(page()).resolves.toBeTruthy();
    expect(mocks.phases).toHaveBeenCalledWith(2027);
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
  it("returns failed member authentication without trying legacy bike writes", async () => {
    const { requirePlayaosMember } = await import("@/lib/playaos/request");
    vi.mocked(requirePlayaosMember).mockRejectedValueOnce(new Error("Unauthorized"));
    const { submitBikeInterest } = await import("@/app/(portal)/member/bike-interest/actions");
    await expect(submitBikeInterest({ wants_bike_rental: false })).resolves.toMatchObject({ success: false });
    expect(mocks.patch).not.toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });
});
