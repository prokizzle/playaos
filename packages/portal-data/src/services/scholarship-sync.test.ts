import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockLocked, mockUpdateSet } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  // Reads taken under FOR UPDATE: the attach transaction's lifecycle re-check.
  mockLocked: vi.fn(),
  mockUpdateSet: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => {
  const update = () => ({
    set: (v: unknown) => ({
      where: () => {
        mockUpdateSet(v);
        return Promise.resolve();
      },
    }),
  });
  // The attach transaction only takes locked reads: select().from().where().for("update").
  const tx = { select: () => ({ from: () => ({ where: () => ({ for: () => mockLocked() }) }) }), update };
  return {
    dbAdmin: {
      // where() is either awaited directly (reconcile) or chained with .limit() (single-row lookups).
      // .limit() returns the SAME promise so each query consumes exactly one mockSelect() result.
      select: () => ({
        from: () => ({
          where: () => {
            const p = mockSelect();
            return Object.assign(p, { limit: () => p });
          },
        }),
      }),
      update,
      transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("@playa-os/db/schema", () => ({ discountCodes: {}, discountsApplied: {}, events: {}, scholarships: {} }));
const logger = vi.hoisted(() => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/logger", () => logger);

const gb = vi.hoisted(() => ({
  createDiscountCodeForOrg: vi.fn(),
  deleteDiscountCodeForOrg: vi.fn(),
  listDiscountCodesForOrg: vi.fn(),
}));
vi.mock("../givebutter/campaigns", () => gb);

const tier = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("../scholarships/tier-mapping", () => ({
  resolveScholarshipTierMapping: tier.resolve,
  scholarshipScopeKey: (scope: { eventId?: string; year?: number }) =>
    scope.eventId ? `event:${scope.eventId}` : `year:${scope.year}`,
}));
// The in-transaction event re-check (ADR-132): writable unless a test archives the event.
const eventWritable = vi.hoisted(() => ({ assert: vi.fn() }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: eventWritable.assert }));
const queue = vi.hoisted(() => ({ enqueue: vi.fn() }));
vi.mock("@playa-os/queue", () => ({ enqueue: queue.enqueue }));

const mapping = (campaignId: string) => ({ feeTierId: `tier-${campaignId}`, campaignId, itemId: "17" });

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import {
  deactivateDiscountCode,
  reactivateDiscountCode,
  reconcileScholarshipCodes,
  syncReactivatedDiscountCode,
  syncScholarshipCodeToGivebutter,
} from "./scholarship-sync";

const CODE_ROW = {
  code: "SCHOLAR1",
  discountType: "fixed",
  discountValue: "80",
  validUntil: null,
  year: 2030,
  givebutterDiscountCodeId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  eventWritable.assert.mockReset().mockResolvedValue(undefined);
  tier.resolve.mockReset();
  mockSelect.mockReset();
  // Live by default: the code is active and its scholarships are assigned.
  mockLocked.mockReset();
  mockLocked.mockResolvedValue([{ status: "assigned", isActive: true }]);
});

it("re-creates a reactivated event code in its event's campaign (playa-0i3qp.11.4.12)", async () => {
  // Expire deleted the Givebutter code and cleared the link; reassign must leave a live one.
  mockSelect.mockResolvedValue([{ ...CODE_ROW, year: null }]);
  tier.resolve.mockResolvedValue(mapping("camp-event"));
  gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 77 } });

  await reactivateDiscountCode("dc-1", "org-1");
  expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: true });
  expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();

  await syncReactivatedDiscountCode("dc-1", "org-1", "event-1");

  expect(tier.resolve).toHaveBeenCalledWith("org-1", { eventId: "event-1" });
  expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ campaignId: "camp-event" }));
  expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "77", givebutterCampaignId: "camp-event" });
});

describe("syncScholarshipCodeToGivebutter", () => {
  it("creates a Givebutter code and stores its id + campaign", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 42 } });

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: true });
    expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", campaignId: "camp-1", code: "SCHOLAR1", value: 80, type: "fixed" }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-1" });
  });

  it("maps percent type through unchanged", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, discountType: "percent", discountValue: "10" }]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 5 } });

    await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ type: "percent", value: 10 }));
  });

  it("resolves the annual code's own year tier, not an org-wide campaign", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-2030"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 42 } });

    await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(tier.resolve).toHaveBeenCalledWith("org-1", { year: 2030 });
    expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ campaignId: "camp-2030" }));
  });

  it("keeps a code with no event or year local-only without a lookup", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, year: null }]);

    await expect(syncScholarshipCodeToGivebutter("dc-1", "org-1")).resolves.toEqual({
      synced: false,
      reason: "no_campaign",
    });
    expect(tier.resolve).not.toHaveBeenCalled();
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("stays local-only (no create) when the org has no dues campaign", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(null);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "no_campaign" });
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("skips an unsupported set_price type without calling Givebutter", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, discountType: "set_price" }]);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "unsupported_type" });
    expect(tier.resolve).not.toHaveBeenCalled();
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("treats a missing/inactive integration as local-only", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "not_found", error: "inactive" });

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "not_configured" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("throws on a real Givebutter API failure (so the caller can compensate)", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" });

    await expect(syncScholarshipCodeToGivebutter("dc-1", "org-1")).rejects.toThrow(
      /Givebutter discount-code create failed/,
    );
  });

  it("resolves the id via list when the create response omits it", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: {} });
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: true, value: [{ id: 7, code: "SCHOLAR1" }] });

    await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "7", givebutterCampaignId: "camp-1" });
  });

  it("does not throw when the id can't be resolved — leaves it for reconcile, no rollback", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: {} }); // created, no id
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: false, code: "internal", error: "network" }); // list fails

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "id_unresolved", campaignId: "camp-1" });
    expect(mockUpdateSet).not.toHaveBeenCalled(); // no linkage stored, no throw → caller keeps the row
  });

  it("is a no-op when the code is already linked", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, givebutterDiscountCodeId: "99" }]);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: true });
    expect(tier.resolve).not.toHaveBeenCalled();
  });

  describe("a code that stops being live while the create is in flight (#2380 review)", () => {
    beforeEach(() => {
      mockSelect.mockResolvedValue([CODE_ROW]);
      tier.resolve.mockResolvedValue(mapping("camp-1"));
      gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 77 } });
      queue.enqueue.mockReset().mockResolvedValue({ msgId: 1 });
    });

    it("deletes the new Givebutter code instead of linking it when the scholarship expired", async () => {
      mockLocked
        .mockReset()
        .mockResolvedValueOnce([{ status: "expired" }])
        .mockResolvedValueOnce([{ isActive: false }]);
      gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: true });

      const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

      expect(result).toEqual({ synced: false, reason: "no_longer_live" });
      expect(gb.deleteDiscountCodeForOrg).toHaveBeenCalledWith(
        expect.objectContaining({ orgId: "org-1", campaignId: "camp-1", discountCodeId: "77" }),
      );
      expect(mockUpdateSet).not.toHaveBeenCalled();
      expect(queue.enqueue).not.toHaveBeenCalled();
    });

    it("revokes the new Givebutter code when its event is archived before the link (ADR-132)", async () => {
      // The scholarship is still assigned and the code live; only the event changed.
      mockLocked
        .mockReset()
        .mockResolvedValueOnce([{ status: "assigned" }])
        .mockResolvedValueOnce([{ isActive: true }]);
      eventWritable.assert.mockRejectedValue(new EventReadOnlyError("event-1"));
      gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: true });

      const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1", { eventId: "event-1" });

      expect(result).toEqual({ synced: false, reason: "no_longer_live" });
      expect(eventWritable.assert).toHaveBeenCalledWith(expect.anything(), "org-1", "event-1");
      expect(gb.deleteDiscountCodeForOrg).toHaveBeenCalledWith(
        expect.objectContaining({ campaignId: "camp-1", discountCodeId: "77" }),
      );
      expect(mockUpdateSet).not.toHaveBeenCalled();
    });

    it("queues the delete durably when the direct delete fails", async () => {
      mockLocked
        .mockReset()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ isActive: false }]);
      gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "upstream", error: "502" });

      await expect(syncScholarshipCodeToGivebutter("dc-1", "org-1", { eventId: "event-1" })).resolves.toEqual({
        synced: false,
        reason: "no_longer_live",
      });

      expect(queue.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
        type: "givebutter_discount_cleanup",
        orgId: "org-1",
        campaignId: "camp-1",
        discountCodeId: "77",
        eventId: "event-1",
        retryCount: 0,
      });
    });

    it("throws when neither the delete nor the enqueue succeeds", async () => {
      mockLocked
        .mockReset()
        .mockResolvedValueOnce([{ status: "used" }])
        .mockResolvedValueOnce([{ isActive: true }]);
      gb.deleteDiscountCodeForOrg.mockRejectedValue(new Error("network"));
      queue.enqueue.mockRejectedValue(new Error("queue down"));

      await expect(syncScholarshipCodeToGivebutter("dc-1", "org-1")).rejects.toThrow("queue down");
      expect(mockUpdateSet).not.toHaveBeenCalled();
    });
  });
});

describe("deactivateDiscountCode", () => {
  it("deletes the linked Givebutter code and clears the linkage", async () => {
    mockSelect.mockResolvedValue([{ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-1" }]);
    gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: true });

    await deactivateDiscountCode("dc-1", "org-1");

    expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: false });
    expect(gb.deleteDiscountCodeForOrg).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1", campaignId: "camp-1", discountCodeId: "42" }),
    );
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: null, givebutterCampaignId: null });
  });

  it("reads the Givebutter credentials on the caller's transaction, not a second pooled connection", async () => {
    const txSelect = vi.fn().mockReturnValue({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([{ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-1" }]),
        }),
      }),
    });
    const tx = {
      select: txSelect,
      update: () => ({ set: (v: unknown) => ({ where: () => Promise.resolve(mockUpdateSet(v)) }) }),
    };
    gb.deleteDiscountCodeForOrg.mockResolvedValue({ ok: true });

    await deactivateDiscountCode("dc-1", "org-1", tx as never);

    expect(txSelect).toHaveBeenCalled();
    expect(gb.deleteDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ db: tx, orgId: "org-1" }));
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("only flips local state when there is no linked Givebutter code", async () => {
    mockSelect.mockResolvedValue([{ givebutterDiscountCodeId: null, givebutterCampaignId: null }]);

    await deactivateDiscountCode("dc-1", "org-1");

    expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: false });
    expect(gb.deleteDiscountCodeForOrg).not.toHaveBeenCalled();
  });
});

describe("reconcileScholarshipCodes", () => {
  beforeEach(() => {
    queue.enqueue.mockReset().mockResolvedValue({ msgId: 1 });
  });

  const remote = (...codes: [number, string][]) => ({
    ok: true,
    value: codes.map(([id, code]) => ({ id, code })),
  });
  const local = (id: string, code: string, extra: Record<string, unknown> = {}) => ({
    id,
    code,
    gbId: null,
    gbCampaignId: null,
    isActive: true,
    ...extra,
  });

  it("returns zeros and skips Givebutter when no scope with a code has a mapping", async () => {
    tier.resolve.mockResolvedValue(null);
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
      .mockResolvedValueOnce([local("dc-1", "SCHOLAR1")]);
    const result = await reconcileScholarshipCodes("org-1");
    expect(result).toEqual({ matched: 0, created: 0, orphansInGivebutter: 0 });
    expect(gb.listDiscountCodesForOrg).not.toHaveBeenCalled();
  });

  it("skips an archived event's codes with one warn line, but still excludes them from orphans (ADR-132)", async () => {
    tier.resolve.mockResolvedValue(mapping("c-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([1, "ARCH1"], [2, "LIVE1"]));
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: "event-old", year: null, eventStatus: "archived" },
        { discountCodeId: "dc-2", eventId: "event-new", year: null, eventStatus: "published" },
      ])
      .mockResolvedValueOnce([local("dc-1", "ARCH1"), local("dc-2", "LIVE1")]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
    expect(tier.resolve).toHaveBeenCalledTimes(1);
    expect(tier.resolve).toHaveBeenCalledWith("org-1", { eventId: "event-new" });
    expect(logger.logWarning).toHaveBeenCalledWith(
      expect.stringContaining("Archived"),
      expect.objectContaining({
        extra: expect.objectContaining({ reason: "archived_event", eventId: "event-old", skippedCodes: 1 }),
      }),
    );
    // Only the live code's link is backfilled; the archived code is never touched.
    expect(mockUpdateSet).toHaveBeenCalledTimes(1);
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "2", givebutterCampaignId: "c-1" });
  });

  it("returns zeros without a lookup when the org has no scholarship codes", async () => {
    mockSelect.mockResolvedValueOnce([]);
    await expect(reconcileScholarshipCodes("org-1")).resolves.toEqual({
      matched: 0,
      created: 0,
      orphansInGivebutter: 0,
    });
    expect(tier.resolve).not.toHaveBeenCalled();
  });

  it("counts a matched code and backfills a missing link", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "SCHOLAR1"]));
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }]) // scholarships
      .mockResolvedValueOnce([local("dc-1", "SCHOLAR1")]); // local codes

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
    expect(tier.resolve).toHaveBeenCalledWith("org-1", { year: 2030 });
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-1" });
  });

  describe("a code relinked to another campaign (#2380 review)", () => {
    const linkedToOld = { gbId: "5", gbCampaignId: "camp-old" };

    it("queues the old code's delete before linking the matched one", async () => {
      tier.resolve.mockResolvedValue(mapping("camp-new"));
      gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "SCHOLAR1"]));
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
        .mockResolvedValueOnce([local("dc-1", "SCHOLAR1", linkedToOld)]);

      await expect(reconcileScholarshipCodes("org-1")).resolves.toMatchObject({ matched: 1 });

      expect(queue.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
        type: "givebutter_discount_cleanup",
        orgId: "org-1",
        campaignId: "camp-old",
        discountCodeId: "5",
        retryCount: 0,
      });
      expect(queue.enqueue.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateSet.mock.invocationCallOrder[0]);
      expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-new" });
    });

    it("queues the old code's delete, with its event, before re-creating a missing one", async () => {
      tier.resolve.mockResolvedValue(mapping("camp-new"));
      gb.listDiscountCodesForOrg.mockResolvedValue(remote());
      gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 99 } });
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: "event-1", year: null }])
        .mockResolvedValueOnce([local("dc-1", "SCHOLAR1", linkedToOld)])
        .mockResolvedValueOnce([{ ...CODE_ROW, year: null }]);

      await reconcileScholarshipCodes("org-1");

      expect(queue.enqueue).toHaveBeenCalledWith(
        "givebutter_discount_cleanup",
        expect.objectContaining({ campaignId: "camp-old", discountCodeId: "5", eventId: "event-1" }),
      );
      expect(queue.enqueue.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateSet.mock.invocationCallOrder[0]);
      expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: null, givebutterCampaignId: null });
    });

    it("keeps the old link and creates nothing when the cleanup cannot be queued", async () => {
      tier.resolve.mockResolvedValue(mapping("camp-new"));
      gb.listDiscountCodesForOrg.mockResolvedValue(remote());
      queue.enqueue.mockRejectedValue(new Error("queue down"));
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
        .mockResolvedValueOnce([local("dc-1", "SCHOLAR1", linkedToOld)]);

      await expect(reconcileScholarshipCodes("org-1")).resolves.toMatchObject({ matched: 0, created: 0 });

      expect(mockUpdateSet).not.toHaveBeenCalled();
      expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
    });

    it("queues nothing when the link stays in the same campaign", async () => {
      tier.resolve.mockResolvedValue(mapping("camp-old"));
      gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "SCHOLAR1"]));
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
        .mockResolvedValueOnce([local("dc-1", "SCHOLAR1", linkedToOld)]);

      await reconcileScholarshipCodes("org-1");

      expect(queue.enqueue).not.toHaveBeenCalled();
    });
  });

  it("heals an annual and an event code each in its own scope's campaign (playa-0i3qp.11.4.12)", async () => {
    tier.resolve.mockImplementation(async (_org: string, scope: { eventId?: string }) =>
      mapping(scope.eventId ? "camp-event" : "camp-annual"),
    );
    gb.listDiscountCodesForOrg.mockImplementation(async ({ campaignId }: { campaignId: string }) =>
      campaignId === "camp-event" ? remote([8, "EVENTCODE"]) : remote([7, "ANNUALCODE"]),
    );
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-a", eventId: null, year: 2030 },
        { discountCodeId: "dc-e", eventId: "event-1", year: null },
      ])
      .mockResolvedValueOnce([local("dc-a", "ANNUALCODE"), local("dc-e", "EVENTCODE")]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 2, created: 0, orphansInGivebutter: 0 });
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "7", givebutterCampaignId: "camp-annual" });
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "8", givebutterCampaignId: "camp-event" });
    expect(gb.listDiscountCodesForOrg).toHaveBeenCalledTimes(2);
  });

  it("leaves a code untouched when its event is archived after the snapshot (ADR-132)", async () => {
    tier.resolve.mockImplementation(async (_org: string, scope: { eventId?: string }) =>
      mapping(scope.eventId ? "camp-event" : "camp-annual"),
    );
    gb.listDiscountCodesForOrg.mockImplementation(async ({ campaignId }: { campaignId: string }) =>
      campaignId === "camp-event" ? remote([8, "EVENTCODE"]) : remote([7, "ANNUALCODE"]),
    );
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-a", eventId: null, year: 2030 },
        { discountCodeId: "dc-e", eventId: "event-1", year: null },
      ])
      .mockResolvedValueOnce([local("dc-a", "ANNUALCODE"), local("dc-e", "EVENTCODE")]);
    // The unlocked snapshot saw event-1 published; the locked re-check finds it archived.
    eventWritable.assert.mockImplementation(async (_tx: unknown, _org: string, eventId: string | null) => {
      if (eventId === "event-1") throw new EventReadOnlyError(eventId);
    });

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
    expect(mockUpdateSet).toHaveBeenCalledTimes(1);
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "7", givebutterCampaignId: "camp-annual" });
    expect(logger.logWarning).toHaveBeenCalledWith(
      expect.stringContaining("archived during reconcile"),
      expect.objectContaining({
        extra: expect.objectContaining({ event: "scholarship_reconcile_skipped", discountCodeId: "dc-e" }),
      }),
    );
    expect(logger.logError).not.toHaveBeenCalled();
  });

  it("re-creates nothing for a missing code whose event is archived after the snapshot (ADR-132)", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-event"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote());
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-e", eventId: "event-1", year: null }])
      .mockResolvedValueOnce([local("dc-e", "EVENTCODE", { gbId: "8", gbCampaignId: "camp-old" })]);
    eventWritable.assert.mockRejectedValue(new EventReadOnlyError("event-1"));

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 0, created: 0, orphansInGivebutter: 0 });
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled();
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("lists a campaign shared by two scopes once and reports no false orphans", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-shared"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([7, "ANNUALCODE"], [8, "EVENTCODE"]));
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-a", eventId: null, year: 2030 },
        { discountCodeId: "dc-e", eventId: "event-1", year: null },
      ])
      .mockResolvedValueOnce([
        local("dc-a", "ANNUALCODE", { gbId: "7", gbCampaignId: "camp-shared" }),
        local("dc-e", "EVENTCODE", { gbId: "8", gbCampaignId: "camp-shared" }),
      ]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 2, created: 0, orphansInGivebutter: 0 });
    expect(gb.listDiscountCodesForOrg).toHaveBeenCalledTimes(1);
  });

  it("skips a scope with no mapping and still heals the mapped one", async () => {
    tier.resolve.mockImplementation(async (_org: string, scope: { eventId?: string }) =>
      scope.eventId ? null : mapping("camp-annual"),
    );
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([7, "ANNUALCODE"]));
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-a", eventId: null, year: 2030 },
        { discountCodeId: "dc-e", eventId: "event-1", year: null },
      ])
      .mockResolvedValueOnce([local("dc-a", "ANNUALCODE"), local("dc-e", "EVENTCODE")]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
    expect(gb.listDiscountCodesForOrg).toHaveBeenCalledWith(expect.objectContaining({ campaignId: "camp-annual" }));
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  describe("an unmapped scope with legacy codes still linked (#2380 review)", () => {
    const legacyLink = { gbId: "5", gbCampaignId: "camp-event" };
    const seed = (extra: Record<string, unknown> = {}) =>
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-a", eventId: null, year: 2030 }])
        .mockResolvedValueOnce([local("dc-a", "ANNUALCODE", { ...legacyLink, ...extra })]);

    it("queues the legacy code's delete before clearing its link, and keeps the code active", async () => {
      tier.resolve.mockResolvedValue(null);
      seed();

      await expect(reconcileScholarshipCodes("org-1")).resolves.toEqual({
        matched: 0,
        created: 0,
        orphansInGivebutter: 0,
      });

      expect(queue.enqueue).toHaveBeenCalledWith("givebutter_discount_cleanup", {
        type: "givebutter_discount_cleanup",
        orgId: "org-1",
        campaignId: "camp-event",
        discountCodeId: "5",
        retryCount: 0,
      });
      expect(queue.enqueue.mock.invocationCallOrder[0]).toBeLessThan(mockUpdateSet.mock.invocationCallOrder[0]);
      expect(mockUpdateSet).toHaveBeenCalledTimes(1);
      expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: null, givebutterCampaignId: null });
      expect(gb.listDiscountCodesForOrg).not.toHaveBeenCalled();
    });

    it("keeps the link and queues nothing when the event is archived after the snapshot (ADR-132)", async () => {
      tier.resolve.mockResolvedValue(null);
      mockSelect
        .mockResolvedValueOnce([{ discountCodeId: "dc-e", eventId: "event-1", year: null }])
        .mockResolvedValueOnce([local("dc-e", "EVENTCODE", legacyLink)]);
      eventWritable.assert.mockRejectedValue(new EventReadOnlyError("event-1"));

      await reconcileScholarshipCodes("org-1");

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(mockUpdateSet).not.toHaveBeenCalled();
    });

    it("keeps the link when the cleanup cannot be queued", async () => {
      tier.resolve.mockResolvedValue(null);
      queue.enqueue.mockRejectedValue(new Error("queue down"));
      seed();

      await reconcileScholarshipCodes("org-1");

      expect(mockUpdateSet).not.toHaveBeenCalled();
    });

    it("leaves an inactive legacy code alone", async () => {
      tier.resolve.mockResolvedValue(null);
      seed({ isActive: false });

      await reconcileScholarshipCodes("org-1");

      expect(queue.enqueue).not.toHaveBeenCalled();
      expect(mockUpdateSet).not.toHaveBeenCalled();
    });
  });

  it("resolves only scopes that have an active code", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "ACTIVE"]));
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: null, year: 2030 },
        { discountCodeId: "dc-2", eventId: "event-old", year: null },
      ])
      .mockResolvedValueOnce([local("dc-1", "ACTIVE"), local("dc-2", "OLD", { isActive: false })]);

    await reconcileScholarshipCodes("org-1");

    expect(tier.resolve).toHaveBeenCalledTimes(1);
    expect(tier.resolve).toHaveBeenCalledWith("org-1", { year: 2030 });
  });

  it("reports Givebutter codes with no matching scholarship as orphans (without deleting)", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "SCHOLAR1"], [99, "PROMO"]));
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
      .mockResolvedValueOnce([local("dc-1", "SCHOLAR1", { gbId: "42", gbCampaignId: "camp-1" })]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 1 });
    expect(gb.deleteDiscountCodeForOrg).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled(); // link already fully correct (id + campaign)
  });

  it("re-creates a missing code in its scope's campaign", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-event"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote());
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 5 } });
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-e", eventId: "event-1", year: null }])
      .mockResolvedValueOnce([local("dc-e", "EVENTCODE")])
      .mockResolvedValueOnce([{ ...CODE_ROW, code: "EVENTCODE", year: null }]); // sync's re-lookup

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 0, created: 1, orphansInGivebutter: 0 });
    expect(tier.resolve).toHaveBeenLastCalledWith("org-1", { eventId: "event-1" });
    expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ campaignId: "camp-event" }));
  });

  it("continues the batch when one code's re-create throws", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "MATCHED"]));
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" }); // re-create fails → sync throws
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: null, year: 2030 },
        { discountCodeId: "dc-2", eventId: null, year: 2030 },
      ]) // scholarships
      .mockResolvedValueOnce([
        local("dc-1", "MISSING"),
        local("dc-2", "MATCHED", { gbId: "42", gbCampaignId: "camp-1" }),
      ]) // local codes
      .mockResolvedValueOnce([{ ...CODE_ROW, code: "MISSING", discountValue: "50" }]); // sync's re-lookup of dc-1

    const result = await reconcileScholarshipCodes("org-1");

    // dc-1's re-create threw (caught + logged); dc-2 still matched — the batch was not aborted.
    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
  });

  it("does not count an inactive scholarship's lingering Givebutter code as an orphan", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue(remote([42, "ACTIVE"], [99, "REVOKED"]));
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: null, year: 2030 },
        { discountCodeId: "dc-2", eventId: null, year: 2030 },
      ])
      .mockResolvedValueOnce([
        local("dc-1", "ACTIVE", { gbId: "42", gbCampaignId: "camp-1" }),
        local("dc-2", "REVOKED", { isActive: false }),
      ]);

    const result = await reconcileScholarshipCodes("org-1");

    // REVOKED is a scholarship code (inactive) — excluded from orphans; only ACTIVE is healed.
    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
  });

  it("throws when the Givebutter list fails", async () => {
    tier.resolve.mockResolvedValue(mapping("camp-1"));
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" });
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null, year: 2030 }])
      .mockResolvedValueOnce([local("dc-1", "SCHOLAR1")]);
    await expect(reconcileScholarshipCodes("org-1")).rejects.toThrow(/Givebutter discount-code list failed/);
  });
});
