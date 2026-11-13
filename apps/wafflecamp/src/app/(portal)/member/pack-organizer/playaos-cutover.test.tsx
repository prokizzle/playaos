import { beforeEach, describe, expect, it, vi } from "vitest";

const f = vi.hoisted(() => ({
  create: vi.fn(),
  assign: vi.fn(),
  remove: vi.fn(),
  getList: vi.fn(),
  legacy: vi.fn(() => {
    throw new Error("legacy client forbidden");
  }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({
    member: { id: "member" },
    domains: {
      packingOrganizer: { createBin: f.create, assignItem: f.assign, removeItem: f.remove, getList: f.getList },
    },
  })),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: f.legacy }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => ({ kind: "none" }) }));
vi.mock("@/lib/errors/helpers", () => ({ requireAuth: f.legacy }));
vi.mock("@/lib/cache", () => ({ invalidate: { memberPackOrganizer: vi.fn() } }));
vi.mock("@/lib/analytics", () => ({ EVENTS: {}, track: vi.fn() }));
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));
vi.mock("./pack-organizer-list", () => ({ PackOrganizerList: () => null }));

import { requirePlayaosMember } from "@/lib/playaos/request";

import DetailPage from "./[id]/page";
import { assignItemToBin, createBin, removeItemFromBin } from "./actions";
import Page from "./page";

describe("PlayaOS pack organizer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    f.create.mockResolvedValue(undefined);
    f.assign.mockResolvedValue(undefined);
    f.remove.mockResolvedValue(undefined);
    f.getList.mockResolvedValue({ year: 2024, bins: [], items: [] });
  });
  it("renders using the member-bound facade without legacy reads", async () => {
    expect(await Page()).toBeTruthy();
    expect(f.getList).toHaveBeenCalledOnce();
    expect(f.legacy).not.toHaveBeenCalled();
  });
  it("creates a physical container without requiring legacy transport metadata", async () => {
    const form = new FormData();
    form.set("name", " My bin ");
    expect(await createBin(2024, form)).toMatchObject({ success: true });
    expect(f.create).toHaveBeenCalledWith("My bin", 2024);
    expect(f.legacy).not.toHaveBeenCalled();
  });
  it("delegates slug-based placement and unpacking without a legacy query", async () => {
    expect(await assignItemToBin(2024, "bin", "encoded-item", false)).toMatchObject({ success: true });
    expect(await removeItemFromBin(2024, "bin", "encoded-item", false)).toMatchObject({ success: true });
    expect(f.assign).toHaveBeenCalledWith("bin", "encoded-item", 2024);
    expect(f.remove).toHaveBeenCalledWith("bin", "encoded-item", 2024);
    expect(f.legacy).not.toHaveBeenCalled();
  });
  it("renders an empty account-global bin without querying the legacy year-scoped tables", async () => {
    f.getList.mockResolvedValue({
      year: 2024,
      bins: [{ id: "empty", name: "Empty", transport_type: "", itemCount: 0 }],
      items: [],
    });
    expect(await DetailPage({ params: Promise.resolve({ id: "empty" }) })).toBeTruthy();
    expect(f.legacy).not.toHaveBeenCalled();
  });
  it.each([
    ["missing", undefined],
    ["not an integer", 2024.5],
    ["out of range", 1999],
    ["a string", "2024"],
  ])("refuses a write whose rendered year is %s (playa-0i3qp.11.140)", async (_label, year) => {
    const form = new FormData();
    form.set("name", "My bin");
    expect(await createBin(year, form)).toMatchObject({ success: false });
    expect(await assignItemToBin(year, "bin", "encoded-item", false)).toMatchObject({ success: false });
    expect(f.create).not.toHaveBeenCalled();
    expect(f.assign).not.toHaveBeenCalled();
  });
  it("does not fall back to legacy after member authentication fails", async () => {
    vi.mocked(requirePlayaosMember).mockRejectedValueOnce(new Error("Unauthorized"));
    const form = new FormData();
    form.set("name", "My bin");
    expect(await createBin(2024, form)).toMatchObject({ success: false });
    expect(f.create).not.toHaveBeenCalled();
    expect(f.legacy).not.toHaveBeenCalled();
  });
});
