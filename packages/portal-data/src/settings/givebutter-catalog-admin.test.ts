import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  secrets: vi.fn(),
  campaigns: vi.fn(),
  items: vi.fn(),
  year: vi.fn(),
  where: vi.fn(),
  insert: vi.fn(),
  values: vi.fn(),
  upsert: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { select: () => ({ from: () => ({ where: m.where }) }), insert: m.insert },
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("../givebutter/client", () => ({
  GivebutterClient: class {
    getCatalogCampaigns = m.campaigns;
    getCampaignTicketItems = m.items;
  },
}));
vi.mock("../queries/active-year", () => ({ getActiveYear: m.year }));
const { updateAdminGivebutterCatalog } = await import("./givebutter-catalog-admin");
beforeEach(() => {
  vi.resetAllMocks();
  m.secrets.mockResolvedValue({ apiKey: "key" });
  m.campaigns.mockResolvedValue([{ id: 1, title: "Dues", status: "active" }]);
  m.items.mockResolvedValue([{ id: 2, campaign_id: 1, name: "Base", price: 995, active: true }]);
  m.year.mockResolvedValue({ year: 2030 });
  m.where.mockResolvedValue([{ id: "fee" }]);
  m.insert.mockReturnValue({ values: m.values });
  m.values.mockReturnValue({ onConflictDoUpdate: m.upsert });
});
it("preserves old cache if one provider page fails", async () => {
  m.items.mockRejectedValue(new Error("provider unavailable"));
  await expect(updateAdminGivebutterCatalog("org", { action: "sync" })).rejects.toThrow("provider unavailable");
  expect(m.insert).not.toHaveBeenCalled();
});
it("atomically replaces both cached collections only after all reads succeed", async () => {
  await expect(updateAdminGivebutterCatalog("org", { action: "sync" })).resolves.toEqual({ campaigns: 1, items: 1 });
  const saved = m.values.mock.calls[0][0];
  expect(saved.orgId).toBe("org");
  expect(JSON.parse(saved.value)).toMatchObject({
    campaigns: [{ id: 1, status: "active" }],
    items: [{ id: 2, campaignId: 1, active: true }],
  });
});
it("refuses inactive campaign or wrong campaign item", async () => {
  m.campaigns.mockResolvedValue([{ id: 1, status: "archived" }]);
  await expect(
    updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.insert).not.toHaveBeenCalled();
  m.campaigns.mockResolvedValue([{ id: 1, status: "active" }]);
  m.items.mockResolvedValue([{ id: 2, campaign_id: 99, active: true }]);
  await expect(
    updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
  ).rejects.toMatchObject({ code: "conflict" });
});
it("writes exact selected item onto the active year's base-dues fee mapping", async () => {
  await updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 });
  expect(m.values).toHaveBeenCalledWith({ orgId: "org", feeTierId: "fee", campaignId: "1", itemId: "2" });
});
it("does not invent a base-dues tier", async () => {
  m.where.mockResolvedValue([]);
  await expect(
    updateAdminGivebutterCatalog("org", { action: "set_active_tier", tier: "base_dues", campaignId: 1, itemId: 2 }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(m.insert).not.toHaveBeenCalled();
});
