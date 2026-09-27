import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockItemFindFirst, mockReturning } = vi.hoisted(() => ({
  mockItemFindFirst: vi.fn(),
  mockReturning: vi.fn(),
}));

vi.mock("../client", () => ({
  dbAdmin: {
    query: { checklistItems: { findFirst: mockItemFindFirst } },
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: () => ({ returning: mockReturning }),
      }),
    }),
  },
}));

import { upsertOnboardingProgress } from "./onboarding";

const ORG = "11111111-1111-4111-8111-111111111111";
const ITEM = "99999999-9999-4999-8999-999999999999";

beforeEach(() => {
  vi.clearAllMocks();
  mockItemFindFirst.mockResolvedValue({ id: ITEM });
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
});
