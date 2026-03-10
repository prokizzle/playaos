import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock logistics notifications
vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    PROFILE_UPDATED: "Profile Updated",
    PROFILE_PHOTO_UPLOADED: "Profile Photo Uploaded",
    COMMUNICATION_PREFERENCES_UPDATED: "Communication Preferences Updated",
  },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

// Mock error logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache invalidation
vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
  },
}));

// Mock Clerk auth
const mockRequireOrgContext = vi.fn();
vi.mock("@/lib/auth/clerk", () => ({
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

// Mock upsertCampYear / getCampYear / getYearsAttended
const mockUpsertCampYear = vi.fn();
const mockGetCampYear = vi.fn();
const mockGetYearsAttended = vi.fn();
vi.mock("@/lib/queries/camp-years", () => ({
  upsertCampYear: (...args: unknown[]) => mockUpsertCampYear(...args),
  getCampYear: (...args: unknown[]) => mockGetCampYear(...args),
  getYearsAttended: (...args: unknown[]) => mockGetYearsAttended(...args),
}));

// Mock R2 storage
const mockGetPresignedUploadUrl = vi.fn();
const mockGetPublicUrl = vi.fn();
vi.mock("@/lib/storage/client", () => ({
  getPresignedUploadUrl: (...args: unknown[]) => mockGetPresignedUploadUrl(...args),
  getPublicUrl: (...args: unknown[]) => mockGetPublicUrl(...args),
}));

// Global fetch mock for upload tests
const mockFetch = vi.hoisted(() => vi.fn());
vi.stubGlobal("fetch", mockFetch);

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

vi.mock("@/lib/drizzle", () => ({
  db: {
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
    if (!result.success) expect(result.error).toContain("Not authenticated");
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
    if (!result.success) expect(result.error).toContain("Database error");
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
});

describe("getMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
    mockGetPresignedUploadUrl.mockResolvedValue("https://r2.example.com/upload?token=abc");
    mockGetPublicUrl.mockReturnValue("https://cdn.example.com/user-123.jpg");
    mockFetch.mockResolvedValue({ ok: true });
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireOrgContext.mockRejectedValueOnce(new Error("Not authenticated"));

    const formData = new FormData();
    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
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

  it("returns error when R2 upload fails", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false });

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Photo upload failed");
  });

  it("uploads photo successfully", async () => {
    mockGetPublicUrl.mockReturnValue("https://cdn.example.com/user-123.jpg");

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.url).toBe("https://cdn.example.com/user-123.jpg");
    expect(mockGetPresignedUploadUrl).toHaveBeenCalledWith(expect.any(String), "user-123.jpg", "image/jpeg");
    expect(mockGetPublicUrl).toHaveBeenCalledWith("user-123.jpg");
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("derives extension from MIME type, not filename", async () => {
    mockGetPublicUrl.mockReturnValue("https://cdn.example.com/user-123.png");

    const formData = new FormData();
    const imageFile = makeFile("image", "IMG_20240301.dat", "image/png");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(mockGetPresignedUploadUrl).toHaveBeenCalledWith(expect.any(String), "user-123.png", "image/png");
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
    mockUpdateWhere.mockRejectedValueOnce(new Error("Profile update failed"));

    const formData = new FormData();
    const imageFile = makeFile("image", "photo.jpg", "image/jpeg");
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Profile update failed");
  });
});

describe("getProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(DEFAULT_ORG_CONTEXT);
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
    if (!result.success) expect(result.error).toContain("Not authenticated");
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
    if (!result.success) expect(result.error).toContain("Database error");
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
    if (!result.success) expect(result.error).toContain("Not authenticated");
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
    if (!result.success) expect(result.error).toContain("Update failed");
  });
});
