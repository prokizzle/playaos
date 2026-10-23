import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { GivebutterClient } from "./client";
import { GivebutterApiError } from "./errors";

vi.stubEnv("GIVEBUTTER_API_TOKEN", "test-token");

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("GivebutterClient - discount codes", () => {
  beforeEach(() => vi.restoreAllMocks());
  afterEach(() => vi.restoreAllMocks());

  it("listDiscountCodes hits the campaign-scoped path with Bearer auth", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 1,
              campaign_id: 42,
              code: "TEST",
              type: "fixed",
              amount: 100,
              used: 0,
              uses: 1,
              active: true,
              starts_at: null,
              expires_at: null,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.listDiscountCodes(42);

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns/42/discount-codes?page=1",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer test-token" }),
      }),
    );
    expect(result.data[0].code).toBe("TEST");
  });

  it("accepts Givebutter discount-code timestamps without ISO separators", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 1,
              campaign_id: 42,
              code: "TEST",
              type: "fixed",
              amount: 100,
              used: 0,
              uses: 1,
              active: true,
              starts_at: null,
              expires_at: null,
              created_at: "2026-06-03 21:23:19",
              updated_at: "2026-06-03 22:39:44",
            },
          ],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.listDiscountCodes(42);

    expect(result.data[0].created_at).toBe("2026-06-03T21:23:19.000Z");
    expect(result.data[0].updated_at).toBe("2026-06-03T22:39:44.000Z");
  });

  it("createDiscountCode is blocked in readonly mode", async () => {
    const client = new GivebutterClient({ readonly: true });
    await expect(
      client.createDiscountCode(42, {
        code: "X",
        type: "fixed",
        amount: 100,
        uses: 1,
        items: [1],
        all_items: false,
        active: true,
      }),
    ).rejects.toThrow(GivebutterApiError);
  });

  it("rejects invalid page values before sending a request", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const client = new GivebutterClient({ readonly: false });

    await expect(client.listDiscountCodes(42, { page: 0 })).rejects.toMatchObject({
      code: "validation",
      status: 400,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GivebutterClient - campaigns + items", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("listCampaigns walks paginated response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: 100, code: "ABC", title: "Test", type: "event", status: "active", url: null }],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.listCampaigns();
    expect(result.data[0].title).toBe("Test");
    expect(result.meta.last_page).toBe(1);
  });

  it("getCampaign parses a single campaign response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ id: 100, code: "ABC", title: "Test", type: "event", status: "active", url: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    const result = await client.getCampaign(100);
    expect(result.title).toBe("Test");
  });

  it("listCampaignTicketItems hits the items/tickets path", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: 1, campaign_id: 100, name: "Base Dues", price: "995.00", subtype: "physical", active: true }],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listCampaignTicketItems(100);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns/100/items/tickets?page=1",
      expect.objectContaining({ method: "GET" }),
    );
  });
});

describe("GivebutterClient - webhook activities + transactions", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("listWebhookActivities filters by status", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listWebhookActivities("abc-123", { status: "failed" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/webhooks/abc-123/activities?status=failed&page=1",
      expect.anything(),
    );
  });

  it("listTransactions supports updated_since query", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [],
          links: { first: null, last: null, prev: null, next: null },
          meta: { current_page: 1, last_page: 1, per_page: 20, total: 0 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const client = new GivebutterClient({ readonly: false });
    await client.listTransactions({ updatedSince: "2026-06-01T00:00:00Z" });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("updated_since=2026-06-01T00%3A00%3A00Z"),
      expect.anything(),
    );
  });
});

describe("GivebutterClient - retry + error mapping", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("retries on 429 honoring Retry-After header in seconds", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return new Response("", { status: 429, headers: { "Retry-After": "0" } });
      }
      return new Response(
        JSON.stringify({
          data: {
            id: 1,
            campaign_id: 42,
            code: "T",
            type: "fixed",
            amount: 1,
            used: 0,
            uses: 1,
            active: true,
            starts_at: null,
            expires_at: null,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new GivebutterClient({ readonly: false });
    const result = await client.getDiscountCode(42, 1);
    expect(calls).toBe(2);
    expect(result.id).toBe(1);
  });

  it("fetches a single discount code from the campaign-scoped endpoint", async () => {
    let requestedUrl = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      requestedUrl = String(input);
      return new Response(
        JSON.stringify({
          data: {
            id: 1,
            campaign_id: 42,
            code: "T",
            type: "fixed",
            amount: 1,
            used: 0,
            uses: 1,
            active: true,
            starts_at: null,
            expires_at: null,
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const client = new GivebutterClient({ readonly: false });
    await client.getDiscountCode(42, 1);
    // Regression: the unscoped /discount-codes/{id} path 404s; codes are nested under the campaign.
    expect(requestedUrl).toBe("https://api.givebutter.com/v1/campaigns/42/discount-codes/1");
  });

  it("maps 422 to validation error code", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Duplicate code" }), { status: 422 }),
    );
    const client = new GivebutterClient({ readonly: false });
    await expect(
      client.createDiscountCode(42, {
        code: "X",
        type: "fixed",
        amount: 1,
        uses: 1,
        items: [1],
        all_items: false,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "validation", status: 422 });
    // Expected caller-handled business conflict — Axiom warning only (WAFFLES-ADMIN-8B/8H).
    expect(logWarning).toHaveBeenCalledWith(
      expect.stringContaining("failed: 422"),
      expect.objectContaining({ action: "givebutter:createDiscountCode" }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("maps 404 to not_found", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Not found" }), { status: 404 }),
    );
    const client = new GivebutterClient({ readonly: false });
    await expect(client.getDiscountCode(42, 99999)).rejects.toMatchObject({ code: "not_found" });
  });

  it("retries 5xx once then surfaces server error", async () => {
    let calls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      calls++;
      return new Response("", { status: 502 });
    });

    const client = new GivebutterClient({ readonly: false });
    await expect(client.getDiscountCode(42, 1)).rejects.toMatchObject({ code: "server", status: 502 });
    expect(calls).toBe(2);
  });
});
