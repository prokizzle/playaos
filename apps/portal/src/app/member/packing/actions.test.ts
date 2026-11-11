import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

/**
 * ADR-132 scope for member packing writes: `updateItemStatus` re-authorizes the rendered scope
 * token with `mutate_own` and writes the scope's year, never the clock's. A forged, stale or
 * archived token is refused before any write. Personal custom items have no year, org or event,
 * so their actions never resolve a scope.
 */

const h = vi.hoisted(() => ({
  mockRequireOrgContext: vi.fn(),
  mockRequireAdminContext: vi.fn(),
  mockResolveScope: vi.fn(),
  mockIsKnownPackingSlug: vi.fn(),
  mockSetPackingItemStatus: vi.fn(),
  mockCreatePersonalItem: vi.fn(),
  mockDeletePersonalItem: vi.fn(),
  mockUnpackAllForYear: vi.fn(),
  mockTrack: vi.fn(),
  mockInvalidateMemberPacking: vi.fn(),
  memberEventOptions: { allowEvent: () => true },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: h.mockRequireOrgContext,
  requireAdminContext: h.mockRequireAdminContext,
}));

vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: h.memberEventOptions }));

vi.mock("@playa-os/portal-data/queries/packing", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/queries/packing")>(
    "@playa-os/portal-data/queries/packing",
  );
  return {
    ...actual,
    isKnownPackingSlug: h.mockIsKnownPackingSlug,
    setPackingItemStatus: h.mockSetPackingItemStatus,
    createPersonalItem: h.mockCreatePersonalItem,
    deletePersonalItem: h.mockDeletePersonalItem,
    unpackAllForYear: h.mockUnpackAllForYear,
  };
});

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    PACKING_ITEM_UPDATED: "Packing Item Updated",
    CUSTOM_PACKING_ITEM_ADDED: "Custom Packing Item Added",
    CUSTOM_PACKING_ITEM_DELETED: "Custom Packing Item Deleted",
  },
  track: h.mockTrack,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPacking: h.mockInvalidateMemberPacking,
  },
}));

import { addCustomItem, deleteCustomItem, type PackingStatus, unpackEverything, updateItemStatus } from "./actions";

const CLOCK_YEAR = 2031;
const EVENT_A = eventScopeFixture({ id: "event-a", name: "Main Burn" }, 2027);
const ACTOR = { orgId: "org-1", profileId: "member-1", role: "member" };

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
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(`${CLOCK_YEAR}-06-01T12:00:00Z`));
    for (const mock of [
      h.mockRequireOrgContext,
      h.mockRequireAdminContext,
      h.mockResolveScope,
      h.mockIsKnownPackingSlug,
      h.mockSetPackingItemStatus,
      h.mockCreatePersonalItem,
      h.mockDeletePersonalItem,
      h.mockUnpackAllForYear,
      h.mockTrack,
      h.mockInvalidateMemberPacking,
    ]) {
      mock.mockReset();
    }
    h.mockRequireOrgContext.mockResolvedValue(memberContext);
    h.mockRequireAdminContext.mockResolvedValue(memberContext);
    h.mockResolveScope.mockResolvedValue(EVENT_A);
    h.mockIsKnownPackingSlug.mockResolvedValue(true);
    h.mockSetPackingItemStatus.mockResolvedValue(true);
    h.mockCreatePersonalItem.mockResolvedValue({ id: "custom-1" });
    h.mockDeletePersonalItem.mockResolvedValue(undefined);
    h.mockUnpackAllForYear.mockResolvedValue({ unpacked: 3, unplaced: 2 });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  describe("updateItemStatus", () => {
    it("re-authorizes the token with mutate_own and the member options", async () => {
      await updateItemStatus("event-a", "shelter-setup/tent", "packed");

      expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "event-a", "mutate_own", {
        ...h.memberEventOptions,
        access: "write",
      });
      expect(h.mockResolveScope.mock.calls[0]?.[3]).toEqual({ ...h.memberEventOptions, access: "write" });
    });

    it("writes the event scope's year, never the clock's", async () => {
      const result = await updateItemStatus("event-a", "shelter-setup/tent", "packed");

      expect(result.success).toBe(true);
      expect(h.mockIsKnownPackingSlug).toHaveBeenCalledWith({
        supabaseUserId: "sb-1",
        orgId: "org-1",
        year: 2027,
        shelterScope: { kind: "event", eventId: "event-a" },
        slug: "shelter-setup/tent",
      });
      expect(h.mockSetPackingItemStatus).toHaveBeenCalledWith("sb-1", "shelter-setup/tent", 2027, "packed");
      expect(h.mockSetPackingItemStatus).not.toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        CLOCK_YEAR,
        expect.anything(),
      );
      expect(h.mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(h.mockTrack).toHaveBeenCalledWith("member-1", "Packing Item Updated", {
        itemId: "shelter-setup/tent",
        status: "packed",
      });
    });

    it("writes the annual token's year", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });

      const result = await updateItemStatus("annual:2026", "shelter-setup/tent", "have");

      expect(result.success).toBe(true);
      expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "annual:2026", "mutate_own", {
        ...h.memberEventOptions,
        access: "write",
      });
      // An annual year's shelters are the legacy ones: year = 2026 AND event_id IS NULL.
      expect(h.mockIsKnownPackingSlug).toHaveBeenCalledWith(
        expect.objectContaining({ year: 2026, shelterScope: { kind: "annual", year: 2026 } }),
      );
      expect(h.mockSetPackingItemStatus).toHaveBeenCalledWith("sb-1", "shelter-setup/tent", 2026, "have");
    });

    it.each([
      ["a forged token", "event-b", "Event is not available"],
      ["a stale annual token", "annual:2025", "Event scope is no longer current"],
    ])("refuses %s with Forbidden and writes nothing", async (_label, token, message) => {
      h.mockResolveScope.mockRejectedValue(new ForbiddenError(message));

      const result = await updateItemStatus(token, "shelter-setup/tent", "packed");

      expect(result).toEqual({ success: false, error: message, code: "FORBIDDEN" });
      expect(h.mockIsKnownPackingSlug).not.toHaveBeenCalled();
      expect(h.mockSetPackingItemStatus).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
      expect(h.mockTrack).not.toHaveBeenCalled();
    });

    it("refuses an archived event's token as Forbidden, not as read-only, and writes nothing", async () => {
      // For members, MEMBER_EVENT_OPTIONS drops a non-published event before the archived check.
      h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));

      const result = await updateItemStatus("event-archived", "shelter-setup/tent", "packed");

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.code).toBe("FORBIDDEN");
      expect(result.code).not.toBe("EVENT_READ_ONLY");
      expect(h.mockSetPackingItemStatus).not.toHaveBeenCalled();
    });

    it("rejects an invalid status before resolving the scope", async () => {
      const result = await updateItemStatus("event-a", "shelter-setup/tent", "invalid" as unknown as PackingStatus);

      expect(result.success).toBe(false);
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.mockIsKnownPackingSlug).not.toHaveBeenCalled();
      expect(h.mockSetPackingItemStatus).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("rejects a slug that is not on the scope year's composed list", async () => {
      h.mockIsKnownPackingSlug.mockResolvedValue(false);

      const result = await updateItemStatus("event-a", "not-a-real/item", "packed");

      expect(result.success).toBe(false);
      expect(h.mockIsKnownPackingSlug).toHaveBeenCalledWith({
        supabaseUserId: "sb-1",
        orgId: "org-1",
        year: 2027,
        shelterScope: { kind: "event", eventId: "event-a" },
        slug: "not-a-real/item",
      });
      expect(h.mockSetPackingItemStatus).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("fails with not-found, without tracking, when the write was skipped", async () => {
      h.mockSetPackingItemStatus.mockResolvedValue(false);

      const result = await updateItemStatus("event-a", "shelter-setup/tent", "packed");

      expect(result.success).toBe(false);
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
      expect(h.mockTrack).not.toHaveBeenCalled();
    });
  });

  describe("addCustomItem", () => {
    it("requires a name", async () => {
      const formData = new FormData();
      formData.set("category", "Shelter");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(false);
      expect(h.mockCreatePersonalItem).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("requires a category", async () => {
      const formData = new FormData();
      formData.set("name", "Solar charger");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(false);
      expect(h.mockCreatePersonalItem).not.toHaveBeenCalled();
    });

    it("trims name and category, preserves notes whitespace, and resolves no scope", async () => {
      const formData = new FormData();
      formData.set("name", "  Solar charger  ");
      formData.set("category", "  Power  ");
      formData.set("notes", "  For the kitchen  ");

      const result = await addCustomItem(formData);

      expect(result.success).toBe(true);
      expect(h.mockCreatePersonalItem).toHaveBeenCalledWith("sb-1", {
        name: "Solar charger",
        category: "Power",
        notes: "  For the kitchen  ",
      });
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(h.mockTrack).toHaveBeenCalledWith("member-1", "Custom Packing Item Added", { category: "Power" });
    });
  });

  describe("unpackEverything", () => {
    it("re-authorizes the token as a write and unpacks the scope's year, never the clock's", async () => {
      const result = await unpackEverything("event-a");

      expect(result).toEqual({ success: true, data: { unpacked: 3, unplaced: 2, year: 2027 } });
      expect(h.mockResolveScope).toHaveBeenCalledWith(ACTOR, "event-a", "mutate_own", {
        ...h.memberEventOptions,
        access: "write",
      });
      expect(h.mockUnpackAllForYear).toHaveBeenCalledWith("sb-1", 2027);
      expect(h.mockUnpackAllForYear).not.toHaveBeenCalledWith(expect.anything(), CLOCK_YEAR);
      expect(h.mockInvalidateMemberPacking).toHaveBeenCalledOnce();
    });

    it("unpacks an annual scope's year", async () => {
      h.mockResolveScope.mockResolvedValue({ kind: "annual", year: 2026 });
      await unpackEverything("annual-2026");
      expect(h.mockUnpackAllForYear).toHaveBeenCalledWith("sb-1", 2026);
    });

    it("refuses a forged, stale or archived token before any write", async () => {
      h.mockResolveScope.mockRejectedValue(new ForbiddenError("Event is not available"));
      const result = await unpackEverything("forged");
      expect(result.success).toBe(false);
      expect(h.mockUnpackAllForYear).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });
  });

  describe("deleteCustomItem", () => {
    it("refuses to delete a base-list slug", async () => {
      const result = await deleteCustomItem("shelter-setup/tent");

      expect(result.success).toBe(false);
      expect(h.mockDeletePersonalItem).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).not.toHaveBeenCalled();
    });

    it("deletes a personal item by slug, resolves no scope, and revalidates", async () => {
      const result = await deleteCustomItem("me:custom-1");

      expect(result.success).toBe(true);
      expect(h.mockDeletePersonalItem).toHaveBeenCalledWith("sb-1", "custom-1");
      expect(h.mockResolveScope).not.toHaveBeenCalled();
      expect(h.mockInvalidateMemberPacking).toHaveBeenCalledOnce();
      expect(h.mockTrack).toHaveBeenCalledWith("member-1", "Custom Packing Item Deleted", { itemId: "me:custom-1" });
    });
  });
});
