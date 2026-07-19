import { beforeEach, describe, expect, it, vi } from "vitest";

const clientMock = vi.hoisted(() => ({
  campaigns: {
    list: vi.fn(),
    discountCodes: { list: vi.fn(), create: vi.fn() },
    tickets: { create: vi.fn() },
  },
}));
const createGivebutterClientMock = vi.hoisted(() => vi.fn(() => clientMock));
const logErrorMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-infra/integrations/givebutter/client", () => ({
  createGivebutterClient: createGivebutterClientMock,
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: logErrorMock }));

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

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listCampaignsForOrg", () => {
  it("returns campaigns when integration is active", async () => {
    clientMock.campaigns.list.mockResolvedValue({ data: [{ id: 1, title: "Camp" }] });
    const result = await listCampaignsForOrg({ db: mockDb("k"), orgId: "org-1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toHaveLength(1);
    expect(createGivebutterClientMock).toHaveBeenCalledWith({ apiKey: "k" });
  });

  it("returns not_found when integration is not set up", async () => {
    const result = await listCampaignsForOrg({ db: mockDb(null), orgId: "org-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_found");
  });

  it("does not call Givebutter when the integration is inactive", async () => {
    const result = await listCampaignsForOrg({ db: mockDb("k", false), orgId: "org-1" });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_found");
    expect(createGivebutterClientMock).not.toHaveBeenCalled();
    expect(clientMock.campaigns.list).not.toHaveBeenCalled();
  });
});

describe("createDiscountCodeForOrg", () => {
  it("creates a discount code with the official Givebutter body", async () => {
    clientMock.campaigns.discountCodes.create.mockResolvedValue({ data: { id: 5, code: "EARLY25" } });
    const result = await createDiscountCodeForOrg({
      db: mockDb("k"),
      orgId: "org-1",
      campaignId: "1",
      code: "EARLY25",
      type: "percent",
      value: 25,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.code).toBe("EARLY25");
    expect(clientMock.campaigns.discountCodes.create).toHaveBeenCalledWith(1, {
      code: "EARLY25",
      value: 25,
      type: "percent",
    });
  });

  it.each(["not-a-number", ""])(
    "rejects an invalid campaign id (%j) without calling Givebutter",
    async (campaignId) => {
      const result = await createDiscountCodeForOrg({
        db: mockDb("k"),
        orgId: "org-1",
        campaignId,
        code: "X",
        value: 10,
        type: "percent",
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("not_found");
      expect(clientMock.campaigns.discountCodes.create).not.toHaveBeenCalled();
    },
  );
});

describe("listDiscountCodesForOrg", () => {
  it("lists discount codes for the requested campaign with the org API key", async () => {
    clientMock.campaigns.discountCodes.list.mockResolvedValue({ data: [{ id: 5, code: "EARLY25" }] });

    const result = await listDiscountCodesForOrg({ db: mockDb("secret-key"), orgId: "org-1", campaignId: "123" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual([{ id: 5, code: "EARLY25" }]);
    expect(createGivebutterClientMock).toHaveBeenCalledWith({ apiKey: "secret-key" });
    expect(clientMock.campaigns.discountCodes.list).toHaveBeenCalledWith(123, 1);
  });

  it("follows pagination and returns codes from every page", async () => {
    clientMock.campaigns.discountCodes.list
      .mockResolvedValueOnce({ data: [{ id: 1, code: "A" }], meta: { current_page: 1, last_page: 2 } })
      .mockResolvedValueOnce({ data: [{ id: 2, code: "B" }], meta: { current_page: 2, last_page: 2 } });

    const result = await listDiscountCodesForOrg({ db: mockDb("k"), orgId: "org-1", campaignId: "123" });

    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value).toEqual([
        { id: 1, code: "A" },
        { id: 2, code: "B" },
      ]);
    expect(clientMock.campaigns.discountCodes.list).toHaveBeenCalledTimes(2);
    expect(clientMock.campaigns.discountCodes.list).toHaveBeenNthCalledWith(2, 123, 2);
  });

  it("stops paginating when meta.last_page is missing (no infinite loop)", async () => {
    clientMock.campaigns.discountCodes.list.mockResolvedValue({
      data: [{ id: 1, code: "A" }],
      meta: { current_page: 1 }, // malformed: no last_page
    });

    const result = await listDiscountCodesForOrg({ db: mockDb("k"), orgId: "org-1", campaignId: "123" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual([{ id: 1, code: "A" }]);
    expect(clientMock.campaigns.discountCodes.list).toHaveBeenCalledTimes(1);
  });

  it("handles numeric-string meta and fails loud past the page cap", async () => {
    // last_page as a string, always ahead of current_page → never completes → exceeds MAX_PAGES.
    clientMock.campaigns.discountCodes.list.mockResolvedValue({
      data: [{ id: 1, code: "A" }],
      meta: { current_page: "1", last_page: "999" },
    });

    const result = await listDiscountCodesForOrg({ db: mockDb("k"), orgId: "org-1", campaignId: "123" });

    expect(result.ok).toBe(false); // the throw is mapped to an internal failure — no silent partial list
    if (!result.ok) expect(result.code).toBe("internal");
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

  it("maps Givebutter API failures to an internal result and logs action context", async () => {
    const error = new Error("Givebutter unavailable");
    clientMock.campaigns.tickets.create.mockRejectedValue(error);

    const result = await createTicketForOrg({
      db: mockDb("k"),
      orgId: "org-1",
      campaignId: 1,
      name: "Early Bird",
      price: 50,
    });

    expect(result).toEqual({ ok: false, code: "internal", error: "Givebutter API request failed" });
    expect(logErrorMock).toHaveBeenCalledWith(error, {
      action: "givebutter/createTicket",
      extra: { orgId: "org-1" },
    });
  });
});
