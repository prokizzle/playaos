import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { createPublicMarketplaceClient } from "./public-marketplace";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

afterEach(() => fetchMock.mockReset());
afterAll(() => vi.unstubAllGlobals());

describe("createPublicMarketplaceClient", () => {
  it("POSTs createListing to /api/public/marketplace/listings with the Bearer token", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: "new-id" }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example/", getToken: () => "jwt-1" });

    const result = await client.createListing({
      category: "for_sale",
      title: "Bike",
      body: "A good bike",
      replyEmail: "a@b.com",
    });

    expect(result).toEqual({ id: "new-id" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe("https://api.example/api/public/marketplace/listings");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer jwt-1");
    expect(JSON.parse(init.body as string)).toMatchObject({ title: "Bike", category: "for_sale" });
  });

  it("supports an async token provider", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: "x" }) });
    const client = createPublicMarketplaceClient({
      baseUrl: "https://api.example",
      getToken: async () => "async-jwt",
    });
    await client.createListing({ category: "free", title: "t", body: "b", replyEmail: "a@b.com" });
    const [, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(init.headers.Authorization).toBe("Bearer async-jwt");
  });

  it("throws when constructed with an empty baseUrl", () => {
    expect(() => createPublicMarketplaceClient({ baseUrl: "", getToken: () => "t" })).toThrow("baseUrl is required");
  });

  it("throws (without fetching) when there is no token", async () => {
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => null });
    await expect(
      client.createListing({ category: "free", title: "x", body: "y", replyEmail: "a@b.com" }),
    ).rejects.toThrow("Not signed in");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
