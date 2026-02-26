import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.fn();
const mockProfileUpdate = vi.fn();
const mockCampYearUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        getUser: mockGetUser,
      },
      from: vi.fn((table: string) => {
        if (table === "member_camp_years") {
          return { upsert: mockCampYearUpsert };
        }
        // profiles
        return { update: mockProfileUpdate };
      }),
    }),
  ),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    memberProfile: vi.fn(),
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

describe("updateRequiredFields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("updates profile fields and upserts camp year for authenticated user", { timeout: 15_000 }, async () => {
    const userId = "user-456";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
      transport_mode: "personal_vehicle",
    });

    expect(result.success).toBe(true);
    // Profile fields (without transport_mode)
    expect(mockProfileUpdate).toHaveBeenCalledWith({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John Doe",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["vegan"],
      tshirt_size: "M",
    });
    // Camp year upsert with transport_mode
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      { user_id: userId, year: new Date().getFullYear(), transport_mode: "personal_vehicle" },
      { onConflict: "user_id,year" },
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Jane",
      last_name: "Doe",
      phone: "555-1234",
      emergency_contact_name: "John",
      emergency_contact_phone: "555-5678",
      dietary_restrictions: ["none"],
      tshirt_size: "S",
      transport_mode: "rv",
    });

    expect(result.success).toBe(false);
  });

  it("returns error when database update fails", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "user-789" } } });
    mockProfileUpdate.mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: { message: "DB error" } }),
    });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { updateRequiredFields } = await import("./actions");
    const result = await updateRequiredFields({
      first_name: "Test",
      last_name: "User",
      phone: "555-0000",
      emergency_contact_name: "Contact",
      emergency_contact_phone: "555-1111",
      dietary_restrictions: ["gluten_free"],
      tshirt_size: "L",
      transport_mode: "burner_bus",
    });

    expect(result.success).toBe(false);
  });
});

describe("setAttendanceResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upserts a member_camp_years row for the authenticated user with the provided response", async () => {
    const userId = "user-123";
    mockGetUser.mockResolvedValue({ data: { user: { id: userId } } });
    mockCampYearUpsert.mockResolvedValue({ error: null });

    const { setAttendanceResponse } = await import("./actions");
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(true);
    expect(mockCampYearUpsert).toHaveBeenCalledWith(
      {
        user_id: userId,
        year: new Date().getFullYear(),
        attendance_response: "attending",
      },
      { onConflict: "user_id,year" },
    );
  });

  it("returns error when user is not authenticated", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const { setAttendanceResponse } = await import("./actions");
    const result = await setAttendanceResponse("attending");

    expect(result.success).toBe(false);
  });

  it("rejects invalid attendance response values", async () => {
    const { setAttendanceResponse } = await import("./actions");
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("maybe" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockCampYearUpsert).not.toHaveBeenCalled();
  });

  it("rejects empty string attendance response", async () => {
    const { setAttendanceResponse } = await import("./actions");
    // biome-ignore lint/suspicious/noExplicitAny: intentionally testing invalid input
    const result = await setAttendanceResponse("" as unknown as any);

    expect(result.success).toBe(false);
    expect(mockCampYearUpsert).not.toHaveBeenCalled();
  });
});
