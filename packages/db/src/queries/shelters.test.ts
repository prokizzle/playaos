import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSheltersFindFirst,
  mockSheltersFindMany,
  mockShelterAssignmentsFindFirst,
  mockShelterAssignmentsFindMany,
  mockSelect,
} = vi.hoisted(() => ({
  mockSheltersFindFirst: vi.fn(),
  mockSheltersFindMany: vi.fn(),
  mockShelterAssignmentsFindFirst: vi.fn(),
  mockShelterAssignmentsFindMany: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      shelters: {
        findFirst: mockSheltersFindFirst,
        findMany: mockSheltersFindMany,
      },
      shelterAssignments: {
        findFirst: mockShelterAssignmentsFindFirst,
        findMany: mockShelterAssignmentsFindMany,
      },
    },
    select: mockSelect,
  },
}));

import {
  getRvAmperageTotals,
  getShelterAssignment,
  getShelterById,
  getShelterByOwnerId,
  getShelterOccupancy,
  getShelterTypeDistribution,
  listShelterAssignments,
  listShelters,
} from "./shelters";

describe("shelters queries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("getShelterById delegates to shelters.findFirst", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "s1", name: "A" });
    const row = await getShelterById("s1", "org-1");
    expect(row).toEqual({ id: "s1", name: "A" });
  });

  it("getShelterByOwnerId adds year filter when provided", async () => {
    mockSheltersFindFirst.mockResolvedValue({ id: "s1" });
    await getShelterByOwnerId("owner-1", "org-1", 2026);
    expect(mockSheltersFindFirst).toHaveBeenCalledOnce();
  });

  it("getShelterByOwnerId works without year", async () => {
    mockSheltersFindFirst.mockResolvedValue(undefined);
    await getShelterByOwnerId("owner-1", "org-1");
    expect(mockSheltersFindFirst).toHaveBeenCalledOnce();
  });

  it("listShelters applies filters", async () => {
    mockSheltersFindMany.mockResolvedValue([]);
    await listShelters("org-1", { ownerId: "o1", shelterType: "tent", year: 2026 });
    expect(mockSheltersFindMany).toHaveBeenCalledOnce();
  });

  it("listShelters works with no filters or single filter fields", async () => {
    mockSheltersFindMany.mockResolvedValue([]);
    await listShelters("org-1");
    await listShelters("org-1", { ownerId: "o1" });
    await listShelters("org-1", { shelterType: "rv" });
    await listShelters("org-1", { year: 2025 });
    expect(mockSheltersFindMany).toHaveBeenCalledTimes(4);
  });

  it("getShelterAssignment delegates to shelterAssignments.findFirst", async () => {
    mockShelterAssignmentsFindFirst.mockResolvedValue({ userId: "u1" });
    const row = await getShelterAssignment("u1", "org-1");
    expect(row).toEqual({ userId: "u1" });
  });

  it("listShelterAssignments applies filters", async () => {
    mockShelterAssignmentsFindMany.mockResolvedValue([]);
    await listShelterAssignments("org-1", { shelterId: "s1", userId: "u1" });
    expect(mockShelterAssignmentsFindMany).toHaveBeenCalledOnce();
  });

  it("listShelterAssignments works with no filters or a single filter", async () => {
    mockShelterAssignmentsFindMany.mockResolvedValue([]);
    await listShelterAssignments("org-1");
    await listShelterAssignments("org-1", { shelterId: "s1" });
    await listShelterAssignments("org-1", { userId: "u1" });
    expect(mockShelterAssignmentsFindMany).toHaveBeenCalledTimes(3);
  });

  it("getShelterOccupancy selects from view with optional shelterId", async () => {
    const rows = [{ shelterId: "s1" }];
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve(rows),
      }),
    });
    await expect(getShelterOccupancy("org-1", "s1")).resolves.toBe(rows);
  });

  it("getShelterOccupancy works without shelterId", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    });
    await getShelterOccupancy("org-1");
    expect(mockSelect).toHaveBeenCalled();
  });

  it("getRvAmperageTotals selects from rv totals", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([{ orgId: "org-1" }]),
      }),
    });
    const r = await getRvAmperageTotals("org-1");
    expect(r).toEqual([{ orgId: "org-1" }]);
  });

  it("getShelterTypeDistribution selects distribution rows", async () => {
    mockSelect.mockReturnValue({
      from: () => ({
        where: () => Promise.resolve([{ shelterType: "rv" }]),
      }),
    });
    const r = await getShelterTypeDistribution("org-1");
    expect(r).toEqual([{ shelterType: "rv" }]);
  });
});
