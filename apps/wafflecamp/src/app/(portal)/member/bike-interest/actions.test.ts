import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

const mockGetUser = vi.fn();
const mockUpsert = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: vi.fn(() => ({ upsert: mockUpsert })),
    }),
  ),
}));

import { submitBikeInterest } from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mockUpsert.mockResolvedValue({ error: null });
});

describe("submitBikeInterest", () => {
  it("upserts wants=true with ebike preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "ebike" });
    expect(result.success).toBe(true);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        wants_bike_rental: true,
        bike_type_preference: "ebike",
      }),
      expect.objectContaining({ onConflict: "user_id,year" }),
    );
  });

  it("upserts wants=false and clears type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: false });
    expect(result.success).toBe(true);
    const callArg = mockUpsert.mock.calls[0][0];
    expect(callArg.wants_bike_rental).toBe(false);
    expect(callArg.bike_type_preference).toBeNull();
  });

  it("rejects wants=true without type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: true });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("VALIDATION");
    }
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("rejects wants=false with type preference", async () => {
    const result = await submitBikeInterest({ wants_bike_rental: false, bike_type_preference: "ebike" });
    expect(result.success).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it("returns AUTH error when not signed in", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "pedal" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("AUTH_REQUIRED");
    }
  });

  it("returns DATABASE error on upsert failure", async () => {
    mockUpsert.mockResolvedValue({ error: { message: "boom" } });
    const result = await submitBikeInterest({ wants_bike_rental: true, bike_type_preference: "pedal" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.code).toBe("DATABASE");
    }
  });
});
