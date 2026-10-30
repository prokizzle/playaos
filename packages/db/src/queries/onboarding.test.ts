import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockItemFindFirst, mockValues, mockConflict, mockReturning } = vi.hoisted(() => ({
  mockItemFindFirst: vi.fn(),
  mockValues: vi.fn(),
  mockConflict: vi.fn(),
  mockReturning: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: { checklistItems: { findFirst: mockItemFindFirst } },
    insert: () => ({ values: mockValues }),
  },
}));

import { upsertOnboardingProgress } from "./onboarding";

const ORG = "11111111-1111-4111-8111-111111111111";
const ITEM = "99999999-9999-4999-8999-999999999999";

beforeEach(() => {
  vi.clearAllMocks();
  mockItemFindFirst.mockResolvedValue({ id: ITEM });
  mockValues.mockReturnValue({ onConflictDoUpdate: mockConflict });
  mockConflict.mockReturnValue({ returning: mockReturning });
  mockReturning.mockResolvedValue([{ id: "p1", orgId: ORG, userId: "u1", itemId: ITEM, year: 2026, completed: true }]);
});

describe("upsertOnboardingProgress", () => {
  it("returns not_found when the item is not in the org", async () => {
    mockItemFindFirst.mockResolvedValue(undefined);
    const res = await upsertOnboardingProgress({ orgId: ORG, userId: "u1", itemId: ITEM, completed: true, year: 2026 });
    expect(res).toEqual({ ok: false, code: "not_found" });
    expect(mockReturning).not.toHaveBeenCalled();
  });

  it("checks the item against the caller's org before writing", async () => {
    await upsertOnboardingProgress({ orgId: ORG, userId: "u1", itemId: ITEM, completed: true, year: 2026 });
    expect(mockItemFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.anything() }));
  });

  it("upserts and returns the row", async () => {
    const res = await upsertOnboardingProgress({ orgId: ORG, userId: "u1", itemId: ITEM, completed: true, year: 2026 });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.completed).toBe(true);
  });

  it("targets the legacy partial index for annual progress", async () => {
    await upsertOnboardingProgress({ orgId: ORG, userId: "u1", itemId: ITEM, completed: true, year: 2026 });
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, eventId: null, year: 2026 }));
    const conflict = mockConflict.mock.calls[0][0];
    expect(conflict.targetWhere.queryChunks).toBeDefined();
    expect(conflict.target).toHaveLength(4);
  });

  it("targets the event partial index without assigning an annual year", async () => {
    const eventId = "88888888-8888-4888-8888-888888888888";
    mockReturning.mockResolvedValueOnce([{ id: "p2", orgId: ORG, userId: "u1", itemId: ITEM, eventId, year: null }]);
    await upsertOnboardingProgress({ orgId: ORG, userId: "u1", itemId: ITEM, completed: true, eventId });
    expect(mockValues).toHaveBeenCalledWith(expect.objectContaining({ orgId: ORG, eventId, year: null }));
    const conflict = mockConflict.mock.calls[0][0];
    expect(conflict.targetWhere.queryChunks).toBeDefined();
    expect(conflict.target).toHaveLength(4);
  });
});
