import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockTagsFindMany, mockTagsFindFirst, mockSelectOwned, mockTxDelete, mockTxInsert, mockMemberFindFirst } =
  vi.hoisted(() => ({
    mockTagsFindMany: vi.fn(),
    mockTagsFindFirst: vi.fn(),
    mockSelectOwned: vi.fn(),
    mockTxDelete: vi.fn(),
    mockTxInsert: vi.fn(),
    mockMemberFindFirst: vi.fn(),
  }));

vi.mock("../client", () => ({
  dbAdmin: {
    query: {
      memberTags: {
        findMany: mockTagsFindMany,
        findFirst: mockTagsFindFirst,
      },
    },
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        query: { profiles: { findFirst: mockMemberFindFirst } },
        select: () => ({
          from: () => ({
            where: () => mockSelectOwned(),
          }),
        }),
        delete: () => ({
          where: (...args: unknown[]) => mockTxDelete(...args),
        }),
        insert: () => ({
          values: (...args: unknown[]) => mockTxInsert(...args),
        }),
      };
      return fn(tx);
    },
  },
}));

import { getMemberTagById, InvalidMemberTagError, listMemberTags, setMemberTags } from "./member-tags";

describe("listMemberTags", () => {
  beforeEach(() => {
    mockTagsFindMany.mockReset();
    mockTagsFindMany.mockResolvedValue([]);
  });

  it("queries by orgId ordered by name", async () => {
    await listMemberTags("org-1");
    expect(mockTagsFindMany).toHaveBeenCalledOnce();
    expect(mockTagsFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.anything(), orderBy: expect.anything() }),
    );
  });
});

describe("getMemberTagById", () => {
  beforeEach(() => {
    mockTagsFindFirst.mockReset();
  });

  it("returns the tag row", async () => {
    mockTagsFindFirst.mockResolvedValue({ id: "t1", orgId: "org-1" });
    await expect(getMemberTagById("t1", "org-1")).resolves.toEqual({ id: "t1", orgId: "org-1" });
  });
});

describe("setMemberTags", () => {
  beforeEach(() => {
    mockSelectOwned.mockReset();
    mockTxDelete.mockReset();
    mockTxInsert.mockReset();
    mockMemberFindFirst.mockReset();
    mockTxDelete.mockResolvedValue(undefined);
    mockTxInsert.mockResolvedValue(undefined);
    // Member belongs to the org by default (cross-tenant guard passes).
    mockMemberFindFirst.mockResolvedValue({ id: "m1" });
  });

  it("validates every tagId belongs to the org, then deletes + inserts atomically", async () => {
    mockSelectOwned.mockResolvedValueOnce([{ id: "t1" }, { id: "t2" }]);
    await setMemberTags({ memberId: "m1", orgId: "org-1", tagIds: ["t1", "t2"], assignedBy: null });
    expect(mockSelectOwned).toHaveBeenCalledOnce();
    expect(mockTxDelete).toHaveBeenCalledOnce();
    expect(mockTxInsert).toHaveBeenCalledOnce();
    const [insertedRows] = mockTxInsert.mock.calls[0] as [Array<Record<string, unknown>>];
    expect(insertedRows).toEqual([
      { userId: "m1", tagId: "t1", assignedBy: null, orgId: "org-1" },
      { userId: "m1", tagId: "t2", assignedBy: null, orgId: "org-1" },
    ]);
  });

  it("throws InvalidMemberTagError when a tagId is not org-owned (no delete/insert)", async () => {
    // Asked for two tags, only one is owned by the org.
    mockSelectOwned.mockResolvedValueOnce([{ id: "t1" }]);
    await expect(
      setMemberTags({ memberId: "m1", orgId: "org-1", tagIds: ["t1", "t2"], assignedBy: null }),
    ).rejects.toBeInstanceOf(InvalidMemberTagError);
    expect(mockTxDelete).not.toHaveBeenCalled();
    expect(mockTxInsert).not.toHaveBeenCalled();
  });

  it("clears all tags with an empty array (delete only, no ownership query, no insert)", async () => {
    await setMemberTags({ memberId: "m1", orgId: "org-1", tagIds: [], assignedBy: null });
    expect(mockSelectOwned).not.toHaveBeenCalled();
    expect(mockTxDelete).toHaveBeenCalledOnce();
    expect(mockTxInsert).not.toHaveBeenCalled();
  });

  it("dedupes repeated tagIds before validation + insert", async () => {
    mockSelectOwned.mockResolvedValueOnce([{ id: "t1" }]);
    await setMemberTags({ memberId: "m1", orgId: "org-1", tagIds: ["t1", "t1"], assignedBy: null });
    const [insertedRows] = mockTxInsert.mock.calls[0] as [Array<Record<string, unknown>>];
    expect(insertedRows).toHaveLength(1);
  });
});
