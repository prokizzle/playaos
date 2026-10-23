import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  listCampaigns: vi.fn(),
  listCampaignTicketItems: vi.fn(),
  logInfo: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    rpc: mocks.rpc,
  })),
}));

vi.mock("./client", () => ({
  GivebutterClient: vi.fn(function GivebutterClient() {
    return {
      listCampaigns: mocks.listCampaigns,
      listCampaignTicketItems: mocks.listCampaignTicketItems,
    };
  }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logInfo: mocks.logInfo,
  logError: vi.fn(),
}));

import { syncGivebutterCatalog } from "./sync-catalog";

describe("syncGivebutterCatalog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ error: null });
  });

  it("walks all campaign pages then all item pages, calls RPC once", async () => {
    mocks.listCampaigns
      .mockResolvedValueOnce({
        data: [{ id: 1, code: "A", title: "C1", type: "event", status: "active" }],
        meta: { current_page: 1, last_page: 2, per_page: 1, total: 2 },
      })
      .mockResolvedValueOnce({
        data: [{ id: 2, code: "B", title: "C2", type: "event", status: "active" }],
        meta: { current_page: 2, last_page: 2, per_page: 1, total: 2 },
      });
    mocks.listCampaignTicketItems
      .mockResolvedValueOnce({
        data: [{ id: 10, campaign_id: 1, name: "T1", price: "100.00", subtype: "physical", active: true }],
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
      })
      .mockResolvedValueOnce({
        data: [{ id: 20, campaign_id: 2, name: "T2", price: "200.00", subtype: "physical", active: true }],
        meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
      });

    const result = await syncGivebutterCatalog();

    expect(mocks.listCampaigns).toHaveBeenCalledTimes(2);
    expect(mocks.listCampaignTicketItems).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ campaigns: { upserted: 2 }, items: { upserted: 2 } });
  });

  it("aborts before any DB write if a page errors", async () => {
    mocks.listCampaigns.mockRejectedValue(new Error("network blip"));

    await expect(syncGivebutterCatalog()).rejects.toThrow("network blip");

    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
