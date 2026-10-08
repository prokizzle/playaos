import { afterEach, describe, expect, it, vi } from "vitest";

import { GivebutterClient } from "./client";

function jsonResponse(body: unknown, init: { status?: number; headers?: HeadersInit } = {}) {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...((init.headers as Record<string, string>) ?? {}) },
  });
}

describe("GivebutterClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("retries rate-limited requests using the Retry-After delay before returning campaigns", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ error: "slow down" }, { status: 429, headers: { "retry-after": "2" } }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ id: "campaign-1", title: "Camp dues" }] }));

    const resultPromise = new GivebutterClient("gb-key").getCampaigns();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(resultPromise).resolves.toEqual({ data: [{ id: "campaign-1", title: "Camp dues" }] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://api.givebutter.com/v1/campaigns?per_page=100",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer gb-key",
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  it("rejects successful responses with an invalid campaign schema", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ data: [{ id: "campaign-1" }] }));

    await expect(new GivebutterClient("gb-key").getCampaigns()).rejects.toMatchObject({
      name: "GivebutterApiError",
      statusCode: 200,
      message: expect.stringContaining("Invalid response shape"),
    });
  });

  it("returns campaign items for a valid campaign id", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({
        data: [{ id: "item-1", name: "Dues tier", price: 500, campaign_id: "campaign-1" }],
      }),
    );

    await expect(new GivebutterClient("gb-key").getItems("campaign-1")).resolves.toEqual({
      data: [{ id: "item-1", name: "Dues tier", price: 500, campaign_id: "campaign-1" }],
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns/campaign-1/items",
      expect.any(Object),
    );
  });

  it("preserves parsed error bodies on non-retriable API failures", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ message: "Invalid API key" }, { status: 401 }));

    await expect(
      new GivebutterClient("gb-key").getTransactions({ limit: 25, after: "cursor-1" }),
    ).rejects.toMatchObject({
      name: "GivebutterApiError",
      statusCode: 401,
      responseBody: { message: "Invalid API key" },
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/transactions?limit=25&after=cursor-1",
      expect.any(Object),
    );
  });

  it("creates a webhook via POST and returns the resource with its signing secret", async () => {
    const webhook = {
      id: "wh-1",
      url: "https://brc.playaos.app/api/webhooks/givebutter",
      signature: "whsec_abc",
      events: ["transaction.succeeded"],
      enabled: true,
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ data: webhook }));

    await expect(
      new GivebutterClient("gb-key").createWebhook({ url: webhook.url, events: ["transaction.succeeded"] }),
    ).resolves.toEqual(webhook);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ url: webhook.url, events: ["transaction.succeeded"] }),
        headers: expect.objectContaining({ Authorization: "Bearer gb-key", "Content-Type": "application/json" }),
      }),
    );
  });

  it("accepts a create response that omits the signature key (re-read path handles it)", async () => {
    // Givebutter may omit `signature` on create; the schema must not reject it.
    const webhook = { id: "wh-1", url: "https://brc.playaos.app/api/webhooks/givebutter", events: [] };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ data: webhook }));

    await expect(new GivebutterClient("gb-key").createWebhook({ url: webhook.url, events: [] })).resolves.toMatchObject(
      { id: "wh-1" },
    );
  });

  it("accepts Givebutter's bare webhook response from create", async () => {
    const webhook = {
      id: "wh-1",
      name: null,
      signature: "whsec_abc",
      events: ["transaction.succeeded"],
      enabled: true,
      url: "https://brc.playaos.app/api/webhooks/givebutter",
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse(webhook, { status: 201 }));

    await expect(
      new GivebutterClient("gb-key").createWebhook({ url: webhook.url, events: webhook.events }),
    ).resolves.toEqual(webhook);
  });

  it("lists webhooks and ignores the pagination envelope fields", async () => {
    const webhook = {
      id: "wh-1",
      url: "https://brc.playaos.app/api/webhooks/givebutter",
      signature: "whsec_abc",
      events: [],
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ data: [webhook], links: { next: null }, meta: { total: 1 } }),
    );

    await expect(new GivebutterClient("gb-key").listWebhooks()).resolves.toEqual({ data: [webhook] });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks?per_page=100",
      expect.any(Object),
    );
  });

  it("fetches all webhook pages", async () => {
    const firstWebhook = { id: "wh-1", url: "https://brc.playaos.app/api/webhooks/givebutter", signature: "whsec_1" };
    const secondWebhook = { id: "wh-2", url: "https://brc.playaos.app/api/webhooks/givebutter", signature: "whsec_2" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ data: [firstWebhook], meta: { last_page: 2 } }))
      .mockResolvedValueOnce(jsonResponse({ data: [secondWebhook], meta: { last_page: 2 } }));

    await expect(new GivebutterClient("gb-key").listWebhooks()).resolves.toEqual({
      data: [firstWebhook, secondWebhook],
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.givebutter.com/v1/webhooks?per_page=100&page=2",
      expect.any(Object),
    );
  });

  it("accepts numeric-string pagination metadata", async () => {
    const webhook = { id: "wh-1", url: "https://brc.playaos.app/api/webhooks/givebutter", signature: "whsec_1" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ data: [webhook], meta: { last_page: "2" } }))
      .mockResolvedValueOnce(jsonResponse({ data: [], meta: { last_page: "2" } }));

    await expect(new GivebutterClient("gb-key").listWebhooks()).resolves.toEqual({ data: [webhook] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("accepts an empty webhook page with zero pagination metadata", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ data: [], meta: { last_page: 0 } }));

    await expect(new GivebutterClient("gb-key").listWebhooks()).resolves.toEqual({ data: [] });
  });

  it("fetches a single webhook by id, unwrapping the data envelope", async () => {
    const webhook = {
      id: "wh-1",
      url: "https://brc.playaos.app/api/webhooks/givebutter",
      signature: "whsec_late",
      events: [],
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(jsonResponse({ data: webhook }));

    await expect(new GivebutterClient("gb-key").getWebhook("wh-1")).resolves.toEqual(webhook);
    expect(globalThis.fetch).toHaveBeenCalledWith("https://api.givebutter.com/v1/webhooks/wh-1", expect.any(Object));
  });

  it("lists webhook activities with status and page filters", async () => {
    const activity = {
      id: "act-1",
      webhook_id: "wh-1",
      status: "failed",
      status_description: "Failed",
      event: "transaction.succeeded",
      url: "https://brc.playaos.app/api/webhooks/givebutter",
      payload: { event: "transaction.succeeded", data: { id: "tx-1" } },
      response: { error: "boom" },
      created_at: "2026-06-03T22:00:00.000Z",
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ data: [activity], meta: { current_page: 2, last_page: 5 } }),
    );

    await expect(
      new GivebutterClient("gb-key").listWebhookActivities("wh-1", { status: "failed", page: 2 }),
    ).resolves.toEqual({
      data: [activity],
      meta: { current_page: 2, last_page: 5 },
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks/wh-1/activities?status=failed&page=2",
      expect.any(Object),
    );
  });

  it("updates a webhook via PUT", async () => {
    const url = "https://brc.playaos.app/api/webhooks/givebutter";
    const events = ["transaction.succeeded", "refund.created"];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ data: { id: "wh-1", url, signature: "whsec_abc", events } }));

    await new GivebutterClient("gb-key").updateWebhook("wh-1", { url, events });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks/wh-1",
      expect.objectContaining({ method: "PUT", body: JSON.stringify({ url, events }) }),
    );
  });
});

it("reads every ticket-item catalog page with source IDs and active state", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(
      jsonResponse({
        data: [{ id: 1, campaign_id: 9, name: "Base", price: "995", active: true }],
        meta: { last_page: 2 },
      }),
    )
    .mockResolvedValueOnce(
      jsonResponse({
        data: [{ id: 2, campaign_id: 9, name: "Inactive", price: 50, active: false }],
        meta: { last_page: 2 },
      }),
    );
  try {
    expect(await new GivebutterClient("key").getCampaignTicketItems("9")).toEqual([
      { id: 1, campaign_id: 9, name: "Base", price: 995, active: true },
      { id: 2, campaign_id: 9, name: "Inactive", price: 50, active: false },
    ]);
    expect(fetch.mock.calls[1][0]).toContain("/campaigns/9/items/tickets?per_page=100&page=2");
  } finally {
    fetch.mockRestore();
  }
});
it("refuses a truncated catalog instead of replacing cache with partial data", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(jsonResponse({ data: [], meta: { last_page: 101 } }));
  try {
    await expect(new GivebutterClient("key").getCatalogCampaigns()).rejects.toThrow("exceeds supported page count");
  } finally {
    fetch.mockRestore();
  }
});
