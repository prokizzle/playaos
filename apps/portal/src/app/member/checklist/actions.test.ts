import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  upsertOnboardingProgress: vi.fn(),
  createMemberCustomChecklistItem: vi.fn(),
  listMemberCustomChecklistItems: vi.fn(),
  updateMemberCustomChecklistItem: vi.fn(),
  deleteMemberCustomChecklistItem: vi.fn(),
  resolveRenderedEventScope: vi.fn(),
  assertEventWritable: vi.fn(),
  transaction: vi.fn(),
  track: vi.fn(),
}));

/** The transaction every checklist write runs in; helpers must receive it, not global dbAdmin. */
const TX = { tx: true };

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
  upsertOnboardingProgress: (...a: unknown[]) => mocks.upsertOnboardingProgress(...a),
  createMemberCustomChecklistItem: (...a: unknown[]) => mocks.createMemberCustomChecklistItem(...a),
  listMemberCustomChecklistItems: (...a: unknown[]) => mocks.listMemberCustomChecklistItems(...a),
  updateMemberCustomChecklistItem: (...a: unknown[]) => mocks.updateMemberCustomChecklistItem(...a),
  deleteMemberCustomChecklistItem: (...a: unknown[]) => mocks.deleteMemberCustomChecklistItem(...a),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: (fn: (tx: unknown) => unknown) => mocks.transaction(fn) },
}));
vi.mock("@playa-os/portal-data/org/event-writable", () => ({
  assertEventWritable: (...a: unknown[]) => mocks.assertEventWritable(...a),
}));

vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { publishedOnly: true } }));
vi.mock("@/lib/request-event-scope", () => ({
  resolveRenderedEventScope: (...a: unknown[]) => mocks.resolveRenderedEventScope(...a),
}));

vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberChecklist: vi.fn() } }));

vi.mock("@playa-os/portal-data/analytics", () => ({
  EVENTS: {
    CHECKLIST_ITEM_TOGGLED: "checklist_item_toggled",
    CUSTOM_CHECKLIST_ITEM_ADDED: "custom_checklist_item_added",
    CUSTOM_CHECKLIST_ITEM_DELETED: "custom_checklist_item_deleted",
  },
  track: (...a: unknown[]) => mocks.track(...a),
}));

import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError, ForbiddenError } from "@playa-os/portal-infra/errors";

import {
  addCustomChecklistItem,
  deleteCustomChecklistItem,
  toggleChecklistItem,
  toggleCustomChecklistItem,
} from "./actions";

const EVENT_SCOPE = { kind: "event", event: { id: "evt-a", year: 2026 }, year: 2026 };
const ANNUAL_SCOPE = { kind: "annual", year: 2026 };

function form(name: string, categoryId = "cat-gear") {
  const data = new FormData();
  data.set("name", name);
  data.set("categoryId", categoryId);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.resolveRenderedEventScope.mockResolvedValue(EVENT_SCOPE);
  mocks.transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(TX));
  mocks.assertEventWritable.mockResolvedValue(undefined);
  mocks.upsertOnboardingProgress.mockResolvedValue({ ok: true, value: { id: "p1" } });
  mocks.createMemberCustomChecklistItem.mockResolvedValue({ id: "custom-1" });
  mocks.listMemberCustomChecklistItems.mockResolvedValue([{ id: "custom-1" }]);
  mocks.updateMemberCustomChecklistItem.mockResolvedValue({ id: "custom-1" });
  mocks.deleteMemberCustomChecklistItem.mockResolvedValue({ id: "custom-1" });
});

describe("rendered scope", () => {
  it("re-authorizes the bound token for write access, not the request selection", async () => {
    await toggleChecklistItem("token-a", "item-1", true);

    expect(mocks.resolveRenderedEventScope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      "token-a",
      "mutate_own",
      expect.objectContaining({ access: "write" }),
    );
  });

  it("writes nothing when the token no longer authorizes", async () => {
    mocks.resolveRenderedEventScope.mockRejectedValue(new ForbiddenError("Event is not available"));

    const results = await Promise.all([
      toggleChecklistItem("stale", "item-1", true),
      addCustomChecklistItem("stale", form("Goggles")),
      toggleCustomChecklistItem("stale", "custom-1", true),
      deleteCustomChecklistItem("stale", "custom-1"),
    ]);

    expect(results.every((r) => !r.success)).toBe(true);
    expect(mocks.upsertOnboardingProgress).not.toHaveBeenCalled();
    expect(mocks.createMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(mocks.updateMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(mocks.deleteMemberCustomChecklistItem).not.toHaveBeenCalled();
  });
});

describe("archived events (ADR-132)", () => {
  it("checks the event is writable inside each write's transaction", async () => {
    await toggleChecklistItem("token-a", "item-1", true);
    await addCustomChecklistItem("token-a", form("Goggles"));
    await toggleCustomChecklistItem("token-a", "custom-1", true);
    await deleteCustomChecklistItem("token-a", "custom-1");

    expect(mocks.transaction).toHaveBeenCalledTimes(4);
    expect(mocks.assertEventWritable).toHaveBeenCalledTimes(4);
    for (const call of mocks.assertEventWritable.mock.calls) expect(call).toEqual([TX, "org-1", "evt-a"]);
  });

  it("passes a null event on the annual path, which is always writable", async () => {
    mocks.resolveRenderedEventScope.mockResolvedValue(ANNUAL_SCOPE);

    await toggleChecklistItem("annual:2026", "item-1", true);

    expect(mocks.assertEventWritable).toHaveBeenCalledWith(TX, "org-1", null);
  });

  it("maps an archived event to EVENT_READ_ONLY and writes nothing", async () => {
    mocks.assertEventWritable.mockRejectedValue(new EventReadOnlyError("evt-a"));

    const results = await Promise.all([
      toggleChecklistItem("token-a", "item-1", true),
      addCustomChecklistItem("token-a", form("Goggles")),
      toggleCustomChecklistItem("token-a", "custom-1", true),
      deleteCustomChecklistItem("token-a", "custom-1"),
    ]);

    for (const result of results) expect(result).toMatchObject({ success: false, code: "EVENT_READ_ONLY" });
    expect(mocks.upsertOnboardingProgress).not.toHaveBeenCalled();
    expect(mocks.createMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(mocks.listMemberCustomChecklistItems).not.toHaveBeenCalled();
    expect(mocks.updateMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(mocks.deleteMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(invalidate.memberChecklist).not.toHaveBeenCalled();
  });
});

describe("toggleChecklistItem", () => {
  it("writes progress to the rendered event", async () => {
    await toggleChecklistItem("token-a", "item-1", true);

    expect(mocks.upsertOnboardingProgress).toHaveBeenCalledWith(
      {
        orgId: "org-1",
        userId: "member-1",
        itemId: "item-1",
        completed: true,
        eventId: "evt-a",
      },
      TX,
    );
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
    expect(mocks.track).toHaveBeenCalledWith("member-1", "checklist_item_toggled", {
      itemId: "item-1",
      completed: true,
    });
  });

  it("writes progress to the annual year when the camp has no event", async () => {
    mocks.resolveRenderedEventScope.mockResolvedValue(ANNUAL_SCOPE);

    await toggleChecklistItem("annual:2026", "item-1", false);

    expect(mocks.upsertOnboardingProgress).toHaveBeenCalledWith(
      expect.objectContaining({ itemId: "item-1", completed: false, year: 2026 }),
      TX,
    );
    expect(mocks.upsertOnboardingProgress.mock.calls[0]?.[0]).not.toHaveProperty("eventId");
  });

  it("surfaces not_found when the checklist item is outside the org", async () => {
    mocks.upsertOnboardingProgress.mockResolvedValue({ ok: false, code: "not_found" });

    const result = await toggleChecklistItem("token-a", "missing-item", false);

    expect(result.success).toBe(false);
    expect(result.success ? "" : result.error).toMatch(/Checklist item/i);
    expect(invalidate.memberChecklist).not.toHaveBeenCalled();
  });
});

describe("addCustomChecklistItem", () => {
  it("rejects blank names", async () => {
    const result = await addCustomChecklistItem("token-a", form("   "));

    expect(result.success ? "" : result.error).toMatch(/Name is required/i);
    expect(mocks.createMemberCustomChecklistItem).not.toHaveBeenCalled();
  });

  it("creates a trimmed item in the rendered event", async () => {
    await addCustomChecklistItem("token-a", form("  Pack goggles  "));

    expect(mocks.createMemberCustomChecklistItem).toHaveBeenCalledWith(
      { orgId: "org-1", userId: "member-1", categoryId: "cat-gear", name: "Pack goggles", eventId: "evt-a" },
      TX,
    );
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
  });

  it("reports a category from another camp as missing", async () => {
    mocks.createMemberCustomChecklistItem.mockResolvedValue(null);

    const result = await addCustomChecklistItem("token-a", form("Goggles", "foreign-cat"));

    expect(result.success ? "" : result.error).toMatch(/Checklist category/i);
    expect(invalidate.memberChecklist).not.toHaveBeenCalled();
  });
});

describe("personal items", () => {
  it("toggles an item that belongs to the rendered event", async () => {
    await toggleCustomChecklistItem("token-a", "custom-1", true);

    expect(mocks.listMemberCustomChecklistItems).toHaveBeenCalledWith(
      "org-1",
      { userId: "member-1", eventId: "evt-a" },
      TX,
    );
    expect(mocks.updateMemberCustomChecklistItem).toHaveBeenCalledWith(
      { orgId: "org-1", userId: "member-1", itemId: "custom-1", completed: true },
      TX,
    );
    expect(mocks.track).toHaveBeenCalledWith("member-1", "checklist_item_toggled", {
      itemId: "custom-1",
      completed: true,
      isCustom: true,
    });
  });

  it("deletes an item that belongs to the rendered event", async () => {
    await deleteCustomChecklistItem("token-a", "custom-1");

    expect(mocks.deleteMemberCustomChecklistItem).toHaveBeenCalledWith(
      { orgId: "org-1", userId: "member-1", itemId: "custom-1" },
      TX,
    );
    expect(invalidate.memberChecklist).toHaveBeenCalledOnce();
  });

  it("refuses an item from another event or year", async () => {
    mocks.listMemberCustomChecklistItems.mockResolvedValue([{ id: "custom-other" }]);

    const toggled = await toggleCustomChecklistItem("token-a", "custom-1", true);
    const deleted = await deleteCustomChecklistItem("token-a", "custom-1");

    expect(toggled.success).toBe(false);
    expect(deleted.success).toBe(false);
    expect(mocks.updateMemberCustomChecklistItem).not.toHaveBeenCalled();
    expect(mocks.deleteMemberCustomChecklistItem).not.toHaveBeenCalled();
  });
});
