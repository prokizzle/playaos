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
      "https://api.givebutter.com/v1/campaigns",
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
});
