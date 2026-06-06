import { describe, expect, it, vi } from "vitest";

const clientMock = vi.hoisted(() => ({
  campaigns: {
    list: vi.fn(),
    discountCodes: { list: vi.fn(), create: vi.fn() },
    tickets: { create: vi.fn() },
  },
}));

vi.mock("@playa-os/portal-infra/integrations/givebutter/client", () => ({
  createGivebutterClient: () => clientMock,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import {
  createDiscountCodeForOrg,
  createTicketForOrg,
  listCampaignsForOrg,
  listDiscountCodesForOrg,
} from "./campaigns";

function mockDb(apiKey: string | null, isActive = true) {
  return {
    query: {
      givebutterIntegrations: { findFirst: () => Promise.resolve(apiKey ? { apiKey, isActive } : undefined) },
    },
  } as never;
}

describe("listCampaignsForOrg", () => {
  it("returns campaigns when integration is active", async () => {
    clientMock.campaigns.list.mockResolvedValue({ data: [{ id: 1, title: "Camp" }] });
    const result = await listCampaignsForOrg({ db: mockDb("k"), orgId: "org-1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
  });

  it("returns not_found when integration is not set up", async () => {
    const result = await listCampaignsForOrg({ db: mockDb(null), orgId: "org-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_found");
  });
});

describe("createDiscountCodeForOrg", () => {
  it("creates a discount code", async () => {
    clientMock.campaigns.discountCodes.create.mockResolvedValue({ data: { id: 5, code: "EARLY25" } });
    const result = await createDiscountCodeForOrg({
      db: mockDb("k"),
      orgId: "org-1",
      campaignId: 1,
      code: "EARLY25",
      type: "percentage",
      amount: 25,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.value as { code: string }).code).toBe("EARLY25");
  });
});

describe("createTicketForOrg", () => {
  it("creates a ticket", async () => {
    clientMock.campaigns.tickets.create.mockResolvedValue({ data: { id: 10, name: "Early Bird", price: 50 } });
    const result = await createTicketForOrg({
      db: mockDb("k"),
      orgId: "org-1",
      campaignId: 1,
      name: "Early Bird",
      price: 50,
    });
    expect(result.ok).toBe(true);
  });
});
