/**
 * Member profile Server Actions. `updateProfile` writes the scope the page rendered, through the
 * shared participation writer, never the cookie, the clock or the legacy annual helpers (ADR-132).
 */
import { EventReadOnlyError, ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const m = vi.hoisted(() => ({
  requireOrgContext: vi.fn(),
  requireAdminContext: vi.fn(),
  resolveRendered: vi.fn(),
  allowEvent: vi.fn(),
  writeOwn: vi.fn(),
  preEdit: {} as Record<string, unknown> | undefined,
  loadCapability: vi.fn(),
  logisticsEnabled: vi.fn(),
  notify: vi.fn(),
  invalidateProfile: vi.fn(),
  identify: vi.fn(),
  track: vi.fn(),
  logError: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  updateWhere: vi.fn(),
  upsertCampYear: vi.fn(),
  setMemberEventAttendance: vi.fn(),
  updateMemberCampParticipationDetails: vi.fn(),
  updateMemberEventAttendanceWindow: vi.fn(),
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
  getPublicUrl: vi.fn(),
  setProfilePhoto: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: (...args: unknown[]) => m.requireOrgContext(...args),
  requireAdminContext: (...args: unknown[]) => m.requireAdminContext(...args),
}));
vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: (...args: unknown[]) => m.notify(...args),
}));
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    PROFILE_UPDATED: "Profile Updated",
    PROFILE_PHOTO_UPLOADED: "Profile Photo Uploaded",
    COMMUNICATION_PREFERENCES_UPDATED: "Communication Preferences Updated",
  },
  identifyFromDb: (...args: unknown[]) => m.identify(...args),
  track: (...args: unknown[]) => m.track(...args),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => m.logError(...args) }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { memberProfile: (...args: unknown[]) => m.invalidateProfile(...args) },
}));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { allowEvent: m.allowEvent } }));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: (...args: unknown[]) => m.resolveRendered(...args),
}));
vi.mock("@/lib/write-own-profile", () => ({
  writeOwnProfileForScope: (...args: unknown[]) => m.writeOwn(...args),
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventCapabilityContext: (...args: unknown[]) => m.loadCapability(...args),
  isEventCampLogisticsEnabled: (...args: unknown[]) => m.logisticsEnabled(...args),
}));
// The legacy annual and per-event writers must stay unused by the profile save.
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => m.upsertCampYear(...args),
}));
vi.mock("@playa-os/portal-data/members/event-readiness", () => ({
  setMemberEventAttendance: (...args: unknown[]) => m.setMemberEventAttendance(...args),
  updateMemberCampParticipationDetails: (...args: unknown[]) => m.updateMemberCampParticipationDetails(...args),
  updateMemberEventAttendanceWindow: (...args: unknown[]) => m.updateMemberEventAttendanceWindow(...args),
}));
vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  setProfilePhoto: (...args: unknown[]) => m.setProfilePhoto(...args),
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  deleteFile: (...args: unknown[]) => m.deleteFile(...args),
  uploadFile: (...args: unknown[]) => m.uploadFile(...args),
  getPublicUrl: (...args: unknown[]) => m.getPublicUrl(...args),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => m.findFirst(...args),
        findMany: (...args: unknown[]) => m.findMany(...args),
      },
    },
    update: () => ({ set: () => ({ where: (...args: unknown[]) => m.updateWhere(...args) }) }),
  },
}));

const {
  getMember,
  getProfile,
  getReferrerById,
  searchMembers,
  updateAdminNotificationPreferences,
  updateCommunicationPreferences,
  updateProfile,
  uploadPhoto,
} = await import("./actions");
const { profileToFormData } = await import("./profile-transforms");
const { makeProfile } = await import("./profile-test-factory");

const ORG_CONTEXT = {
  orgId: "org-1",
  profileId: "user-123",
  userId: "user-123",
  supabaseUserId: "sb-1",
  role: "member",
  email: "user@test.com",
};
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Work Weekend" }, 2026);
const MAIN_EVENT = eventScopeFixture({ id: "event-main", name: "Main Burn" }, 2026);
const ANNUAL = { kind: "annual", year: 2026 } as const;
const BASE = { first_name: "Test", last_name: "User" };

type Patch = Record<string, unknown>;

/** The participation patch handed to the shared writer by the last save. */
function writtenPatch(): Patch {
  const call = m.writeOwn.mock.calls.at(-1);
  if (!call) throw new Error("writeOwnProfileForScope was not called");
  return call[3] as Patch;
}

function resolveTo(scope: unknown) {
  m.resolveRendered.mockResolvedValue(scope);
}

beforeEach(() => {
  for (const fn of Object.values(m)) {
    if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
  }
  m.preEdit = {};
  m.requireOrgContext.mockResolvedValue(ORG_CONTEXT);
  m.requireAdminContext.mockResolvedValue({ ...ORG_CONTEXT, role: "admin" });
  m.allowEvent.mockReturnValue(true);
  resolveTo(EVENT_A);
  m.writeOwn.mockImplementation(async (_actor: unknown, _scope: unknown, _update: unknown, patch: Patch) => ({
    preEdit: m.preEdit,
    writtenKeys: Object.keys(patch).filter((key) => patch[key] !== undefined),
  }));
  m.loadCapability.mockResolvedValue({ org: {}, event: {} });
  m.logisticsEnabled.mockReturnValue(true);
  m.updateWhere.mockResolvedValue(undefined);
  m.findFirst.mockResolvedValue(null);
  m.findMany.mockResolvedValue([]);
  m.deleteFile.mockResolvedValue(undefined);
  m.uploadFile.mockResolvedValue({ path: "user-123.jpg" });
  m.getPublicUrl.mockReturnValue("https://cdn.example.com/user-123.jpg");
  m.setProfilePhoto.mockResolvedValue({
    ok: true,
    value: { avatarUrl: "https://cdn.example.com/user-123.jpg", originalUrl: null },
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("updateProfile: scope", () => {
  it("re-authorizes the rendered token for the member's own write, never the cookie", async () => {
    // Act
    const result = await updateProfile(BASE, "event-a");

    // Assert
    expect(result.success).toBe(true);
    expect(m.resolveRendered).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "user-123", role: "member" },
      "event-a",
      "mutate_own",
      { allowEvent: m.allowEvent, access: "write" },
    );
  });

  it("writes event A's participation, not the annual row, on a non-main event", async () => {
    // Act
    await updateProfile(
      { ...BASE, arrival_date: "2026-08-24", departure_date: "2026-09-01", attendance_response: "attending" },
      "event-a",
    );

    // Assert
    expect(m.writeOwn).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "user-123" },
      EVENT_A,
      expect.objectContaining({ firstName: "Test", lastName: "User" }),
      expect.objectContaining({
        arrivalDate: "2026-08-24",
        departureDate: "2026-09-01",
        attendanceResponse: "attending",
      }),
    );
    expect(m.upsertCampYear).not.toHaveBeenCalled();
    expect(m.updateMemberEventAttendanceWindow).not.toHaveBeenCalled();
    expect(m.updateMemberCampParticipationDetails).not.toHaveBeenCalled();
    expect(m.setMemberEventAttendance).not.toHaveBeenCalled();
  });

  it("sends a main-event save to the event scope, where the shared writer mirrors the annual row", async () => {
    // Arrange
    resolveTo(MAIN_EVENT);

    // Act
    await updateProfile({ ...BASE, arrival_date: "2026-08-24", attendance_response: "not_attending" }, "event-main");

    // Assert
    expect(m.writeOwn.mock.calls[0]?.[1]).toBe(MAIN_EVENT);
    expect(writtenPatch()).toMatchObject({ arrivalDate: "2026-08-24", attendanceResponse: "not_attending" });
    expect(m.upsertCampYear).not.toHaveBeenCalled();
  });

  it("keeps a value the page showed from the annual row on the main event (it is sent back, not blanked)", async () => {
    // Arrange: loadProfileForScope carried this value from the annual row; the event has none.
    resolveTo(MAIN_EVENT);
    const profile = makeProfile({ burner_air_arrival_date: "2026-08-22", burner_air_arrival_time: "09:30:00" });

    // Act
    await updateProfile(profileToFormData(profile), "event-main");

    // Assert
    expect(writtenPatch()).toMatchObject({
      burnerAirArrivalDate: "2026-08-22",
      burnerAirArrivalTime: "09:30:00",
    });
  });

  it("writes the rendered annual year under a later clock, and drops attendance", async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
    resolveTo(ANNUAL);

    // Act
    await updateProfile(
      { ...BASE, arrival_date: "2026-08-24", attendance_response: "attending", wants_bike_rental: true },
      "annual:2026",
    );

    // Assert
    expect(m.writeOwn.mock.calls[0]?.[1]).toEqual({ kind: "annual", year: 2026 });
    expect(writtenPatch()).not.toHaveProperty("attendanceResponse");
    expect(writtenPatch()).toMatchObject({ arrivalDate: "2026-08-24", wantsBikeRental: true });
    expect(m.loadCapability).not.toHaveBeenCalled();
  });

  it("refuses a forged or foreign token without writing", async () => {
    // Arrange
    m.resolveRendered.mockRejectedValue(new ForbiddenError("Event is not available"));

    // Act
    const result = await updateProfile(BASE, "event-x");

    // Assert
    expect(result).toMatchObject({ success: false, error: "Event is not available" });
    expect(m.writeOwn).not.toHaveBeenCalled();
    expect(m.invalidateProfile).not.toHaveBeenCalled();
  });

  it("refuses an archived event's token without writing", async () => {
    // Arrange
    m.resolveRendered.mockRejectedValue(new EventReadOnlyError());

    // Act
    const result = await updateProfile(BASE, "event-archived");

    // Assert
    expect(result.success).toBe(false);
    expect(m.writeOwn).not.toHaveBeenCalled();
  });

  it("surfaces a rolled-back save (no visible participation) without notifying or invalidating", async () => {
    // Arrange
    m.preEdit = { arrivalDate: "2026-08-20" };
    m.writeOwn.mockRejectedValue(new ValidationError("You aren't registered for this event"));

    // Act
    const result = await updateProfile({ ...BASE, arrival_date: "2026-08-24" }, "event-a");

    // Assert
    expect(result).toMatchObject({ success: false, error: "You aren't registered for this event" });
    expect(m.notify).not.toHaveBeenCalled();
    expect(m.invalidateProfile).not.toHaveBeenCalled();
  });
});

describe("updateProfile: validation", () => {
  it("rejects an empty first name before resolving the scope", async () => {
    // Act
    const result = await updateProfile({ first_name: "", last_name: "User" }, "event-a");

    // Assert
    expect(result).toMatchObject({ success: false, error: "First name is required" });
    expect(m.resolveRendered).not.toHaveBeenCalled();
  });

  it("rejects an empty last name", async () => {
    // Act
    const result = await updateProfile({ first_name: "Test", last_name: "" }, "event-a");

    // Assert
    expect(result.success).toBe(false);
    expect(m.writeOwn).not.toHaveBeenCalled();
  });

  it.each([
    ["event", "event-a", EVENT_A],
    ["annual", "annual:2026", ANNUAL],
  ])("rejects arrival after departure on the %s path", async (_path, token, scope) => {
    // Arrange
    resolveTo(scope);

    // Act
    const result = await updateProfile({ ...BASE, arrival_date: "2026-09-02", departure_date: "2026-09-01" }, token);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Arrival date must be on or before departure date" });
    expect(m.writeOwn).not.toHaveBeenCalled();
  });

  it.each([
    ["a single-digit month", { arrival_date: "2026-9-30" }],
    [
      "an inverted pair hidden by a non-canonical departure",
      { arrival_date: "2026-10-01", departure_date: "2026-9-30" },
    ],
    ["an impossible day", { departure_date: "2026-02-31" }],
    ["a non-canonical travel date", { burner_air_arrival_date: "2026-8-22" }],
  ])("rejects %s before resolving the scope", async (_case, dates) => {
    // Act
    const result = await updateProfile({ ...BASE, ...dates }, "event-a");

    // Assert
    expect(result).toMatchObject({ success: false, error: "Use a date in YYYY-MM-DD form" });
    expect(m.resolveRendered).not.toHaveBeenCalled();
    expect(m.writeOwn).not.toHaveBeenCalled();
  });

  it("still saves a cleared date field", async () => {
    // Arrange
    resolveTo(EVENT_A);

    // Act
    const result = await updateProfile({ ...BASE, arrival_date: "", departure_date: "2026-09-01" }, "event-a");

    // Assert
    expect(result.success).toBe(true);
    expect(writtenPatch()).toMatchObject({ arrivalDate: null, departureDate: "2026-09-01" });
  });

  it("returns the generic error when the member is not authenticated", async () => {
    // Arrange
    m.requireOrgContext.mockRejectedValue(new Error("Not authenticated"));

    // Act
    const result = await updateProfile(BASE, "event-a");

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
    expect(m.writeOwn).not.toHaveBeenCalled();
  });
});

describe("updateProfile: participation patch", () => {
  it("leaves every camp-details key out on an event with camp logistics off", async () => {
    // Arrange
    m.logisticsEnabled.mockReturnValue(false);

    // Act
    await updateProfile(
      {
        ...BASE,
        arrival_date: "2026-08-24",
        departure_date: "2026-09-01",
        attendance_response: "attending",
        transport_mode: "rv",
        wants_bike_rental: true,
        bike_type_preference: "ebike",
      },
      "event-a",
    );

    // Assert
    expect(m.loadCapability).toHaveBeenCalledWith("org-1", "event-a");
    expect(writtenPatch()).toEqual({
      arrivalDate: "2026-08-24",
      departureDate: "2026-09-01",
      attendanceResponse: "attending",
    });
  });

  it("sends bike interest to the rendered event", async () => {
    // Act
    await updateProfile({ ...BASE, wants_bike_rental: true, bike_type_preference: "pedal" }, "event-a");

    // Assert
    expect(m.writeOwn.mock.calls[0]?.[1]).toBe(EVENT_A);
    expect(writtenPatch()).toMatchObject({ wantsBikeRental: true, bikeTypePreference: "pedal" });
  });

  it("keeps Burner Air and Private Plane values, and sends null for cleared fields", async () => {
    // Act
    await updateProfile(
      {
        ...BASE,
        transport_mode: "burner_air",
        burner_air_arrival_date: "2026-08-22",
        burner_air_arrival_time: "09:30",
        private_plane_departure_date: "2026-09-02",
        departure_transport_mode: "unsure",
        bike_type_preference: undefined,
        container_service: "",
        container_item_count: 0,
        is_strike: false,
      },
      "event-a",
    );

    // Assert
    expect(writtenPatch()).toMatchObject({
      transportMode: "burner_air",
      burnerAirArrivalDate: "2026-08-22",
      burnerAirArrivalTime: "09:30",
      privatePlaneDepartureDate: "2026-09-02",
      departureTransportMode: null,
      bikeTypePreference: null,
      containerService: null,
      containerItemCount: 0,
      isStrike: false,
      burnerBusArrivalDate: null,
    });
  });

  it("never sends attendance the form did not show", async () => {
    // Act
    await updateProfile(BASE, "event-a");

    // Assert
    expect(writtenPatch()).not.toHaveProperty("attendanceResponse");
  });

  it("never sends keys the form does not own (tickets, vehicle pass, shelter wizard)", async () => {
    // Act
    await updateProfile(BASE, "event-a");

    // Assert
    for (const key of ["ticketStatus", "vehiclePassStatus", "hasWillCallTicket", "shelterWizardDone"]) {
      expect(writtenPatch()).not.toHaveProperty(key);
    }
  });

  it("maps profile-only fields, with empty strings as null", async () => {
    // Act
    await updateProfile(
      {
        ...BASE,
        phone: "",
        social_media: { instagram: "@test", twitter: "", tiktok: "", facebook: "" },
        dietary_restrictions: ["vegan"],
      },
      "event-a",
    );

    // Assert
    expect(m.writeOwn.mock.calls[0]?.[2]).toMatchObject({
      phone: null,
      socialMedia: { instagram: "@test", twitter: "", tiktok: "", facebook: "" },
      dietaryRestrictions: ["vegan"],
      directoryNameDisplay: "name",
    });
  });
});

describe("updateProfile: notifications and side effects", () => {
  it("notifies admins of written travel changes against the replaced values, after the write", async () => {
    // Arrange
    m.preEdit = { arrivalDate: "2026-08-20", transportMode: "rv" };

    // Act
    await updateProfile({ ...BASE, arrival_date: "2026-08-24", transport_mode: "rv" }, "event-a");

    // Assert
    expect(m.notify).toHaveBeenCalledWith({
      memberName: "Test User",
      memberId: "user-123",
      changeType: "Travel Details",
      changeDetails: ["Arrival date: 2026-08-20 → 2026-08-24"],
      orgId: "org-1",
    });
    expect(m.writeOwn.mock.invocationCallOrder[0]).toBeLessThan(m.notify.mock.invocationCallOrder[0] ?? 0);
  });

  it("ignores keys the save did not write (camp details with logistics off)", async () => {
    // Arrange
    m.logisticsEnabled.mockReturnValue(false);
    m.preEdit = { arrivalDate: "2026-08-24", transportMode: "rv", isBuildWeek: true };

    // Act
    await updateProfile({ ...BASE, arrival_date: "2026-08-24", transport_mode: "burner_bus" }, "event-a");

    // Assert
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("reports a cleared value and treats false as unset", async () => {
    // Arrange
    m.preEdit = { departureDate: "2026-09-01", isBuildWeek: false, isStrike: true };

    // Act
    await updateProfile({ ...BASE, is_build_week: false, is_strike: false }, "event-a");

    // Assert
    expect(m.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: ["Departure date: 2026-09-01 → not set", "Strike: true → not set"],
      }),
    );
  });

  it("does not notify when nothing travel-related changed", async () => {
    // Arrange
    m.preEdit = { arrivalDate: "2026-08-24" };

    // Act
    await updateProfile({ ...BASE, arrival_date: "2026-08-24" }, "event-a");

    // Assert
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("invalidates, identifies and tracks after a successful save", async () => {
    // Act
    await updateProfile(BASE, "event-a");

    // Assert
    expect(m.invalidateProfile).toHaveBeenCalledTimes(1);
    expect(m.identify).toHaveBeenCalledWith("user-123");
    expect(m.track).toHaveBeenCalledWith("user-123", "Profile Updated");
  });
});

describe("getProfile / getMember", () => {
  it("take no arguments, so the browser cannot pass a scope", () => {
    // Assert
    expect(getProfile.length).toBe(0);
    expect(getMember).toBe(getProfile);
  });

  it("return the member's profile row only", async () => {
    // Arrange
    const row = { id: "user-123", orgId: "org-1", name: "Jane Doe", emailMarketingOptIn: true };
    m.findFirst.mockResolvedValue(row);

    // Act
    const result = await getMember();

    // Assert
    expect(result).toEqual(row);
    expect(m.resolveRendered).not.toHaveBeenCalled();
  });

  it("return null when the profile is not found", async () => {
    // Act
    const result = await getProfile();

    // Assert
    expect(result).toBeNull();
  });

  it("throw when the member is not authenticated", async () => {
    // Arrange
    m.requireOrgContext.mockRejectedValue(new Error("Not authenticated"));

    // Act + Assert
    await expect(getProfile()).rejects.toThrow("Not authenticated");
  });
});

/** Create a File-like object with arrayBuffer() support for jsdom environments. */
function makeFile(content: string | Uint8Array<ArrayBuffer>, name: string, type: string): File {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const file = new File([content], name, { type });
  if (typeof file.arrayBuffer !== "function") {
    Object.defineProperty(file, "arrayBuffer", { value: () => Promise.resolve(bytes.buffer) });
  }
  return file;
}

function makeLargeFile(sizeBytes: number, name: string, type: string): File {
  return makeFile(new Uint8Array(sizeBytes), name, type);
}

function photoForm(file: File): FormData {
  const formData = new FormData();
  formData.append("photo", file);
  return formData;
}

describe("uploadPhoto", () => {
  it("returns error when user is not authenticated", async () => {
    // Arrange
    m.requireOrgContext.mockRejectedValue(new Error("Not authenticated"));

    // Act
    const result = await uploadPhoto(new FormData());

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });

  it("returns error when no file is provided", async () => {
    // Act
    const result = await uploadPhoto(new FormData());

    // Assert
    expect(result).toMatchObject({ success: false, error: "No file selected" });
  });

  it("returns error when file is not an image", async () => {
    // Act
    const result = await uploadPhoto(photoForm(makeFile("hello", "test.txt", "text/plain")));

    // Assert
    expect(result).toMatchObject({ success: false, error: "File must be a JPEG, PNG, or WebP image" });
  });

  it("returns error when file is too large", async () => {
    // Act
    const result = await uploadPhoto(photoForm(makeLargeFile(6 * 1024 * 1024, "large.jpg", "image/jpeg")));

    // Assert
    expect(result).toMatchObject({ success: false, error: "File must be less than 5MB" });
  });

  it("returns error when storage upload fails", async () => {
    // Arrange
    m.uploadFile.mockRejectedValue(new Error("Storage upload failed: bucket not found"));

    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "photo.jpg", "image/jpeg")));

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });

  it("uploads photo successfully", async () => {
    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "photo.jpg", "image/jpeg")));

    // Assert
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://cdn.example.com/user-123.jpg");
    expect(m.uploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.jpg$/),
      expect.any(File),
      "image/jpeg",
    );
    expect(m.setProfilePhoto).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: "org-1",
      profileId: "user-123",
      key: m.uploadFile.mock.calls[0]?.[1],
    });
    expect(m.updateWhere).not.toHaveBeenCalled();
    expect(m.deleteFile).not.toHaveBeenCalled();
  });

  it("uses a fresh key on every upload and delegates cleanup of shared photo references", async () => {
    // Arrange
    const form = photoForm(makeFile("image", "photo.jpg", "image/jpeg"));

    // Act
    await uploadPhoto(form);
    await uploadPhoto(form);

    // Assert
    const keys = m.uploadFile.mock.calls.map((call) => call[1]);
    expect(keys[0]).not.toBe(keys[1]);
    expect(m.setProfilePhoto).toHaveBeenCalledTimes(2);
    expect(m.findFirst).not.toHaveBeenCalled();
    expect(m.deleteFile).not.toHaveBeenCalled();
  });

  it("removes only its new unreferenced upload when the locked update fails", async () => {
    // Arrange
    m.setProfilePhoto.mockResolvedValue({ ok: false, code: "internal", error: "Update failed" });

    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "photo.jpg", "image/jpeg")));

    // Assert
    expect(result.success).toBe(false);
    expect(m.deleteFile).toHaveBeenCalledExactlyOnceWith("photos", m.uploadFile.mock.calls[0]?.[1]);
  });

  it("derives extension from MIME type, not filename", async () => {
    // Arrange
    m.setProfilePhoto.mockResolvedValue({
      ok: true,
      value: { avatarUrl: "https://cdn.example.com/user-123.png", originalUrl: null },
    });

    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "IMG_20240301.dat", "image/png")));

    // Assert
    expect(m.uploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.png$/),
      expect.any(File),
      "image/png",
    );
    expect(result).toMatchObject({ success: true, data: { url: "https://cdn.example.com/user-123.png" } });
  });

  it("rejects unsupported image types like GIF", async () => {
    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "animation.gif", "image/gif")));

    // Assert
    expect(result).toMatchObject({ success: false, error: "File must be a JPEG, PNG, or WebP image" });
  });

  it("returns error when profile update fails after upload", async () => {
    // Arrange
    m.setProfilePhoto.mockResolvedValue({ ok: false, code: "internal", error: "Profile update failed" });

    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "photo.jpg", "image/jpeg")));

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });

  it("uploads webp photo successfully with correct extension", async () => {
    // Arrange
    m.setProfilePhoto.mockResolvedValue({
      ok: true,
      value: { avatarUrl: "https://cdn.example.com/user-123.webp", originalUrl: null },
    });

    // Act
    const result = await uploadPhoto(photoForm(makeFile("image", "photo.webp", "image/webp")));

    // Assert
    expect(m.uploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.webp$/),
      expect.any(File),
      "image/webp",
    );
    expect(result).toMatchObject({ success: true, data: { url: "https://cdn.example.com/user-123.webp" } });
  });

  it("returns error when file has zero size", async () => {
    // Arrange
    const emptyFile = makeFile("", "empty.jpg", "image/jpeg");
    Object.defineProperty(emptyFile, "size", { value: 0 });

    // Act
    const result = await uploadPhoto(photoForm(emptyFile));

    // Assert
    expect(result).toMatchObject({ success: false, error: "No file selected" });
  });
});

describe("searchMembers", () => {
  it("returns empty array when query is shorter than 2 characters", async () => {
    // Act + Assert
    expect(await searchMembers("a")).toEqual([]);
    expect(await searchMembers("")).toEqual([]);
  });

  it("returns formatted results with full name as displayName", async () => {
    // Arrange
    m.findMany.mockResolvedValue([
      { id: "p1", name: "Alice Bob" },
      { id: "p2", name: "Albert Smith" },
    ]);

    // Act
    const result = await searchMembers("al");

    // Assert
    expect(result).toEqual([
      { id: "p1", displayName: "Alice Bob", fullName: "Alice Bob" },
      { id: "p2", displayName: "Albert Smith", fullName: "Albert Smith" },
    ]);
  });

  it("returns empty array when no profiles match", async () => {
    // Arrange
    m.findMany.mockResolvedValue([{ id: "p1", name: "Unrelated Person" }]);

    // Act + Assert
    expect(await searchMembers("xy")).toEqual([]);
  });

  it("filters results by query string (case-insensitive)", async () => {
    // Arrange
    m.findMany.mockResolvedValue([
      { id: "p1", name: "Alice Bob" },
      { id: "p2", name: "Charlie Dave" },
    ]);

    // Act + Assert
    expect(await searchMembers("alice")).toEqual([{ id: "p1", displayName: "Alice Bob", fullName: "Alice Bob" }]);
  });

  it("handles profiles with null or empty names", async () => {
    // Arrange
    m.findMany.mockResolvedValue([
      { id: "p1", name: null },
      { id: "p2", name: "" },
      { id: "p3", name: "Alice Bob" },
    ]);

    // Act + Assert
    expect(await searchMembers("al")).toEqual([{ id: "p3", displayName: "Alice Bob", fullName: "Alice Bob" }]);
  });
});

describe("getReferrerById", () => {
  it("returns null when userId is empty", async () => {
    // Act + Assert
    expect(await getReferrerById("")).toBeNull();
  });

  it("returns null when profile not found", async () => {
    // Act + Assert
    expect(await getReferrerById("unknown-id")).toBeNull();
  });

  it.each([
    ["full name", "Referrer Name", "Referrer Name"],
    ["single-word name", "Madonna", "Madonna"],
    ["null name", null, "Unknown"],
    ["empty name", "", "Unknown"],
  ])("returns the referrer with a %s", async (_case, name, displayName) => {
    // Arrange
    m.findFirst.mockResolvedValue({ id: "ref-1", name });

    // Act
    const result = await getReferrerById("ref-1");

    // Assert
    expect(result).toEqual({ id: "ref-1", displayName, fullName: name });
  });
});

describe("updateCommunicationPreferences", () => {
  it("returns error when not authenticated", async () => {
    // Arrange
    m.requireOrgContext.mockRejectedValue(new Error("Not authenticated"));

    // Act
    const result = await updateCommunicationPreferences(true);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });

  it.each([true, false])("updates the opt-in to %s", async (optIn) => {
    // Act
    const result = await updateCommunicationPreferences(optIn);

    // Assert
    expect(result.success).toBe(true);
    expect(m.updateWhere).toHaveBeenCalled();
    expect(m.track).toHaveBeenCalledWith("user-123", "Communication Preferences Updated", {
      emailMarketingOptIn: optIn,
    });
  });

  it("returns error when DB update fails", async () => {
    // Arrange
    m.updateWhere.mockRejectedValue(new Error("Database error"));

    // Act
    const result = await updateCommunicationPreferences(true);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });
});

describe("updateAdminNotificationPreferences", () => {
  const validPrefs = {
    applications: true,
    payments: false,
    shifts: true,
    logistics: false,
    shiftCoverageAlerts: false,
  };

  it("returns error when not authenticated", async () => {
    // Arrange
    m.requireOrgContext.mockRejectedValue(new Error("Not authenticated"));

    // Act
    const result = await updateAdminNotificationPreferences(validPrefs);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });

  it.each([
    ["a member", { role: "member" }],
    ["a missing profile", null],
    ["a null role", { role: null }],
  ])("refuses %s", async (_case, profile) => {
    // Arrange
    m.findFirst.mockResolvedValue(profile);

    // Act
    const result = await updateAdminNotificationPreferences(validPrefs);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Not authorized" });
    expect(m.updateWhere).not.toHaveBeenCalled();
  });

  it.each(["admin", "super_admin"])("lets %s update prefs", async (role) => {
    // Arrange
    m.findFirst.mockResolvedValue({ role });

    // Act
    const result = await updateAdminNotificationPreferences(validPrefs);

    // Assert
    expect(result.success).toBe(true);
    expect(m.updateWhere).toHaveBeenCalled();
  });

  it("returns error when DB update fails", async () => {
    // Arrange
    m.findFirst.mockResolvedValue({ role: "admin" });
    m.updateWhere.mockRejectedValue(new Error("Update failed"));

    // Act
    const result = await updateAdminNotificationPreferences(validPrefs);

    // Assert
    expect(result).toMatchObject({ success: false, error: "Something went wrong. Please try again." });
  });
});
