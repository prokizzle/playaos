import type { AdminShelter, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildSheltersDomain } from "./shelters";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const shelter: AdminShelter = {
  id: "shelter-1",
  orgId: "org-1",
  year: 2026,
  eventId: null,
  name: "Big Tent",
  shelterType: "tent",
  ownerUserId: "owner-1",
  ownerName: "Owner Name",
  maxOccupants: 4,
  rvLengthFt: null,
  rvAmperage: null,
  shelterLengthFt: "20",
  shelterWidthFt: "15",
  shelterHeightFt: null,
  needsPower: true,
  needsPumping: null,
  shelterDescription: null,
  mapX: 40,
  mapY: 50,
  members: [
    {
      id: "assignment-1",
      shelterId: "shelter-1",
      userId: "owner-1",
      isOwner: true,
      status: "confirmed",
      member: { id: "owner-1", name: "Owner Name" },
    },
  ],
};

function fakeClient(client: Record<string, unknown>): () => PlayaOSClient {
  return () => client as unknown as PlayaOSClient;
}

describe("shelters domain — PlayaOS backend", () => {
  it("loads all pages and maps API projection to existing shelter row shape", async () => {
    const adminList = vi
      .fn()
      .mockResolvedValueOnce({ data: [shelter], nextCursor: "next-page" })
      .mockResolvedValueOnce({
        data: [{ ...shelter, id: "shelter-2", members: [] }],
        nextCursor: null,
      });
    const domain = buildSheltersDomain(fakeClient({ shelters: { adminList } }), "playaos");

    await expect(domain.listAdmin(2026)).resolves.toMatchObject([
      {
        id: "shelter-1",
        shelter_type: "tent",
        shelter_length_ft: 20,
        shelter_width_ft: 15,
        needs_power: true,
        needs_pumping: false,
        owner_user_id: "owner-1",
        owner_name: "Owner Name",
        map_x: 40,
        map_y: 50,
        members: [
          {
            assignment_id: "assignment-1",
            id: "owner-1",
            name: "Owner Name",
            is_owner: true,
            status: "confirmed",
          },
        ],
      },
      { id: "shelter-2", members: [] },
    ]);
    expect(adminList).toHaveBeenNthCalledWith(1, { year: 2026, limit: 100, cursor: undefined });
    expect(adminList).toHaveBeenNthCalledWith(2, { year: 2026, limit: 100, cursor: "next-page" });
  });
});

describe("shelters domain — legacy backend", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("retains year filtering and assignment/profile projection", async () => {
    const row = {
      id: "shelter-1",
      name: "Big Tent",
      shelter_type: "tent",
      rv_length_ft: null,
      rv_amperage: null,
      shelter_length_ft: 20,
      shelter_width_ft: 15,
      shelter_height_ft: null,
      needs_power: true,
      needs_pumping: false,
      shelter_description: null,
      max_occupants: 4,
      owner_user_id: "owner-1",
      map_x: 40,
      map_y: 50,
      owner: { name: "Owner Name" },
      shelter_assignments: [],
    };
    const query = {
      select: vi.fn((_columns: string) => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => Promise.resolve({ data: [row] })),
    };
    vi.mocked(createClient).mockResolvedValue({ from: vi.fn(() => query) } as never);
    const domain = buildSheltersDomain(fakeClient({}), "legacy");

    await expect(domain.listAdmin(2026)).resolves.toMatchObject([{ id: "shelter-1", owner_name: "Owner Name" }]);
    expect(query.eq).toHaveBeenCalledWith("year", 2026);
    expect(query.select.mock.calls[0][0]).toContain("shelter_assignments");
  });
});
