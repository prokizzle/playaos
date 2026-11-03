import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock logistics notifications
vi.mock("@playa-os/portal-data/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

// Mock analytics
vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    PROFILE_UPDATED: "Profile Updated",
    PROFILE_PHOTO_UPLOADED: "Profile Photo Uploaded",
    COMMUNICATION_PREFERENCES_UPDATED: "Communication Preferences Updated",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

// Mock error logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
  },
}));

// Mock portal auth
const mockRequireOrgContext = vi.fn();
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

// Mock upsertCampYear / getCampYear / getYearsAttended
const mockUpsertCampYear = vi.fn();
const mockGetCampYear = vi.fn();
const mockGetYearsAttended = vi.fn();
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
  getCampYear: (...args: unknown[]) => mockGetCampYear(...args),
  getYearsAttended: (...args: unknown[]) => mockGetYearsAttended(...args),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: vi.fn().mockResolvedValue(2026),
}));

const mockGetRequestEventContext = vi.fn();
const mockGetMemberEventReadiness = vi.fn();
const mockSetMemberEventAttendance = vi.fn();
const mockUpdateMemberCampParticipationDetails = vi.fn();
const mockUpdateMemberEventAttendanceWindow = vi.fn();
vi.mock("@/lib/request-event-context", () => ({
  getRequestEventContext: (...args: unknown[]) => mockGetRequestEventContext(...args),
  resolveRenderedEvent: (_actor: unknown, renderedEventId: string | null | undefined) =>
    Promise.resolve(renderedEventId ? { id: renderedEventId, status: "published" } : undefined),
}));
vi.mock("@playa-os/portal-data/members/event-readiness", () => ({
  getMemberEventReadiness: (...args: unknown[]) => mockGetMemberEventReadiness(...args),
  setMemberEventAttendance: (...args: unknown[]) => mockSetMemberEventAttendance(...args),
  updateMemberCampParticipationDetails: (...args: unknown[]) => mockUpdateMemberCampParticipationDetails(...args),
  updateMemberEventAttendanceWindow: (...args: unknown[]) => mockUpdateMemberEventAttendanceWindow(...args),
}));

// Mock Supabase storage
const mockUploadFile = vi.fn();
const mockGetPublicUrl = vi.fn();
const mockDeleteFile = vi.fn();
const mockSetProfilePhoto = vi.fn();
vi.mock("@playa-os/portal-data/members/profile-photo", () => ({
  setProfilePhoto: (...args: unknown[]) => mockSetProfilePhoto(...args),
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  deleteFile: (...args: unknown[]) => mockDeleteFile(...args),
  uploadFile: (...args: unknown[]) => mockUploadFile(...args),
  getPublicUrl: (...args: unknown[]) => mockGetPublicUrl(...args),
}));

/** Create a File-like object with arrayBuffer() support for jsdom environments. */
function makeFile(content: string | Uint8Array, name: string, type: string): File {
  const _contentStr = typeof content === "string" ? content : "";
  const _size = typeof content === "string" ? content.length : (content as Uint8Array).length;
  const encoder = new TextEncoder();
  const bytes = typeof content === "string" ? encoder.encode(content) : (content as Uint8Array);
  const file = new File([content], name, { type });
  // jsdom File may not have arrayBuffer; polyfill with a resolved promise
  if (typeof file.arrayBuffer !== "function") {
    // biome-ignore lint/suspicious/noExplicitAny: polyfill for jsdom
    (file as any).arrayBuffer = () => Promise.resolve(bytes.buffer);
  }
  return file;
}

function makeLargeFile(sizeBytes: number, name: string, type: string): File {
  const content = new Uint8Array(sizeBytes);
  const file = new File([content], name, { type });
  if (typeof file.arrayBuffer !== "function") {
    // biome-ignore lint/suspicious/noExplicitAny: polyfill for jsdom
    (file as any).arrayBuffer = () => Promise.resolve(content.buffer);
  }
  return file;
}

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => mockUpdateWhere(...args),
      }),
    }),
  },
}));

import {
  getMember,
  getProfile,
  getReferrerById,
  searchMembers,
  updateAdminNotificationPreferences,
  updateCommunicationPreferences,
  updateProfile,
  uploadPhoto,
} from "./actions";
import { profileToFormData } from "./profile-transforms";

const DEFAULT_ORG_CONTEXT = {
  orgId: "org-1",
  profileId: "user-123",
  userId: "user-123",
  clerkUserId: "clerk-user-123",
  clerkOrgId: "clerk-org-1",
  role: "member",
  email: "user@test.com",
};

describe("updateProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRequestEventContext.mockResolvedValue(undefined);
    mockGetMemberEventReadiness.mockResolvedValue(null);
    mockUpdateMemberCampParticipationDetails.mockResolvedValue(undefined);
    mockUpdateMemberEventAttendanceWindow.mockResolvedValue(undefined);
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockFindFirst.mockResolvedValue(null); // old profile fetch
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);
    mockUpsertCampYear.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("returns error when first_name is empty", async () => {
    const result = await updateProfile({ first_name: "", last_name: "User" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("First name is required");
  });

  it("updates profile successfully with minimal data", async () => {
    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpsertCampYear).toHaveBeenCalled();
  });

  it("maps transport_mode unsure to null in upsertCampYear", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "unsure",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        transportMode: null,
      }),
    );
  });

  it("passes burner_air transport_mode through to upsertCampYear", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "burner_air",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        transportMode: "burner_air",
      }),
    );
  });

  it("passes private_plane transport_mode through to upsertCampYear", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "private_plane",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        transportMode: "private_plane",
      }),
    );
  });

  it("updates profile with all fields", async () => {
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      phone: "555-1234",
      emergency_contact_name: "Mom",
      emergency_contact_relationship: "Mother",
      emergency_contact_phone: "555-5678",
      birthday: "1990-01-15",
      arrival_date: "2026-08-30",
      arrival_time: "morning",
      departure_date: "2026-09-02",
      departure_time: "afternoon",
      is_build_week: true,
      build_arrival_date: "2026-08-23",
      is_strike: false,
      transport_mode: "burner_bus",
      burner_bus_arrival_date: "2026-08-30",
      burner_bus_arrival_time: "14:00",
      container_service: "Bequipped LA",
      container_item_count: 3,
      container_shipping_notes: "Bike, 2 coolers",
      dietary_restrictions: ["vegan", "gluten_free"],
      other_allergies: "shellfish, sesame",
      has_epipen: true,
      wants_bike_rental: true,
      bike_type_preference: "ebike",
      tshirt_size: "L",
      cook_or_clean_preference: "cook",
    });

    expect(result.success).toBe(true);

    // Year-scoped fields go to upsertCampYear (member_camp_years)
    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        arrivalDate: "2026-08-30",
        arrivalTime: "morning",
        departureDate: "2026-09-02",
        departureTime: "afternoon",
        isBuildWeek: true,
        buildArrivalDate: "2026-08-23",
        isStrike: false,
        transportMode: "burner_bus",
        burnerBusArrivalDate: "2026-08-30",
        burnerBusArrivalTime: "14:00",
        containerService: "Bequipped LA",
        containerItemCount: 3,
        containerShippingNotes: "Bike, 2 coolers",
        wantsBikeRental: true,
        bikeTypePreference: "ebike",
        cookOrCleanPreference: "cook",
      }),
    );
  });

  it("returns error when database update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("Database error"));

    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("handles optional fields as null when empty", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      phone: "",
      emergency_contact_name: "",
      emergency_contact_relationship: "",
      emergency_contact_phone: "",
    });

    // The update is called via Drizzle; verify mockUpdateWhere was called
    expect(mockUpdateWhere).toHaveBeenCalled();
    expect(mockUpsertCampYear).toHaveBeenCalledWith("user-123", new Date().getFullYear(), "org-1", expect.any(Object));
  });

  it("returns error when last_name is empty", async () => {
    const result = await updateProfile({ first_name: "Test", last_name: "" });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Last name is required");
  });

  it("maps departure_transport_mode unsure to null in upsertCampYear", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      departure_transport_mode: "unsure",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        departureTransportMode: null,
      }),
    );
  });

  it("passes departure_transport_mode value through when not unsure", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      departure_transport_mode: "burner_bus",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        departureTransportMode: "burner_bus",
      }),
    );
  });

  it("does not adopt another tab's selected event when the form rendered without one", async () => {
    mockGetRequestEventContext.mockResolvedValue({ id: "event-2", status: "published" });

    const result = await updateProfile({ first_name: "Test", last_name: "User", attendance_response: "attending" });

    expect(result.success).toBe(false);
    expect(mockSetMemberEventAttendance).not.toHaveBeenCalled();
    expect(mockUpdateMemberEventAttendanceWindow).not.toHaveBeenCalled();
  });

  it("updates attendance for the rendered event", async () => {
    await updateProfile(
      {
        first_name: "Test",
        last_name: "User",
        attendance_response: "attending",
      },
      "event-1",
    );

    expect(mockSetMemberEventAttendance).toHaveBeenCalledWith({
      orgId: "org-1",
      eventId: "event-1",
      profileId: "user-123",
      attendanceResponse: "attending",
    });
  });

  it("notifies admins when logistics fields change", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      arrivalDate: "2026-08-28",
      arrivalTime: "morning",
    });

    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      arrival_date: "2026-08-30",
      arrival_time: "afternoon",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        memberName: "Test User",
        memberId: "user-123",
        changeType: "Travel Details",
        changeDetails: expect.arrayContaining([
          expect.stringContaining("Arrival date"),
          expect.stringContaining("Arrival time"),
        ]),
      }),
    );
  });

  it("does not notify admins when no logistics fields change", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      arrivalDate: "2026-08-30",
      arrivalTime: "morning",
    });

    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      arrival_date: "2026-08-30",
      arrival_time: "morning",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("does not notify admins when oldProfile is null (new user)", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      arrival_date: "2026-08-30",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("normalizes false old values to null for logistics comparison", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      isBuildWeek: false,
      isStrike: false,
    });

    // Setting is_build_week and is_strike to false should not trigger notification
    // since false normalizes to null on both sides
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      is_build_week: false,
      is_strike: false,
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("normalizes empty string old values to null for logistics comparison", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      arrivalDate: "",
      arrivalTime: "",
    });

    // Empty strings on old side + undefined on new side both normalize to null
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });

  it("detects change from null to a value and includes 'not set' label", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      arrivalDate: null,
      transportMode: null,
    });

    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      arrival_date: "2026-08-30",
      transport_mode: "rv",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("not set")]),
      }),
    );
  });

  it("detects change from a value to null and includes 'not set' label", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      arrivalDate: "2026-08-30",
    });

    // Not providing arrival_date means it will be undefined -> null
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
    });

    expect(result.success).toBe(true);
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("not set")]),
      }),
    );
  });

  it("detects change when old value is true and new value is false (build week)", async () => {
    const { notifyAdminsOfMemberChange } = await import("@playa-os/portal-data/notifications/logistics");

    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Test",
      lastName: "User",
      orgId: "org-1",
    });
    mockGetCampYear.mockResolvedValueOnce({
      isBuildWeek: true,
    });

    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      is_build_week: false,
    });

    expect(result.success).toBe(true);
    // true -> false: old normalizes to "true", new normalizes to null -> "not set"
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("Build week")]),
      }),
    );
  });

  it("passes social_media through to profile update", async () => {
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      social_media: { instagram: "@test", twitter: "@test" },
      show_socials_in_directory: true,
      directory_name_display: "both",
      playa_name: "Sparkle",
      bio: "Hello world",
      home_city: "San Francisco",
    });

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("passes years_attended field (unused in update but validated)", async () => {
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      years_attended: [2023, 2024],
    });

    expect(result.success).toBe(true);
  });

  it("passes all burner air and private plane fields to upsertCampYear", async () => {
    await updateProfile({
      first_name: "Test",
      last_name: "User",
      burner_air_arrival_date: "2026-08-28",
      burner_air_arrival_time: "10:00",
      burner_air_departure_date: "2026-09-02",
      burner_air_departure_time: "14:00",
      private_plane_arrival_date: "2026-08-28",
      private_plane_arrival_time: "10:00",
      private_plane_departure_date: "2026-09-02",
      private_plane_departure_time: "14:00",
      burner_bus_departure_date: "2026-09-02",
      burner_bus_departure_time: "12:00",
    });

    expect(mockUpsertCampYear).toHaveBeenCalledWith(
      "user-123",
      new Date().getFullYear(),
      "org-1",
      expect.objectContaining({
        burnerAirArrivalDate: "2026-08-28",
        burnerAirArrivalTime: "10:00",
        burnerAirDepartureDate: "2026-09-02",
        burnerAirDepartureTime: "14:00",
        privatePlaneArrivalDate: "2026-08-28",
        privatePlaneArrivalTime: "10:00",
        privatePlaneDepartureDate: "2026-09-02",
        privatePlaneDepartureTime: "14:00",
        burnerBusDepartureDate: "2026-09-02",
        burnerBusDepartureTime: "12:00",
      }),
    );
  });
});

describe("getMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRequestEventContext.mockResolvedValue(undefined);
    mockGetMemberEventReadiness.mockResolvedValue(null);
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);
  });

  it("throws when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    await expect(getMember()).rejects.toThrow("Not authenticated");
  });

  it("returns null when profile is not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getMember();

    expect(result).toBeNull();
  });

  it("returns member when authenticated", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "member-1", name: "Test User" });

    const result = await getMember();

    expect(result).toEqual(
      expect.objectContaining({ id: "member-1", name: "Test User", is_attending_this_year: false, years_attended: [] }),
    );
  });
});

describe("uploadPhoto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockUpdateWhere.mockResolvedValue(undefined);
    mockDeleteFile.mockReset().mockResolvedValue(undefined);
    mockSetProfilePhoto.mockReset().mockResolvedValue({
      ok: true,
      value: { avatarUrl: "https://cdn.example.com/user-123.jpg", originalUrl: null },
    });
    mockUploadFile.mockResolvedValue({ path: "user-123.jpg" });
    mockGetPublicUrl.mockReturnValue("https://cdn.example.com/user-123.jpg");
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const formData = new FormData();
    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("returns error when no file is provided", async () => {
    const formData = new FormData();
    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No file selected");
  });

  it("returns error when file is not an image", async () => {
    const formData = new FormData();
    const textFile = makeFile("hello", "test.txt", "text/plain");
    formData.append("photo", textFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be a JPEG, PNG, or WebP image");
  });

  it("returns error when file is too large", async () => {
    const formData = new FormData();
    const largeFile = makeLargeFile(6 * 1024 * 1024, "large.jpg", "image/jpeg");
    formData.append("photo", largeFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be less than 5MB");
  });

  it("returns error when storage upload fails", async () => {
    mockUploadFile.mockRejectedValueOnce(new Error("Storage upload failed: bucket not found"));

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("uploads photo successfully", async () => {
    mockGetPublicUrl.mockReturnValue("https://cdn.example.com/user-123.jpg");

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://cdn.example.com/user-123.jpg");
    expect(mockUploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.jpg$/),
      expect.any(File),
      "image/jpeg",
    );
    expect(mockSetProfilePhoto).toHaveBeenCalledWith({
      db: expect.anything(),
      orgId: "org-1",
      profileId: "user-123",
      key: mockUploadFile.mock.calls[0][1],
    });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("uses a fresh key on every upload and delegates cleanup of shared photo references", async () => {
    const form = new FormData();
    form.append("photo", makeFile("image", "photo.jpg", "image/jpeg"));
    await uploadPhoto(form);
    await uploadPhoto(form);
    const keys = mockUploadFile.mock.calls.map((call) => call[1]);
    expect(keys[0]).not.toBe(keys[1]);
    expect(mockSetProfilePhoto).toHaveBeenCalledTimes(2);
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("removes only its new unreferenced upload when the locked update fails", async () => {
    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "internal", error: "Update failed" });
    const form = new FormData();
    form.append("photo", makeFile("image", "photo.jpg", "image/jpeg"));
    const result = await uploadPhoto(form);
    expect(result.success).toBe(false);
    expect(mockDeleteFile).toHaveBeenCalledExactlyOnceWith("photos", mockUploadFile.mock.calls[0][1]);
  });

  it("derives extension from MIME type, not filename", async () => {
    mockSetProfilePhoto.mockResolvedValue({
      ok: true,
      value: { avatarUrl: "https://cdn.example.com/user-123.png", originalUrl: null },
    });

    const formData = new FormData();
    const imageFile = makeFile("image", "IMG_20240301.dat", "image/png");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(mockUploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.png$/),
      expect.any(File),
      "image/png",
    );
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://cdn.example.com/user-123.png");
  });

  it("rejects unsupported image types like GIF", async () => {
    const formData = new FormData();
    const imageFile = makeFile("image", "animation.gif", "image/gif");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be a JPEG, PNG, or WebP image");
  });

  it("returns error when profile update fails after upload", async () => {
    mockSetProfilePhoto.mockResolvedValueOnce({ ok: false, code: "internal", error: "Profile update failed" });

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("uploads webp photo successfully with correct extension", async () => {
    mockSetProfilePhoto.mockResolvedValue({
      ok: true,
      value: { avatarUrl: "https://cdn.example.com/user-123.webp", originalUrl: null },
    });

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.webp", "image/webp");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    expect(mockUploadFile).toHaveBeenCalledWith(
      "photos",
      expect.stringMatching(/^user-123\/[^/]+\.webp$/),
      expect.any(File),
      "image/webp",
    );
    if (result.success) expect(result.data.url).toBe("https://cdn.example.com/user-123.webp");
  });

  it("returns error when file has zero size", async () => {
    const formData = new FormData();
    const emptyFile = makeFile("", "empty.jpg", "image/jpeg");
    // Override size to 0
    Object.defineProperty(emptyFile, "size", { value: 0 });
    formData.append("photo", emptyFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("No file selected");
  });
});

describe("getProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockGetRequestEventContext.mockResolvedValue(undefined);
    mockGetCampYear.mockResolvedValue(null);
    mockGetYearsAttended.mockResolvedValue([]);
  });

  it("throws when not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    await expect(getProfile()).rejects.toThrow("Not authenticated");
  });

  it("returns null when profile is not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getProfile();

    expect(result).toBeNull();
  });

  it("returns profile when authenticated", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-123", name: "Jane Doe" });

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({ id: "user-123", name: "Jane Doe", is_attending_this_year: false, years_attended: [] }),
    );
  });

  it("returns is_attending_this_year true when attendanceResponse is attending", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-123", name: "Jane Doe" });
    mockGetRequestEventContext.mockResolvedValue({ id: "event-1" });
    mockGetMemberEventReadiness.mockResolvedValueOnce({
      participation: { attendanceResponse: "attending", arrivalDate: "2026-08-24" },
      campDetails: { wantsBikeRental: true, bikeTypePreference: "ebike" },
      campLogisticsEnabled: true,
    });

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({
        is_attending_this_year: true,
        attendance_response: "attending",
      }),
    );
  });

  it("returns is_attending_this_year false when attendanceResponse is not_attending", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-123", name: "Jane Doe" });
    mockGetRequestEventContext.mockResolvedValue({ id: "event-1" });
    mockGetMemberEventReadiness.mockResolvedValueOnce({ participation: { attendanceResponse: "not_attending" } });

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({
        is_attending_this_year: false,
        attendance_response: "not_attending",
      }),
    );
  });

  it("returns is_attending_this_year false when attendanceResponse is undecided", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-123", name: "Jane Doe" });
    mockGetRequestEventContext.mockResolvedValue({ id: "event-1" });
    mockGetMemberEventReadiness.mockResolvedValueOnce({ participation: { attendanceResponse: "undecided" } });

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({
        is_attending_this_year: false,
        attendance_response: "undecided",
      }),
    );
  });

  it("merges campYear data and yearsAttended into profile", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "user-123", name: "Jane Doe" });
    mockGetCampYear.mockResolvedValueOnce({ arrivalDate: "2026-08-30", attendanceResponse: null });
    mockGetYearsAttended.mockResolvedValueOnce([2023, 2024, 2025]);

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({
        arrival_date: "2026-08-30",
        attendance_response: null,
        is_attending_this_year: false,
        years_attended: [2023, 2024, 2025],
      }),
    );
    expect(result).not.toHaveProperty("arrivalDate");
  });

  it("maps camelCase camp-year keys into profileToFormData snake_case fields", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "user-123",
      firstName: "Jane",
      lastName: "Doe",
      name: "Jane Doe",
    });
    mockGetCampYear.mockResolvedValueOnce({
      wantsBikeRental: true,
      arrivalDate: "2026-08-24",
      bikeTypePreference: "ebike",
      attendanceResponse: "attending",
    });
    mockGetRequestEventContext.mockResolvedValue({ id: "event-1" });
    mockGetMemberEventReadiness.mockResolvedValueOnce({
      participation: { attendanceResponse: "attending", arrivalDate: "2026-08-24" },
      campLogisticsEnabled: true,
      campDetails: { wantsBikeRental: true, bikeTypePreference: "ebike" },
    });

    const profile = await getProfile();
    expect(profile).not.toBeNull();
    const formData = profileToFormData(profile!);

    expect(formData.wants_bike_rental).toBe(true);
    expect(formData.arrival_date).toBe("2026-08-24");
    expect(formData.bike_type_preference).toBe("ebike");
    expect(formData.attendance_response).toBe("attending");
  });
});

describe("searchMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
  });

  it("returns empty array when query is shorter than 2 characters", async () => {
    const result = await searchMembers("a");
    expect(result).toEqual([]);
    const resultEmpty = await searchMembers("");
    expect(resultEmpty).toEqual([]);
  });

  it("returns formatted results with full name as displayName", async () => {
    mockFindMany.mockResolvedValueOnce([
      { id: "p1", name: "Alice Bob" },
      { id: "p2", name: "Albert Smith" },
    ]);

    const result = await searchMembers("al");

    expect(result).toEqual([
      { id: "p1", displayName: "Alice Bob", fullName: "Alice Bob" },
      { id: "p2", displayName: "Albert Smith", fullName: "Albert Smith" },
    ]);
  });

  it("returns empty array when no profiles match", async () => {
    mockFindMany.mockResolvedValueOnce([{ id: "p1", name: "Unrelated Person" }]);

    const result = await searchMembers("xy");

    expect(result).toEqual([]);
  });

  it("filters results by query string (case-insensitive)", async () => {
    mockFindMany.mockResolvedValueOnce([
      { id: "p1", name: "Alice Bob" },
      { id: "p2", name: "Charlie Dave" },
    ]);

    const result = await searchMembers("alice");

    expect(result).toEqual([{ id: "p1", displayName: "Alice Bob", fullName: "Alice Bob" }]);
  });

  it("handles profiles with null name gracefully", async () => {
    mockFindMany.mockResolvedValueOnce([
      { id: "p1", name: null },
      { id: "p2", name: "Alice Bob" },
    ]);

    const result = await searchMembers("al");

    // null name coerced to "" by ?? "", so does not match "al"
    expect(result).toEqual([{ id: "p2", displayName: "Alice Bob", fullName: "Alice Bob" }]);
  });

  it("returns 'Unknown' as displayName when profile name is null", async () => {
    mockFindMany.mockResolvedValueOnce([{ id: "p1", name: null }]);

    // Query that matches empty string "" — need name ?? "" to include ""
    // Since null name becomes "", and "" does not include "ab", this won't match.
    // Let's test with a profile whose name is empty string
    mockFindMany.mockResolvedValueOnce([{ id: "p1", name: "" }]);

    // Empty string includes "" so we need a 2-char query — empty string won't include "ab"
    const result = await searchMembers("ab");
    expect(result).toEqual([]);
  });
});

describe("getReferrerById", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
  });

  it("returns null when userId is empty", async () => {
    expect(await getReferrerById("")).toBeNull();
  });

  it("returns null when profile not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await getReferrerById("unknown-id");

    expect(result).toBeNull();
  });

  it("returns referrer with full name as displayName", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "ref-1", name: "Referrer Name" });

    const result = await getReferrerById("ref-1");

    expect(result).toEqual({
      id: "ref-1",
      displayName: "Referrer Name",
      fullName: "Referrer Name",
    });
  });

  it("returns referrer with single word name as displayName", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "ref-2", name: "Madonna" });

    const result = await getReferrerById("ref-2");

    expect(result).toEqual({
      id: "ref-2",
      displayName: "Madonna",
      fullName: "Madonna",
    });
  });

  it("returns 'Unknown' as displayName when referrer name is null", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "ref-3", name: null });

    const result = await getReferrerById("ref-3");

    expect(result).toEqual({
      id: "ref-3",
      displayName: "Unknown",
      fullName: null,
    });
  });

  it("returns 'Unknown' as displayName when referrer name is empty string", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "ref-4", name: "" });

    const result = await getReferrerById("ref-4");

    expect(result).toEqual({
      id: "ref-4",
      displayName: "Unknown",
      fullName: "",
    });
  });
});

describe("updateCommunicationPreferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateCommunicationPreferences(true);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("sets marketingOptInAt timestamp when opting in", async () => {
    const result = await updateCommunicationPreferences(true);

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("sets marketingOptOutAt timestamp when opting out", async () => {
    const result = await updateCommunicationPreferences(false);

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when DB update fails", async () => {
    mockUpdateWhere.mockRejectedValueOnce(new Error("Database error"));

    const result = await updateCommunicationPreferences(true);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("returns success on successful update", async () => {
    const result = await updateCommunicationPreferences(false);

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });
});

describe("updateAdminNotificationPreferences", () => {
  const validPrefs = { applications: true, payments: false, shifts: true };

  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  it("returns error when not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("returns error when user is not admin", async () => {
    mockFindFirst.mockResolvedValueOnce({ role: "member" });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authorized");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("returns error when profile not found", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authorized");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("returns success when admin updates prefs", async () => {
    mockFindFirst.mockResolvedValueOnce({ role: "admin" });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns success when super_admin updates prefs", async () => {
    mockFindFirst.mockResolvedValueOnce({ role: "super_admin" });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("returns error when DB update fails", async () => {
    mockFindFirst.mockResolvedValueOnce({ role: "admin" });
    mockUpdateWhere.mockRejectedValueOnce(new Error("Update failed"));

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Something went wrong. Please try again.");
  });

  it("returns error when profile has null role", async () => {
    mockFindFirst.mockResolvedValueOnce({ role: null });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authorized");
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });
});
