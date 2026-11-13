import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  backend: { value: "legacy" as "legacy" | "playaos" },
  createClient: vi.fn(),
  requireAuth: vi.fn(),
  requirePlayaosMember: vi.fn(),
  memberPacking: {
    setStatus: vi.fn(),
    addPersonalItem: vi.fn(),
    removePersonalItem: vi.fn(),
  },
  upsert: vi.fn(),
  invalidate: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => mocks.backend.value }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: mocks.requirePlayaosMember }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberPacking: mocks.invalidate } }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: {
    PACKING_ITEM_UPDATED: "packing_item_updated",
    CUSTOM_PACKING_ITEM_ADDED: "custom_packing_item_added",
    CUSTOM_PACKING_ITEM_DELETED: "custom_packing_item_deleted",
  },
  track: mocks.track,
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { addCustomItem, deleteCustomItem, updateItemStatus } from "./actions";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.backend.value = "legacy";
  mocks.requirePlayaosMember.mockResolvedValue({
    domains: { memberPacking: mocks.memberPacking },
    member: { id: "member-1" },
  });
  mocks.requireAuth.mockResolvedValue({ id: "user-1" });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.createClient.mockResolvedValue({ from: () => ({ upsert: mocks.upsert }) });
});

describe("member packing actions under PLAYAOS_BACKEND=playaos (ADR-103 swap)", () => {
  beforeEach(() => {
    mocks.backend.value = "playaos";
  });

  it("updateItemStatus sets the status through PlayaOS", async () => {
    const result = await updateItemStatus(undefined, "aXRlbQ", "packed", false);

    expect(result.success).toBe(true);
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("aXRlbQ", "packed", undefined, undefined);
    expect(mocks.track).toHaveBeenCalledWith("member-1", "packing_item_updated", {
      itemId: "aXRlbQ",
      status: "packed",
      isCustom: false,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.requireAuth).not.toHaveBeenCalled();
  });

  it("addCustomItem adds a personal item under the category name", async () => {
    const result = await addCustomItem(form({ name: " Pillow ", categoryId: "Shelter", priority: "must" }));

    expect(result.success).toBe(true);
    expect(mocks.memberPacking.addPersonalItem).toHaveBeenCalledWith({
      name: "Pillow",
      category: "Shelter",
      notes: null,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("addCustomItem still requires a name", async () => {
    const result = await addCustomItem(form({ name: " ", categoryId: "Shelter" }));

    expect(result.success).toBe(false);
    expect(mocks.memberPacking.addPersonalItem).not.toHaveBeenCalled();
  });

  it("deleteCustomItem removes the personal item through PlayaOS", async () => {
    const result = await deleteCustomItem("bWU6YWJj");

    expect(result.success).toBe(true);
    expect(mocks.memberPacking.removePersonalItem).toHaveBeenCalledWith("bWU6YWJj");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  // #2509 review round 5: the status lands in the event the page rendered, not the active year.
  it("updateItemStatus writes to the event/year pair the page rendered, year included (r4560677994)", async () => {
    const EVENT_A = "11111111-1111-4111-8111-111111111111";
    const result = await updateItemStatus({ eventId: EVENT_A, year: 2031 }, "aXRlbQ", "packed", false);

    expect(result.success).toBe(true);
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("aXRlbQ", "packed", undefined, {
      eventId: EVENT_A,
      year: 2031,
    });
  });

  it("updateItemStatus refuses a malformed scope before any write", async () => {
    const result = await updateItemStatus({ eventId: "nope" }, "aXRlbQ", "packed", false);

    expect(result.success).toBe(false);
    expect(mocks.memberPacking.setStatus).not.toHaveBeenCalled();
  });
});

describe("member packing actions under PLAYAOS_BACKEND=legacy", () => {
  it("updateItemStatus upserts the legacy status row", async () => {
    const result = await updateItemStatus(undefined, "item-1", "have", false);

    expect(result.success).toBe(true);
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-1", item_id: "item-1", status: "have" }),
      { onConflict: "user_id,item_id,year" },
    );
    expect(mocks.requirePlayaosMember).not.toHaveBeenCalled();
  });
});
