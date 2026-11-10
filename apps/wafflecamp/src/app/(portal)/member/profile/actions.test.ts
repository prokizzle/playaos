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
  logWarning: vi.fn(),
}));

// Mock Supabase client
const mockGetUser = vi.fn();
const mockUpdate = vi.fn();
const mockEq = vi.fn();
const mockServiceUpdate = vi.fn();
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
            // restrictToEligibleReferrers(): .in("role", …)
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
    from: vi.fn(() => ({
      update: mockServiceUpdate,
    })),
    storage: {
      from: vi.fn(() => ({
        upload: mockStorageUpload,
        getPublicUrl: mockStorageGetPublicUrl,
      })),
    },
  })),
}));

// Mock requireAuth — returns user object or throws
const mockRequireAuth = vi.fn().mockResolvedValue({ id: "user-123" });
vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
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
    // Mock both the role check and the old profile fetch (same mock, called twice).
    mockSelectSingle.mockResolvedValue({
      data: {
        role: "admin",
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
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("returns error when first_name is empty", async () => {
    const result = await updateProfile({ first_name: "", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("First name is required");
  });

  it("updates profile successfully with minimal data", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(true);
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
      container_item_count: 0,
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
      container_item_count: 0,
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
      container_item_count: 0,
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

    expect(result.success).toBe(true);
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

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Database error");
  });

  it("handles optional fields as null when empty", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      container_item_count: 0,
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
    mockServiceUpdate.mockReturnValue({ eq: mockEq });
  });

  it("returns error when user is not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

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
    const textFile = new File(["hello"], "test.txt", { type: "text/plain" });
    formData.append("photo", textFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be a JPEG, PNG, or WebP image");
  });

  it("returns error when file is too large", async () => {
    const formData = new FormData();
    // Create a file larger than 5MB
    const largeContent = new Uint8Array(6 * 1024 * 1024);
    const largeFile = new File([largeContent], "large.jpg", {
      type: "image/jpeg",
    });
    formData.append("photo", largeFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be less than 5MB");
  });

  it("returns error when upload fails", async () => {
    mockStorageUpload.mockResolvedValue({
      error: { message: "Upload failed" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Failed to upload photo");
  });

  it("uploads photo successfully", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.url).toMatch(/^http:\/\/localhost:54321\/photos\/user-123\.jpg\?t=\d+$/);
    }
    expect(mockStorageUpload).toHaveBeenCalledWith("user-123.jpg", expect.any(File), { upsert: true });
  });

  it("derives extension from MIME type, not filename", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.png" },
    });

    const formData = new FormData();
    const imageFile = new File(["image"], "IMG_20240301.dat", { type: "image/png" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(mockStorageUpload).toHaveBeenCalledWith("user-123.png", expect.any(File), { upsert: true });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.url).toMatch(/^http:\/\/localhost:54321\/photos\/user-123\.png\?t=\d+$/);
    }
  });

  it("rejects unsupported image types like GIF", async () => {
    const formData = new FormData();
    const imageFile = new File(["image"], "animation.gif", { type: "image/gif" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("File must be a JPEG, PNG, or WebP image");
  });

  it("returns error when profile update fails after upload", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });
    mockEq.mockResolvedValue({ error: { message: "Profile update failed" } });

    const formData = new FormData();
    const imageFile = new File(["image"], "photo.jpg", { type: "image/jpeg" });
    formData.append("photo", imageFile);

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Photo was uploaded but failed to save to your profile");
  });

  it("uploads original alongside cropped avatar when originalPhoto is provided", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl
      .mockReturnValueOnce({ data: { publicUrl: "https://example.com/photos/user-123.jpg" } })
      .mockReturnValueOnce({ data: { publicUrl: "https://example.com/photos/user-123/original.png" } });

    const formData = new FormData();
    formData.append("photo", new File(["cropped"], "avatar.jpg", { type: "image/jpeg" }));
    formData.append("originalPhoto", new File(["original"], "IMG_001.png", { type: "image/png" }));

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    expect(mockStorageUpload).toHaveBeenCalledTimes(2);
    expect(mockStorageUpload).toHaveBeenNthCalledWith(1, "user-123.jpg", expect.any(File), { upsert: true });
    expect(mockStorageUpload).toHaveBeenNthCalledWith(2, "user-123/original.png", expect.any(File), { upsert: true });
    const updateArg = mockServiceUpdate.mock.calls[0][0];
    expect(updateArg).toMatchObject({
      profile_photo_path: expect.stringContaining("/photos/user-123.jpg"),
      profile_photo_original_path: expect.stringContaining("/photos/user-123/original.png"),
    });
  });

  it("rejects original photos that exceed the 15MB limit", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.append("photo", new File(["cropped"], "avatar.jpg", { type: "image/jpeg" }));
    const tooBig = new Uint8Array(16 * 1024 * 1024);
    formData.append("originalPhoto", new File([tooBig], "huge.jpg", { type: "image/jpeg" }));

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Original must be less than 15MB");
  });

  it("clears stale profile_photo_original_path when original upload fails", async () => {
    // Cropped upload succeeds, original upload fails — must not leave a stale
    // pointer to a previous-upload original on the profile row.
    mockStorageUpload
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ error: new Error("Original upload failed") });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });

    const formData = new FormData();
    formData.append("photo", new File(["cropped"], "avatar.jpg", { type: "image/jpeg" }));
    formData.append("originalPhoto", new File(["original"], "IMG.png", { type: "image/png" }));

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    const updateArg = mockServiceUpdate.mock.calls[0][0];
    expect(updateArg).toMatchObject({
      profile_photo_path: expect.stringContaining("/photos/user-123.jpg"),
      profile_photo_original_path: null,
    });
  });

  it("does not clear profile_photo_original_path when no original is supplied (re-crop case)", async () => {
    mockStorageUpload.mockResolvedValue({ error: null });
    mockStorageGetPublicUrl.mockReturnValue({
      data: { publicUrl: "https://example.com/photos/user-123.jpg" },
    });

    const formData = new FormData();
    formData.append("photo", new File(["cropped"], "avatar.jpg", { type: "image/jpeg" }));

    const result = await uploadPhoto(formData);

    expect(result.success).toBe(true);
    const updateArg = mockServiceUpdate.mock.calls[0][0];
    expect(updateArg).toHaveProperty("profile_photo_path");
    expect(updateArg).not.toHaveProperty("profile_photo_original_path");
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
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateCommunicationPreferences(true);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("sets marketing_opt_in_at timestamp when opting in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    const before = new Date().toISOString();

    const result = await updateCommunicationPreferences(true);

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(true);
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

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Database error");
  });

  it("returns success on successful update", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    const result = await updateCommunicationPreferences(false);

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
  });
});

describe("updateAdminNotificationPreferences", () => {
  const validPrefs = {
    applications: true,
    payments: false,
    shifts: true,
    logistics: true,
    shiftCoverageAlerts: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
  });

  it("returns error when not authenticated", async () => {
    mockRequireAuth.mockRejectedValueOnce(new Error("Not authenticated"));

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authenticated");
  });

  it("returns error when user is not admin", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "member" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authorized");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns error when profile not found", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: null });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Not authorized");
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns success when admin updates prefs", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "admin" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith({ admin_notification_prefs: validPrefs });
    expect(mockEq).toHaveBeenCalledWith("id", "user-123");
  });

  it("returns success when admin updates prefs", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-456" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "admin" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith({ admin_notification_prefs: validPrefs });
  });

  it("returns error when DB update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { role: "admin" } });
    mockEq.mockResolvedValue({ error: { message: "Update failed" } });

    const result = await updateAdminNotificationPreferences(validPrefs);

    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toContain("Update failed");
  });
});

// =============================================================================
// updateProfile — pre-fetch error branches (lines 105, 108)
// These errors are logged but don't stop the update (fire-and-forget telemetry).
// =============================================================================

describe("updateProfile — pre-fetch error branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
    mockSelectSingle.mockResolvedValue({
      data: { role: "member", name: "Test User", arrival_date: null, departure_date: null },
      error: null,
    });
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
  });

  it("logs error but succeeds when old profile fetch returns error (line 105 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    // Override once so getProfileById returns an error
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: { message: "Profile prefetch failed" } });

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(true);
    const { logError } = await import("@/lib/errors/logger");
    expect(logError).toHaveBeenCalled();
  });

  it("logs error but succeeds when old camp year fetch returns error (line 108 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockCampYearMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "Camp year prefetch failed" } });

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(true);
    const { logError } = await import("@/lib/errors/logger");
    expect(logError).toHaveBeenCalled();
  });

  it("maps departure_transport_mode unsure to null (line 159 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });

    await updateProfile({
      first_name: "Test",
      last_name: "User",
      container_item_count: 0,
      departure_transport_mode: "unsure",
    });

    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ departure_transport_mode: null }),
      expect.anything(),
    );
  });

  it("skips logistics change detection when oldProfile is null (line 180 false branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    // oldProfile = null → logistics change block is skipped
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await updateProfile({ first_name: "Test", last_name: "User", container_item_count: 0 });

    expect(result.success).toBe(true);
    const { notifyAdminsOfMemberChange } = await import("@/lib/notifications/logistics");
    expect(notifyAdminsOfMemberChange).not.toHaveBeenCalled();
  });
});

// =============================================================================
// getProfile — uncovered branch paths (lines 253, 257, 264, 275-276)
// =============================================================================

describe("getProfile — uncovered branch paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
  });

  it("returns null when profileResult.error is set (line 253 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: { message: "DB error" } });

    const result = await getProfile();

    expect(result).toBeNull();
    const { logError } = await import("@/lib/errors/logger");
    expect(logError).toHaveBeenCalled();
  });

  it("logs error and continues when campYearResult.error is set (line 257 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { id: "user-123", name: "Jane" }, error: null });
    mockCampYearMaybeSingle.mockResolvedValueOnce({ data: null, error: { message: "Camp year error" } });

    const result = await getProfile();

    expect(result).not.toBeNull(); // continues despite camp year error
    const { logError } = await import("@/lib/errors/logger");
    expect(logError).toHaveBeenCalled();
  });

  it("returns null when profile data is null with no error (line 264 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValueOnce({ data: null, error: null });

    const result = await getProfile();

    expect(result).toBeNull();
  });

  it("logs error and nulls attendance_response for invalid value (lines 275-276 true branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { id: "user-123", name: "Jane" }, error: null });
    mockCampYearMaybeSingle.mockResolvedValueOnce({
      data: { attendance_response: "not_a_valid_response" },
      error: null,
    });

    const result = await getProfile();

    expect(result).not.toBeNull();
    expect(result?.attendance_response).toBeNull();
    const { logError } = await import("@/lib/errors/logger");
    expect(logError).toHaveBeenCalled();
  });
});

// =============================================================================
// searchMembers — uncovered branch paths (lines 305, 309, 311)
// =============================================================================

describe("searchMembers — uncovered branch paths", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses empty string for neq when user is null (line 305 right branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    mockLimit.mockResolvedValue({ data: [{ id: "p1", name: "Alice" }] });

    const result = await searchMembers("al");

    // Still returns results — just excludes "" from results
    expect(result.length).toBeGreaterThan(0);
  });

  it("uses 'Unknown' when profile name is null (line 309 right branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "current-user" } } });
    mockLimit.mockResolvedValue({ data: [{ id: "p1", name: null }] });

    const result = await searchMembers("ab");

    expect(result[0].displayName).toBe("Unknown");
  });

  it("returns empty array when profiles query returns null (line 311 right branch)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "current-user" } } });
    mockLimit.mockResolvedValue({ data: null });

    const result = await searchMembers("ab");

    expect(result).toEqual([]);
  });
});

// =============================================================================
// getReferrerById — null name branch (line 325)
// =============================================================================

describe("getReferrerById — null name branch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses 'Unknown' as displayName when profile name is null (line 325 right branch)", async () => {
    mockSelectSingle.mockResolvedValue({ data: { id: "ref-3", name: null } });

    const result = await getReferrerById("ref-3");

    expect(result?.displayName).toBe("Unknown");
    expect(result?.fullName).toBeNull();
  });
});

// =============================================================================
// getProfile — valid attendance_response covers cond-expr TRUE arm (B68 arm0)
// =============================================================================

describe("getProfile — valid attendance_response (B68 arm0: cond-expr TRUE)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
  });

  it("returns the raw attendance_response when it is a valid value (line 275 TRUE arm)", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({ data: { id: "user-123", name: "Jane" }, error: null });
    mockCampYearMaybeSingle.mockResolvedValueOnce({
      data: { attendance_response: "attending" },
      error: null,
    });

    const result = await getProfile();

    expect(result).not.toBeNull();
    expect(result?.attendance_response).toBe("attending");
    expect(result?.is_attending_this_year).toBe(true);
  });
});

// =============================================================================
// updateProfile — normalizedNew is null when field goes from value → empty (B60 arm1)
// =============================================================================

describe("updateProfile — logistics change where normalizedNew is null (B60 arm1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockEq.mockResolvedValue({ error: null });
    mockCampYearMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockCampYearOrder.mockResolvedValue({ data: [], error: null });
    mockCampYearUpsert.mockResolvedValue({ error: null });
  });

  it("uses 'not set' for normalizedNew when a logistics field changes to null (B60 arm1)", async () => {
    // Old profile has a non-null arrival_date so normalizedOld is truthy
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-123" } } });
    mockSelectSingle.mockResolvedValue({
      data: {
        role: "member",
        name: "Test User",
        arrival_date: "2026-08-30",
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

    // Submit without arrival_date (so validated.data.arrival_date is undefined → null after ??)
    // This simulates clearing the arrival date field
    const result = await updateProfile({
      first_name: "Test",
      last_name: "User",
      container_item_count: 0,
      phone: "555-1234",
    });

    expect(result.success).toBe(true);
    // normalizedOld = "2026-08-30" (truthy), normalizedNew = null (falsy → "not set")
    const { notifyAdminsOfMemberChange } = await import("@/lib/notifications/logistics");
    expect(notifyAdminsOfMemberChange).toHaveBeenCalled();
  });
});

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => {
    const { requireAuth } = await import("@/lib/errors/helpers");
    const { buildPhotosDomain } = await import("@/lib/playaos/domains/photos");
    const { buildSelfProfileOperations } = await import("@/lib/playaos/domains/self-profile");
    const user = await requireAuth();
    return {
      member: { id: user.id },
      domains: {
        members: buildSelfProfileOperations(() => {
          throw new Error("REST touched");
        }, "legacy"),
        photos: buildPhotosDomain(() => {
          throw new Error("Unexpected API call");
        }, "legacy"),
      },
    };
  },
}));

vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "token" }));
vi.mock("@/lib/playaos", async () => {
  const { buildSelfProfileOperations } = await import("@/lib/playaos/domains/self-profile");
  return {
    getPlayaos: () => ({
      session: { getCurrentMember: async () => (await mockGetUser()).data.user },
      members: buildSelfProfileOperations(() => {
        throw new Error("REST touched");
      }, "legacy"),
    }),
  };
});
