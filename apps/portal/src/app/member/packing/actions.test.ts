import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireOrgContext,
  mockGetActiveCampYear,
  mockIsKnownPackingSlug,
  mockSetPackingItemStatus,
  mockCreatePersonalItem,
  mockDeletePersonalItem,
  mockTrack,
  mockInvalidateMemberPacking,
} = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockGetActiveCampYear: vi.fn(),
  mockIsKnownPackingSlug: vi.fn(),
  mockSetPackingItemStatus: vi.fn(),
  mockCreatePersonalItem: vi.fn(),
  mockDeletePersonalItem: vi.fn(),
  mockTrack: vi.fn(),
  mockInvalidateMemberPacking: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: (...args: unknown[]) => mockRequireOrgContext(...args),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: (...args: unknown[]) => mockGetActiveCampYear(...args),
}));

vi.mock("@playa-os/portal-data/queries/packing", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/queries/packing")>(
    "@playa-os/portal-data/queries/packing",
  );
  return {
    ...actual,
    isKnownPackingSlug: (...args: unknown[]) => mockIsKnownPackingSlug(...args),
    setPackingItemStatus: (...args: unknown[]) => mockSetPackingItemStatus(...args),
    createPersonalItem: (...args: unknown[]) => mockCreatePersonalItem(...args),
    deletePersonalItem: (...args: unknown[]) => mockDeletePersonalItem(...args),
  };
});

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    PACKING_ITEM_UPDATED: "Packing Item Updated",
    CUSTOM_PACKING_ITEM_ADDED: "Custom Packing Item Added",
    CUSTOM_PACKING_ITEM_DELETED: "Custom Packing Item Deleted",
  },
  track: mockTrack,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPacking: mockInvalidateMemberPacking,
  },
}));

import { addCustomItem, deleteCustomItem, type PackingStatus, updateItemStatus } from "./actions";

const memberContext = {
  orgId: "org-1",
  profileId: "member-1",
  userId: "member-1",
  supabaseUserId: "sb-1",
  role: "member" as const,
  email: "member@test.com",
};

describe("member packing actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireOrgContext.mockResolvedValue(memberContext);
    mockGetActiveCampYear.mockResolvedValue(2026);
    mockIsKnownPackingSlug.mockResolvedValue(true);
    mockSetPackingItemStatus.mockResolvedValue(true);
    mockCreatePersonalItem.mockResolvedValue({ id: "custom-1" });
    mockDeletePersonalItem.mockResolvedValue(undefined);
  });

  describe("updateItemStatus", () => {
    it("rejects an invalid status before touching the resolver", async () => {
      const result = await updateItemStatus("shelter-setup/tent", "invalid" as unknown as PackingStatus);

      expect(result.success).toBe(false);
      expect(mockIsKnownPackingSlug).not.toHaveBeenCalled();
      expect(mockSetPackingItemStatus).not.toHaveBeenCalled();
      expect(mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("rejects a slug that is not on the composed list", async () => {
      mockIsKnownPackingSlug.mockResolvedValue(false);

      const result = await updateItemStatus("not-a-real/item", "packed");

      expect(result.success).toBe(false);
      expect(mockIsKnownPackingSlug).toHaveBeenCalledWith({
        supabaseUserId: "sb-1",
        orgId: "org-1",
        year: 2026,
        slug: "not-a-real/item",
      });
      expect(mockSetPackingItemStatus).not.toHaveBeenCalled();
      expect(mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("writes status for a known slug and revalidates the member packing surface", async () => {
      const result = await updateItemStatus("shelter-setup/tent", "packed");

      expect(result.success).toBe(true);
      expect(mockSetPackingItemStatus).toHaveBeenCalledWith("sb-1", "shelter-setup/tent", 2026, "packed");
      expect(mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(mockTrack).toHaveBeenCalledWith("member-1", "Packing Item Updated", {
        itemId: "shelter-setup/tent",
        status: "packed",
      });
    });

    it("fails with not-found, without tracking, when the write was skipped", async () => {
      mockSetPackingItemStatus.mockResolvedValue(false);
      const result = await updateItemStatus("shelter-setup/tent", "packed");

      expect(result.success).toBe(false);
      expect(mockInvalidateMemberPacking).not.toHaveBeenCalled();
      expect(mockTrack).not.toHaveBeenCalled();
    });
  });

  describe("addCustomItem", () => {
    it("requires a name", async () => {
      const formData = new FormData();
      formData.set("category", "Shelter");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(false);
      expect(mockCreatePersonalItem).not.toHaveBeenCalled();
      expect(mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("requires a category", async () => {
      const formData = new FormData();
      formData.set("name", "Solar charger");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(false);
      expect(mockCreatePersonalItem).not.toHaveBeenCalled();
    });

    it("trims name and category while preserving notes whitespace", async () => {
      const formData = new FormData();
      formData.set("name", "  Solar charger  ");
      formData.set("category", "  Power  ");
      formData.set("notes", "  For the kitchen  ");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(true);
      expect(mockCreatePersonalItem).toHaveBeenCalledWith("sb-1", {
        name: "Solar charger",
        category: "Power",
        notes: "  For the kitchen  ",
      });
      expect(mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(mockTrack).toHaveBeenCalledWith("member-1", "Custom Packing Item Added", { category: "Power" });
    });
  });

  describe("deleteCustomItem", () => {
    it("refuses to delete a base-list slug", async () => {
      const result = await deleteCustomItem("shelter-setup/tent");

      expect(result.success).toBe(false);
      expect(mockDeletePersonalItem).not.toHaveBeenCalled();
      expect(mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("deletes a personal item by slug and revalidates", async () => {
      const result = await deleteCustomItem("me:custom-1");

      expect(result.success).toBe(true);
      expect(mockDeletePersonalItem).toHaveBeenCalledWith("sb-1", "custom-1");
      expect(mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(mockTrack).toHaveBeenCalledWith("member-1", "Custom Packing Item Deleted", { itemId: "me:custom-1" });
    });
  });
});
