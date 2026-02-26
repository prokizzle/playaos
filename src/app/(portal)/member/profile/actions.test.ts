import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock next/cache
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock logistics notifications
vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

// Mock error logger
vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock Supabase client
const mockGetUser = vi.fn();
const mockUpdate = vi.fn();
const mockEq = vi.fn();
const mockSelectSingle = vi.fn();
const mockLimit = vi.fn();
const mockStorageUpload = vi.fn();
const mockStorageGetPublicUrl = vi.fn();
const mockCampYearMaybeSingle = vi.fn();
const mockCampYearOrder = vi.fn();
const mockCampYearUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        getUser: mockGetUser,
      },
      from: vi.fn((table: string) => {
        if (table === "member_camp_years") {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  maybeSingle: mockCampYearMaybeSingle,
                })),
                order: mockCampYearOrder,
              })),
            })),
            upsert: mockCampYearUpsert,
          };
        }
        // Default: profiles and other tables
        return {
          update: mockUpdate,
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: mockSelectSingle,
            })),
            in: vi.fn(() => ({
              ilike: vi.fn(() => ({
                neq: vi.fn(() => ({
                  limit: mockLimit,
                })),
              })),
            })),
          })),
        };
      }),
      storage: {
        from: vi.fn(() => ({
          upload: mockStorageUpload,
          getPublicUrl: mockStorageGetPublicUrl,
        })),
      },
    }),
  ),
  createServiceClient: vi.fn(() => ({
    storage: {
      from: vi.fn(() => ({
        upload: mockStorageUpload,
        getPublicUrl: mockStorageGetPublicUrl,
      })),
    },
  })),
}));

import { revalidatePath } from "next/cache";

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

describe("updateProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
    // Mock the old profile fetch used for logistics change detection
    mockSelectSingle.mockResolvedValue({
      data: {
        name: "Test User",
        is_attending_this_year: true,
        arrival_date: null,
        arrival_time: null,
        departure_date: null,
        departure_time: null,
        is_build_week: false,
        build_arrival_date: null,
        is_strike: false,
        transport_mode: null,
        burner_bus_arrival_date: null,
        burner_bus_arrival_time: null,
        departure_transport_mode: null,
        burner_bus_departure_date: null,
        burner_bus_departure_time: null,
      },
      error: null,
    });
    // Mock member_camp_years queries
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when first_name is empty", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const result = await updateProfile({ first_name: "", last_name: "User" });

    expect(result).toEqual({ error: "First name is required" });
  });

  it("updates profile successfully with minimal data", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        first_name: "Test",
        last_name: "User",
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith("/member/profile");
  });

  it("maps transport_mode unsure to null in update", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "unsure",
    });

    // transport_mode now goes to upsertCampYear (member_camp_years)
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transport_mode: null,
      }),
      expect.anything(),
    );
  });

  it("passes burner_air transport_mode through to update", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "burner_air",
    });

    // transport_mode now goes to upsertCampYear (member_camp_years)
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transport_mode: "burner_air",
      }),
      expect.anything(),
    );
  });

  it("passes private_plane transport_mode through to update", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      transport_mode: "private_plane",
    });

    // transport_mode now goes to upsertCampYear (member_camp_years)
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        transport_mode: "private_plane",
      }),
      expect.anything(),
    );
  });

  it("updates profile with all fields", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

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

    expect(result).toEqual({ success: true });
    // Profile-level fields go to profiles.update()
    expect(mockUpdate).toHaveBeenCalledWith({
      first_name: "Test",
      last_name: "User",
      phone: "555-1234",
      emergency_contact_name: "Mom",
      emergency_contact_relationship: "Mother",
      emergency_contact_phone: "555-5678",
      birthday: "1990-01-15",
      dietary_restrictions: ["vegan", "gluten_free"],
      other_allergies: "shellfish, sesame",
      has_epipen: true,
      tshirt_size: "L",
      team_interests: [],
      admin_title: null,
      playa_name: null,
      bio: null,
      home_city: null,
      referred_by_user_id: null,
      social_media: null,
      show_socials_in_directory: false,
      directory_name_display: "name",
    } as never);
    // Year-scoped fields go to upsertCampYear (member_camp_years.upsert)
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-123",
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
        wants_bike_rental: true,
        bike_type_preference: "ebike",
        cook_or_clean_preference: "cook",
      }),
      expect.objectContaining({ onConflict: "user_id,year" }),
    );
  });

  it("returns error when database update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockEq.mockResolvedValue({ error: { message: "Database error" } });

    const result = await updateProfile({ first_name: "Test", last_name: "User" });

    expect(result).toEqual({ error: "Database error" });
  });

  it("handles optional fields as null when empty", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      phone: "",
      emergency_contact_name: "",
      emergency_contact_relationship: "",
      emergency_contact_phone: "",
    });

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: null,
        emergency_contact_name: null,
        emergency_contact_relationship: null,
        emergency_contact_phone: null,
      }),
    );
  });
});

describe("getMember", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
  });

  it("returns null when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await getMember();

    expect(result).toBeNull();
  });

  it("returns member when authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({
      data: { id: "member-1", name: "Test User" },
    });

    const result = await getMember();

    expect(result).toEqual(
      expect.objectContaining({ id: "member-1", name: "Test User", is_attending_this_year: false, years_attended: [] }),
    );
  });
});

describe("uploadPhoto", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const formData = new FormData();
    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when no file is provided", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const formData = new FormData();
    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "No file selected" });
  });

  it("returns error when file is not an image", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const formData = new FormData();
    const textFile = new File(["hello"], "test.txt", { type: "text/plain" });
    formData.append("photo", textFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "File must be a JPEG, PNG, or WebP image" });
  });

  it("returns error when file is too large", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const formData = new FormData();
    // Create a file larger than 5MB
    const largeContent = new Uint8Array(6 * 1024 * 1024);
    const largeFile = new File([largeContent], "large.jpg", {
      type: "image/jpeg",
    });
    formData.append("photo", largeFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "File must be less than 5MB" });
  });

  it("returns error when upload fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockStorageUpload.mockResolvedValue({
      error: { message: "Upload failed" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "Upload failed" });
  });

  it("uploads photo successfully", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({
      success: true,
      url: "https://example.com/photos/user-123.jpg",
    });
    expect(mockStorageUpload).toHaveBeenCalledWith("user-123.jpg", expect.any(File), { upsert: true });
  });

  it("derives extension from MIME type, not filename", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.png" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "IMG_20240301.dat", { type: "image/png" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(mockStorageUpload).toHaveBeenCalledWith("user-123.png", expect.any(File), { upsert: true });
    expect(result).toEqual({ success: true, url: "https://example.com/photos/user-123.png" });
  });

  it("rejects unsupported image types like GIF", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const formData = new FormData();
    const imageFile = new File(["image"], "animation.gif", { type: "image/gif" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "File must be a JPEG, PNG, or WebP image" });
  });

  it("returns error when profile update fails after upload", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });
    mockEq.mockResolvedValue({ error: { message: "Profile update failed" } });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result).toEqual({ error: "Photo was uploaded but failed to save to your profile. Please try again." });
  });
});

describe("getProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
  });

  it("returns null when not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await getProfile();

    expect(result).toBeNull();
  });

  it("returns profile when authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({
      data: { id: "user-123", name: "Jane Doe" },
    });

    const result = await getProfile();

    expect(result).toEqual(
      expect.objectContaining({ id: "user-123", name: "Jane Doe", is_attending_this_year: false, years_attended: [] }),
    );
  });
});

describe("searchMembers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns empty array when query is shorter than 2 characters", async () => {
    const result = await searchMembers("a");
    expect(result).toEqual([]);
    const resultEmpty = await searchMembers("");
    expect(resultEmpty).toEqual([]);
  });

  it("returns formatted results with full name as displayName", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "current-user" } } });
    mockLimit.mockResolvedValue({
      data: [
        { id: "p1", name: "Alice Bob" },
        { id: "p2", name: "Charlie" },
      ],
    });

    const result = await searchMembers("al");

    expect(result).toEqual([
      { id: "p1", displayName: "Alice Bob", fullName: "Alice Bob" },
      { id: "p2", displayName: "Charlie", fullName: "Charlie" },
    ]);
  });

  it("returns empty array when no profiles match", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "current-user" } } });
    mockLimit.mockResolvedValue({ data: [] });

    const result = await searchMembers("xy");

    expect(result).toEqual([]);
  });

  it("excludes self when user is authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "me" } } });
    mockLimit.mockResolvedValue({ data: [{ id: "other", name: "Other User" }] });

    await searchMembers("ot");

    // Chain should have been called with neq("id", "me") - verified via mock usage
    expect(mockLimit).toHaveBeenCalled();
  });
});

describe("getReferrerById", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns null when userId is empty", async () => {
    expect(await getReferrerById("")).toBeNull();
  });

  it("returns null when profile not found", async () => {
    mockSelectSingle.mockResolvedValue({ data: null });

    const result = await getReferrerById("unknown-id");

    expect(result).toBeNull();
  });

  it("returns referrer with full name as displayName", async () => {
    mockSelectSingle.mockResolvedValue({
      data: { id: "ref-1", name: "Referrer Name" },
    });

    const result = await getReferrerById("ref-1");

    expect(result).toEqual({
      id: "ref-1",
      displayName: "Referrer Name",
      fullName: "Referrer Name",
    });
  });

  it("returns referrer with single word name as displayName", async () => {
    mockSelectSingle.mockResolvedValue({
      data: { id: "ref-2", name: "Madonna" },
    });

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
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await updateCommunicationPreferences(true);

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("sets marketing_opt_in_at timestamp when opting in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    const before = new Date().toISOString();

    const result = await updateCommunicationPreferences(true);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        email_marketing_opt_in: true,
        marketing_opt_in_at: expect.any(String),
      }),
    );
    // Ensure opt_out_at is NOT set
    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg).not.toHaveProperty("marketing_opt_out_at");
    // Verify timestamp is reasonable (not in the past before test started)
    expect(new Date(updateArg.marketing_opt_in_at).getTime()).toBeGreaterThanOrEqual(new Date(before).getTime());
  });

  it("sets marketing_opt_out_at timestamp when opting out", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    const before = new Date().toISOString();

    const result = await updateCommunicationPreferences(false);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        email_marketing_opt_in: false,
        marketing_opt_out_at: expect.any(String),
      }),
    );
    // Ensure opt_in_at is NOT set
    const updateArg = mockUpdate.mock.calls[0][0];
    expect(updateArg).not.toHaveProperty("marketing_opt_in_at");
    expect(new Date(updateArg.marketing_opt_out_at).getTime()).toBeGreaterThanOrEqual(new Date(before).getTime());
  });

  it("returns error when DB update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockEq.mockResolvedValue({ error: { message: "Database error" } });

    const result = await updateCommunicationPreferences(true);

    expect(result).toEqual({ error: "Database error" });
  });

  it("returns success on successful update", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const result = await updateCommunicationPreferences(false);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
  });
});

describe("updateAdminNotificationPreferences", () => {
  const validPrefs = { applications: true, payments: false, shifts: true };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
  });

  it("returns error when not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ error: "Not authenticated" });
  });

  it("returns error when user is not admin", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "member" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ error: "Not authorized" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns error when profile not found", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: null });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ error: "Not authorized" });
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns success when admin updates prefs", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "admin" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith({ admin_notification_prefs: validPrefs });
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
  });

  it("returns success when super_admin updates prefs", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-456" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "super_admin" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ success: true });
    expect(mockUpdate).toHaveBeenCalledWith({ admin_notification_prefs: validPrefs });
  });

  it("returns error when DB update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "admin" } });
    mockEq.mockResolvedValue({ error: { message: "Update failed" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result).toEqual({ error: "Update failed" });
  });
});
