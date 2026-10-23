import { beforeEach, describe, expect, it, vi } from "vitest";

const { onboarding, requireMember, invalidate, track } = vi.hoisted(() => ({
  onboarding: { setProgress: vi.fn(), createCustomItem: vi.fn(), updateCustomItem: vi.fn(), deleteCustomItem: vi.fn() },
  requireMember: vi.fn(),
  invalidate: vi.fn(),
  track: vi.fn(),
}));
vi.mock("@/lib/playaos/request", () => ({ requirePlayaosMember: requireMember }));
vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return { success: false, error };
    }
  },
}));
vi.mock("@/lib/cache", () => ({ invalidate: { memberChecklist: invalidate } }));
vi.mock("@/lib/analytics", () => ({ track, EVENTS: {} }));

import {
  addCustomChecklistItem,
  deleteCustomChecklistItem,
  toggleChecklistItem,
  toggleCustomChecklistItem,
} from "./actions";

beforeEach(() => {
  vi.clearAllMocks();
  requireMember.mockResolvedValue({ member: { id: "member" }, domains: { onboarding } });
});
describe("member checklist actions", () => {
  it("preserves action inputs and binds writes to authenticated member", async () => {
    const form = new FormData();
    form.set("name", " Goggles ");
    form.set("categoryId", "cat");
    await addCustomChecklistItem(form);
    await toggleChecklistItem("template", true);
    await toggleCustomChecklistItem("custom", false);
    await deleteCustomChecklistItem("custom");
    expect(onboarding.createCustomItem).toHaveBeenCalledWith("member", {
      categoryId: "cat",
      name: "Goggles",
      year: new Date().getFullYear(),
    });
    expect(onboarding.setProgress).toHaveBeenCalledWith("member", "template", true, new Date().getFullYear());
    expect(onboarding.updateCustomItem).toHaveBeenCalledWith("member", "custom", false);
    expect(onboarding.deleteCustomItem).toHaveBeenCalledWith("member", "custom");
    expect(invalidate).toHaveBeenCalledTimes(4);
  });
  it("rejects blank names before any write", async () => {
    const form = new FormData();
    form.set("name", "  ");
    expect((await addCustomChecklistItem(form)).success).toBe(false);
    expect(onboarding.createCustomItem).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated write without mutation or invalidation", async () => {
    requireMember.mockRejectedValueOnce(new Error("Not authenticated"));
    expect((await deleteCustomChecklistItem("custom")).success).toBe(false);
    expect(onboarding.deleteCustomItem).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});
