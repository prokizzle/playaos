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

  it("getImageUploadUrl POSTs to the listing's image-upload-url", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ uploadUrl: "https://signed/up", storagePath: "marketplace/u/l/x" }),
    });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => "jwt" });
    const r = await client.getImageUploadUrl("listing-1");
    expect(r).toEqual({ uploadUrl: "https://signed/up", storagePath: "marketplace/u/l/x" });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.example/api/public/marketplace/listings/listing-1/image-upload-url",
    );
  });

  it("attachImage POSTs the storagePath + position to /images", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ id: "img-1" }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => "jwt" });
    const r = await client.attachImage("listing-1", { storagePath: "marketplace/u/l/x", position: 1 });
    expect(r).toEqual({ id: "img-1" });
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toBe("https://api.example/api/public/marketplace/listings/listing-1/images");
    expect(JSON.parse(init.body)).toMatchObject({ storagePath: "marketplace/u/l/x", position: 1 });
  });

  it("listListingImages GETs anonymously (no token, no Authorization header)", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ images: [{ url: "https://s/1", position: 1 }] }) });
    const client = createPublicMarketplaceClient({
      baseUrl: "https://api.example",
      getToken: () => {
        throw new Error("getToken should not be called for an anonymous read");
      },
    });
    const r = await client.listListingImages("listing-1");
    expect(r.images).toEqual([{ url: "https://s/1", position: 1 }]);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      (RequestInit & { cache?: string; headers?: unknown }) | undefined,
    ];
    expect(url).toBe("https://api.example/api/public/marketplace/listings/listing-1/images");
    expect(init?.method).toBeUndefined();
    expect(init?.headers).toBeUndefined();
    // Signed URLs must not be cached by the framework.
    expect(init?.cache).toBe("no-store");
  });

  it("listListingImages rejects on a non-2xx response", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, json: async () => ({ error: "Listing not found" }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => null });
    await expect(client.listListingImages("listing-1")).rejects.toBeTruthy();
  });

  it("listThumbnails GETs /thumbnails?ids= anonymously (no-store)", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ thumbnails: { l1: "https://s/1" } }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => null });
    const r = await client.listThumbnails(["l1", "l2"]);
    expect(r.thumbnails).toEqual({ l1: "https://s/1" });
    const [url, init] = fetchMock.mock.calls[0] as [string, { cache?: string } | undefined];
    expect(url).toBe("https://api.example/api/public/marketplace/thumbnails?ids=l1%2Cl2");
    expect(init?.cache).toBe("no-store");
  });

  it("flagListing POSTs the reason to /flag with the Bearer token", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => "jwt" });
    await client.flagListing("listing-1", "spam");
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string; headers: Record<string, string> }];
    expect(url).toBe("https://api.example/api/public/marketplace/listings/listing-1/flag");
    expect(JSON.parse(init.body)).toEqual({ reason: "spam" });
    expect(init.headers.Authorization).toBe("Bearer jwt");
  });

  it("replyToListing POSTs the message to /reply", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => "jwt" });
    await client.replyToListing("listing-1", "is this available?");
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string; headers: Record<string, string> }];
    expect(url).toBe("https://api.example/api/public/marketplace/listings/listing-1/reply");
    expect(JSON.parse(init.body)).toEqual({ message: "is this available?" });
    expect(init.headers.Authorization).toBe("Bearer jwt");
  });

  it("attachImage rejects an out-of-range position without fetching", async () => {
    const client = createPublicMarketplaceClient({ baseUrl: "https://api.example", getToken: () => "jwt" });
    await expect(client.attachImage("listing-1", { storagePath: "p", position: 7 })).rejects.toThrow(
      "position must be",
    );
    await expect(client.attachImage("listing-1", { storagePath: "p", position: 0 })).rejects.toThrow(
      "position must be",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
