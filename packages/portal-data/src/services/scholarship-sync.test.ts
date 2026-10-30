import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockUpdateSet } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockUpdateSet: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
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
    update: () => ({
      set: (v: unknown) => ({
        where: () => {
          mockUpdateSet(v);
          return Promise.resolve();
        },
      }),
    }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({ discountCodes: {}, discountsApplied: {}, scholarships: {} }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const gb = vi.hoisted(() => ({
  createDiscountCodeForOrg: vi.fn(),
  deleteDiscountCodeForOrg: vi.fn(),
  listDiscountCodesForOrg: vi.fn(),
  resolveDuesCampaignId: vi.fn(),
}));
vi.mock("../givebutter/campaigns", () => gb);

import {
  deactivateDiscountCode,
  reactivateDiscountCode,
  reconcileScholarshipCodes,
  syncScholarshipCodeToGivebutter,
} from "./scholarship-sync";

const CODE_ROW = {
  code: "SCHOLAR1",
  discountType: "fixed",
  discountValue: "80",
  validUntil: null,
  givebutterDiscountCodeId: null,
};

beforeEach(() => vi.clearAllMocks());

it("reactivates an event scholarship code locally without Givebutter sync", async () => {
  await reactivateDiscountCode("dc-1", "org-1", undefined, "event-1");
  expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: true });
  expect(gb.resolveDuesCampaignId).not.toHaveBeenCalled();
  expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
});

describe("syncScholarshipCodeToGivebutter", () => {
  it("creates a Givebutter code and stores its id + campaign", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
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
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: { id: 5 } });

    await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(gb.createDiscountCodeForOrg).toHaveBeenCalledWith(expect.objectContaining({ type: "percent", value: 10 }));
  });

  it("stays local-only (no create) when the org has no dues campaign", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue(null);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "no_campaign" });
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("skips an unsupported set_price type without calling Givebutter", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, discountType: "set_price" }]);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "unsupported_type" });
    expect(gb.resolveDuesCampaignId).not.toHaveBeenCalled();
    expect(gb.createDiscountCodeForOrg).not.toHaveBeenCalled();
  });

  it("treats a missing/inactive integration as local-only", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "not_found", error: "inactive" });

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "not_configured" });
    expect(mockUpdateSet).not.toHaveBeenCalled();
  });

  it("throws on a real Givebutter API failure (so the caller can compensate)", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" });

    await expect(syncScholarshipCodeToGivebutter("dc-1", "org-1")).rejects.toThrow(
      /Givebutter discount-code create failed/,
    );
  });

  it("resolves the id via list when the create response omits it", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: {} });
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: true, value: [{ id: 7, code: "SCHOLAR1" }] });

    await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "7", givebutterCampaignId: "camp-1" });
  });

  it("does not throw when the id can't be resolved — leaves it for reconcile, no rollback", async () => {
    mockSelect.mockResolvedValue([CODE_ROW]);
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: true, value: {} }); // created, no id
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: false, code: "internal", error: "network" }); // list fails

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: false, reason: "id_unresolved" });
    expect(mockUpdateSet).not.toHaveBeenCalled(); // no linkage stored, no throw → caller keeps the row
  });

  it("is a no-op when the code is already linked", async () => {
    mockSelect.mockResolvedValue([{ ...CODE_ROW, givebutterDiscountCodeId: "99" }]);

    const result = await syncScholarshipCodeToGivebutter("dc-1", "org-1");

    expect(result).toEqual({ synced: true });
    expect(gb.resolveDuesCampaignId).not.toHaveBeenCalled();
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

  it("only flips local state when there is no linked Givebutter code", async () => {
    mockSelect.mockResolvedValue([{ givebutterDiscountCodeId: null, givebutterCampaignId: null }]);

    await deactivateDiscountCode("dc-1", "org-1");

    expect(mockUpdateSet).toHaveBeenCalledWith({ isActive: false });
    expect(gb.deleteDiscountCodeForOrg).not.toHaveBeenCalled();
  });
});

describe("reconcileScholarshipCodes", () => {
  it("returns zeros and skips Givebutter when the org has no dues campaign", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue(null);
    const result = await reconcileScholarshipCodes("org-1");
    expect(result).toEqual({ matched: 0, created: 0, orphansInGivebutter: 0 });
    expect(gb.listDiscountCodesForOrg).not.toHaveBeenCalled();
  });

  it("counts a matched code and backfills a missing link", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: true, value: [{ id: 42, code: "SCHOLAR1" }] });
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null }]) // scholarships
      .mockResolvedValueOnce([{ id: "dc-1", code: "SCHOLAR1", gbId: null, isActive: true }]); // local codes

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
    expect(mockUpdateSet).toHaveBeenCalledWith({ givebutterDiscountCodeId: "42", givebutterCampaignId: "camp-1" });
  });

  it("reports Givebutter codes with no matching scholarship as orphans (without deleting)", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.listDiscountCodesForOrg.mockResolvedValue({
      ok: true,
      value: [
        { id: 42, code: "SCHOLAR1" },
        { id: 99, code: "PROMO" },
      ],
    });
    mockSelect
      .mockResolvedValueOnce([{ discountCodeId: "dc-1", eventId: null }])
      .mockResolvedValueOnce([{ id: "dc-1", code: "SCHOLAR1", gbId: "42", gbCampaignId: "camp-1", isActive: true }]);

    const result = await reconcileScholarshipCodes("org-1");

    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 1 });
    expect(gb.deleteDiscountCodeForOrg).not.toHaveBeenCalled();
    expect(mockUpdateSet).not.toHaveBeenCalled(); // link already fully correct (id + campaign)
  });

  it("continues the batch when one code's re-create throws", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: true, value: [{ id: 42, code: "MATCHED" }] });
    gb.createDiscountCodeForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" }); // re-create fails → sync throws
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: null },
        { discountCodeId: "dc-2", eventId: null },
      ]) // scholarships
      .mockResolvedValueOnce([
        { id: "dc-1", code: "MISSING", gbId: null, gbCampaignId: null, isActive: true },
        { id: "dc-2", code: "MATCHED", gbId: "42", gbCampaignId: "camp-1", isActive: true },
      ]) // active local codes
      .mockResolvedValueOnce([
        {
          code: "MISSING",
          discountType: "fixed",
          discountValue: "50",
          validUntil: null,
          givebutterDiscountCodeId: null,
        },
      ]); // sync's re-lookup of dc-1

    const result = await reconcileScholarshipCodes("org-1");

    // dc-1's re-create threw (caught + logged); dc-2 still matched — the batch was not aborted.
    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
  });

  it("does not count an inactive scholarship's lingering Givebutter code as an orphan", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.listDiscountCodesForOrg.mockResolvedValue({
      ok: true,
      value: [
        { id: 42, code: "ACTIVE" },
        { id: 99, code: "REVOKED" }, // lingers in Givebutter for a revoked scholarship
      ],
    });
    mockSelect
      .mockResolvedValueOnce([
        { discountCodeId: "dc-1", eventId: null },
        { discountCodeId: "dc-2", eventId: null },
        { discountCodeId: "dc-3", eventId: "event-1" },
      ])
      .mockResolvedValueOnce([
        { id: "dc-1", code: "ACTIVE", gbId: "42", isActive: true },
        { id: "dc-2", code: "REVOKED", gbId: null, isActive: false },
      ]);

    const result = await reconcileScholarshipCodes("org-1");

    // REVOKED is a scholarship code (inactive) — excluded from orphans; only ACTIVE is healed.
    expect(result).toEqual({ matched: 1, created: 0, orphansInGivebutter: 0 });
  });

  it("throws when the Givebutter list fails", async () => {
    gb.resolveDuesCampaignId.mockResolvedValue("camp-1");
    gb.listDiscountCodesForOrg.mockResolvedValue({ ok: false, code: "internal", error: "500" });
    await expect(reconcileScholarshipCodes("org-1")).rejects.toThrow(/Givebutter discount-code list failed/);
  });
});
