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

const EVENT_A = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  requireMember.mockResolvedValue({ member: { id: "member" }, domains: { onboarding } });
});
describe("member checklist actions", () => {
  it("preserves action inputs and binds writes to authenticated member", async () => {
    const form = new FormData();
    form.set("name", " Goggles ");
    form.set("categoryId", "cat");
    await addCustomChecklistItem({ year: 2031 }, form);
    await toggleChecklistItem({ year: 2031 }, "template", true);
    await toggleCustomChecklistItem("custom", false);
    await deleteCustomChecklistItem("custom");
    expect(onboarding.createCustomItem).toHaveBeenCalledWith("member", {
      categoryId: "cat",
      name: "Goggles",
      year: 2031,
    });
    expect(onboarding.setProgress).toHaveBeenCalledWith("member", "template", true, { year: 2031 });
    expect(onboarding.updateCustomItem).toHaveBeenCalledWith("member", "custom", false);
    expect(onboarding.deleteCustomItem).toHaveBeenCalledWith("member", "custom");
    expect(invalidate).toHaveBeenCalledTimes(4);
  });
  it("rejects blank names before any write", async () => {
    const form = new FormData();
    form.set("name", "  ");
    expect((await addCustomChecklistItem({ year: 2031 }, form)).success).toBe(false);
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

// #2509 review round 5: the page binds the scope it read with, so a write lands where the member
// looked. Before, the page read the configured camp year and these wrote the clock year.
describe("member checklist writes in the rendered scope", () => {
  // r4560678056: the bound selection reaches the domain unchanged, never with a substituted year.
  it.each([
    ["event A as selected (no year added)", { eventId: EVENT_A }],
    ["undated event A with its selected year (the pair)", { eventId: EVENT_A, year: 2031 }],
  ])("writes to %s, not the clock year", async (_title, rendered) => {
    const form = new FormData();
    form.set("name", "Goggles");
    form.set("categoryId", "cat");
    await addCustomChecklistItem(rendered, form);
    await toggleChecklistItem(rendered, "template", true);
    expect(onboarding.createCustomItem).toHaveBeenCalledWith("member", {
      categoryId: "cat",
      name: "Goggles",
      ...rendered,
    });
    expect(onboarding.setProgress).toHaveBeenCalledWith("member", "template", true, rendered);
  });

  it("refuses a scope that is not one the page could have bound, before any write", async () => {
    for (const rendered of [undefined, {}, { year: 2031, eventId: "not-a-uuid" }, { year: 2031, extra: 1 }, "2031"]) {
      expect((await toggleChecklistItem(rendered, "template", true)).success).toBe(false);
    }
    expect(onboarding.setProgress).not.toHaveBeenCalled();
    expect(requireMember).not.toHaveBeenCalled();
  });
});
