import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockUpdateSet } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockUpdateSet: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: () => ({ limit: () => mockSelect() }) }) }),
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
vi.mock("@playa-os/db/schema", () => ({ discountCodes: {}, discountsApplied: {} }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const gb = vi.hoisted(() => ({
  createDiscountCodeForOrg: vi.fn(),
  deleteDiscountCodeForOrg: vi.fn(),
  listDiscountCodesForOrg: vi.fn(),
  resolveDuesCampaignId: vi.fn(),
}));
vi.mock("../givebutter/campaigns", () => gb);

import { deactivateDiscountCode, syncScholarshipCodeToGivebutter } from "./scholarship-sync";

const CODE_ROW = {
  code: "SCHOLAR1",
  discountType: "fixed",
  discountValue: "80",
  validUntil: null,
  givebutterDiscountCodeId: null,
};

beforeEach(() => vi.clearAllMocks());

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
