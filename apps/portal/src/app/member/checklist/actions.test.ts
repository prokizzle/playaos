import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockUpsertOnboardingProgress = vi.fn();
const mockInsertValues = vi.fn();
const mockDeleteWhere = vi.fn();
const mockUpdateWhere = vi.fn();
const mockUpdateSet = vi.fn(() => ({ where: mockUpdateWhere }));
const mockTrack = vi.fn();

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({
    orgId: "org-1",
    profileId: "member-1",
    userId: "member-1",
    supabaseUserId: "sb-1",
    role: "member",
    email: "member@test.com",
  }),
}));

vi.mock("@playa-os/db", () => ({
  upsertOnboardingProgress: (...args: unknown[]) => mockUpsertOnboardingProgress(...args),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    insert: vi.fn(() => ({ values: (...args: unknown[]) => mockInsertValues(...args) })),
    delete: vi.fn(() => ({ where: (...args: unknown[]) => mockDeleteWhere(...args) })),
    update: vi.fn(() => ({ set: (...args: unknown[]) => mockUpdateSet(...args) })),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  memberCustomChecklistItems: {
    id: { name: "id" },
    userId: { name: "userId" },
    orgId: { name: "orgId" },
    categoryId: { name: "categoryId" },
    name: { name: "name" },
    completed: { name: "completed" },
    year: { name: "year" },
    updatedAt: { name: "updatedAt" },
  },
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberChecklist: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    CHECKLIST_ITEM_TOGGLED: "checklist_item_toggled",
    CUSTOM_CHECKLIST_ITEM_ADDED: "custom_checklist_item_added",
    CUSTOM_CHECKLIST_ITEM_DELETED: "custom_checklist_item_deleted",
  },
  track: (...args: unknown[]) => mockTrack(...args),
}));

import { invalidate } from "@playa-os/portal-infra/cache";

import {
  addCustomChecklistItem,
  deleteCustomChecklistItem,
  toggleChecklistItem,
  toggleCustomChecklistItem,
} from "./actions";

describe("toggleChecklistItem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-09-27T12:00:00Z"));
    mockUpsertOnboardingProgress.mockResolvedValue({
      ok: true,
      value: { id: "p1", completed: true },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes progress scoped to the member org and current year", async () => {
    await toggleChecklistItem("item-1", true);

    expect(mockUpsertOnboardingProgress).toHaveBeenCalledWith({
      orgId: "org-1",
      userId: "member-1",
      itemId: "item-1",
      completed: true,
      year: 2026,
    });
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
    expect(mockTrack).toHaveBeenCalledWith("member-1", "checklist_item_toggled", {
      itemId: "item-1",
      completed: true,
    });
  });

  it("surfaces not_found when the checklist item is outside the org", async () => {
    mockUpsertOnboardingProgress.mockResolvedValueOnce({ ok: false, code: "not_found" });

    const result = await toggleChecklistItem("missing-item", false);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Checklist item/i);
    expect(invalidate.memberChecklist).not.toHaveBeenCalled();
  });
});

describe("custom checklist items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-09-27T12:00:00Z"));
    mockInsertValues.mockResolvedValue(undefined);
    mockDeleteWhere.mockResolvedValue(undefined);
    mockUpdateWhere.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("addCustomChecklistItem rejects blank names", async () => {
    const form = new FormData();
    form.set("name", "   ");
    form.set("categoryId", "cat-1");

    const result = await addCustomChecklistItem(form);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/Name is required/i);
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("addCustomChecklistItem inserts trimmed values for the member org", async () => {
    const form = new FormData();
    form.set("name", "  Pack goggles  ");
    form.set("categoryId", "cat-gear");

    await addCustomChecklistItem(form);

    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "member-1",
        orgId: "org-1",
        categoryId: "cat-gear",
        name: "Pack goggles",
        completed: false,
        year: 2026,
      }),
    );
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
  });

  it("deleteCustomChecklistItem scopes delete to member + org", async () => {
    await deleteCustomChecklistItem("custom-1");

    expect(mockDeleteWhere).toHaveBeenCalledOnce();
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
  });

  it("toggleCustomChecklistItem updates completion for the member org", async () => {
    await toggleCustomChecklistItem("custom-2", true);

    expect(mockUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        completed: true,
        updatedAt: expect.any(String),
      }),
    );
    expect(mockUpdateWhere).toHaveBeenCalledOnce();
    expect(mockTrack).toHaveBeenCalledWith("member-1", "checklist_item_toggled", {
      itemId: "custom-2",
      completed: true,
      isCustom: true,
    });
  });
});
