import { beforeEach, describe, expect, it, vi } from "vitest";

const mockSelect = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: (...args: unknown[]) => mockSelect(...args),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  shelterOccupancy: { orgId: "shelterOccupancy.orgId", shelterId: "shelterOccupancy.shelterId" },
}));

import { getShelterOccupancySummaryByType } from "./shelters";

function mockOccupancyRows(rows: unknown[]) {
  mockSelect.mockReturnValue({
    from: () => ({
      where: () => Promise.resolve(rows),
    }),
  });
}

describe("getShelterOccupancySummaryByType", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("groups occupancy rows by shelter type with per-type totals", async () => {
    mockOccupancyRows([
      { shelterType: "rv", shelterId: "s1", occupantCount: 2, members: ["a", "b"] },
      { shelterType: "rv", shelterId: "s2", occupantCount: 1, members: ["c"] },
      { shelterType: "tent", shelterId: "s3", occupantCount: 3, members: ["d", "e", "f"] },
    ]);

    const summary = await getShelterOccupancySummaryByType("org-1");

    expect(summary).toHaveLength(2);
    const rv = summary.find((g) => g.type === "rv");
    const tent = summary.find((g) => g.type === "tent");
    expect(rv).toMatchObject({ shelterCount: 2, occupantCount: 3 });
    expect(rv?.shelters).toHaveLength(2);
    expect(tent).toMatchObject({ shelterCount: 1, occupantCount: 3 });
  });

  it("defaults null shelterType to other", async () => {
    mockOccupancyRows([{ shelterType: null, shelterId: "s1", occupantCount: 1, members: [] }]);

    const summary = await getShelterOccupancySummaryByType("org-1");

    expect(summary).toEqual([expect.objectContaining({ type: "other", shelterCount: 1, occupantCount: 1 })]);
  });

  it("sorts groups by shelter count descending", async () => {
    mockOccupancyRows([
      { shelterType: "tent", shelterId: "s1", occupantCount: 1, members: [] },
      { shelterType: "rv", shelterId: "s2", occupantCount: 1, members: [] },
      { shelterType: "rv", shelterId: "s3", occupantCount: 1, members: [] },
    ]);

    const summary = await getShelterOccupancySummaryByType("org-1");

    expect(summary.map((g) => g.type)).toEqual(["rv", "tent"]);
  });

  it("returns an empty array when no occupancy rows exist", async () => {
    mockOccupancyRows([]);

    await expect(getShelterOccupancySummaryByType("org-1")).resolves.toEqual([]);
  });
});
