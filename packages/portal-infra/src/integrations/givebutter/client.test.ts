import { beforeEach, describe, expect, it, vi } from "vitest";

import { createGivebutterClient } from "./client";

beforeEach(() => {
  vi.restoreAllMocks();
});

function mockFetch(status: number, body: unknown) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
  );
}

describe("createGivebutterClient", () => {
  it("lists campaigns with Bearer auth", async () => {
    mockFetch(200, { data: [{ id: 1, title: "Camp" }], links: {}, meta: {} });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.campaigns.list();
    expect(result.data).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.givebutter.com/v1/campaigns",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer gb_key_123" }),
      }),
    );
  });

  it("creates a discount code", async () => {
    mockFetch(200, { data: { id: 5, code: "EARLY25", type: "percentage", amount: 25 } });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.campaigns.discountCodes.create(1, {
      code: "EARLY25",
      type: "percentage",
      amount: 25,
      active: true,
    });
    expect((result as { data: Record<string, unknown> }).data.code).toBe("EARLY25");
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.givebutter.com/v1/campaigns/1/discount-codes");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toMatchObject({ code: "EARLY25", type: "percentage", amount: 25 });
  });

  it("throws on non-2xx responses", async () => {
    mockFetch(422, { message: "Validation error", errors: { title: ["required"] } });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    await expect(client.campaigns.create({ title: "", type: "fundraise" })).rejects.toMatchObject({ status: 422 });
  });

  it("creates a campaign ticket", async () => {
    mockFetch(200, { data: { id: 10, name: "Early Bird", price: 50, total_quantity: 100 } });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.campaigns.tickets.create(1, { name: "Early Bird", price: 50, total_quantity: 100 });
    expect((result as { data: Record<string, unknown> }).data.name).toBe("Early Bird");
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.givebutter.com/v1/campaigns/1/items/tickets");
    expect(init.method).toBe("POST");
  });

  it("lists transactions", async () => {
    mockFetch(200, { data: [{ id: 1, amount: 100 }] });
    const client = createGivebutterClient({ apiKey: "gb_key_123" });
    const result = await client.transactions.list();
    expect(result.data).toHaveLength(1);
  });
});
