import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { createCampListShelterListing } from "./client";

const mockEq = vi.fn((): Promise<{ error: Error | null }> => Promise.resolve({ error: null }));
const mockUpdate = vi.fn(() => ({ eq: mockEq }));
const mockServiceFrom = vi.fn(() => ({ update: mockUpdate }));

const mockSingle = vi.fn();
const mockSelect = vi.fn(() => ({ single: mockSingle }));
const mockInsert = vi.fn(() => ({ select: mockSelect }));
const mockFrom = vi.fn(() => ({ insert: mockInsert }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: mockFrom,
    }),
  ),
  createServiceClient: vi.fn(() => ({
    from: mockServiceFrom,
  })),
}));

const baseData = {
  shelterType: "tent",
  shelterName: "Camp Comfy",
  maxOccupants: 2,
  userId: "user-uuid-123",
};

describe("createCampListShelterListing", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    mockSingle.mockReset();
    mockUpdate.mockReset();
    mockEq.mockReset();
    mockEq.mockResolvedValue({ error: null });
    mockUpdate.mockReturnValue({ eq: mockEq });
    mockSingle.mockResolvedValue({ data: { id: "real-listing-id" }, error: null });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("inserts a listing and returns listingId and shareUrl", async () => {
    const result = await createCampListShelterListing(baseData);

    expect(result.listingId).toBe("real-listing-id");
    expect(result.shareUrl).toContain("/housing/real-listing-id");
  });

  it("uses notes as body when provided", async () => {
    await createCampListShelterListing({ ...baseData, notes: "Custom notes here" });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ body: "Custom notes here" }));
  });

  it("generates body from shelterName and maxOccupants when notes is absent", async () => {
    await createCampListShelterListing(baseData);

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ body: "Camp Comfy — up to 2 occupants" }));
  });

  it("inserts with correct fields including placeholder reply_email and price in cents", async () => {
    await createCampListShelterListing({ ...baseData, askingPrice: 50 });

    expect(mockInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-uuid-123",
        category: "housing",
        subcategory: "tent_space",
        title: "Camp Comfy",
        price: 5000,
        reply_email: "reply-placeholder@camp-list.example.com",
        status: "active",
      }),
    );
  });

  it("updates reply_email to reply-{id}@camp-list.example.com after insert", async () => {
    await createCampListShelterListing(baseData);

    expect(mockServiceFrom).toHaveBeenCalledWith("listings");
    expect(mockUpdate).toHaveBeenCalledWith({
      reply_email: "reply-real-listing-id@camp-list.example.com",
    });
  });

  it("maps tent shelterType to tent_space subcategory", async () => {
    await createCampListShelterListing({ ...baseData, shelterType: "tent" });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ subcategory: "tent_space" }));
  });

  it("maps rv shelterType to rv_camper subcategory", async () => {
    await createCampListShelterListing({ ...baseData, shelterType: "rv" });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ subcategory: "rv_camper" }));
  });

  it("maps trailer shelterType to rv_camper subcategory", async () => {
    await createCampListShelterListing({ ...baseData, shelterType: "trailer" });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ subcategory: "rv_camper" }));
  });

  it("maps unknown shelterType to other subcategory", async () => {
    await createCampListShelterListing({ ...baseData, shelterType: "yurt" });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ subcategory: "other" }));
  });

  it("converts price to cents (price * 100)", async () => {
    await createCampListShelterListing({ ...baseData, askingPrice: 12.5 });

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ price: 1250 }));
  });

  it("sets price to null when askingPrice is not provided", async () => {
    await createCampListShelterListing(baseData);

    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ price: null }));
  });

  it("builds shareUrl from NEXT_PUBLIC_CAMP_LIST_URL", async () => {
    const result = await createCampListShelterListing(baseData);

    expect(result.shareUrl).toBe("https://camp-list.example.com/housing/real-listing-id");
  });

  it("throws before inserting when NEXT_PUBLIC_CAMP_LIST_URL is not set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    mockInsert.mockClear();

    await expect(createCampListShelterListing(baseData)).rejects.toThrow("Camp List is not configured");
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("throws when the insert returns an error", async () => {
    mockSingle.mockResolvedValue({ data: null, error: new Error("insert failed") });

    await expect(createCampListShelterListing(baseData)).rejects.toThrow("insert failed");
  });

  it("logs error and throws when reply_email update fails", async () => {
    mockEq.mockResolvedValue({ error: new Error("update failed") });

    await expect(createCampListShelterListing(baseData)).rejects.toThrow("reply email could not be configured");
  });
});
