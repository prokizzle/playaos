import type { PublicMarketplaceClient } from "@playaos/api-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { marketplaceSignInUrl, uploadListingImages } from "./client";

function mockClient(): PublicMarketplaceClient {
  return {
    createListing: vi.fn(),
    getImageUploadUrl: vi.fn().mockResolvedValue({ uploadUrl: "https://up", storagePath: "marketplace/u/l/x" }),
    attachImage: vi.fn().mockResolvedValue({ id: "img" }),
  } as unknown as PublicMarketplaceClient;
}

describe("marketplaceSignInUrl", () => {
  const original = process.env.NEXT_PUBLIC_BASE_DOMAIN;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
  });
  afterEach(() => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = original;
  });

  it("builds the auth-app /login URL (no return_to — apex return isn't supported)", () => {
    expect(marketplaceSignInUrl()).toBe("https://auth.playaos.app/login");
  });

  it("uses http for localhost base domains", () => {
    process.env.NEXT_PUBLIC_BASE_DOMAIN = "localhost:3200";
    expect(marketplaceSignInUrl()).toBe("http://auth.localhost:3200/login");
  });
});

describe("uploadListingImages", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uploads each file (PUT) then attaches it in position order", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const client = mockClient();
    const files = [new File(["a"], "1.png", { type: "image/png" }), new File(["b"], "2.png", { type: "image/png" })];

    const result = await uploadListingImages(client, "listing-1", files);

    expect(result).toEqual({ failed: [] });
    expect(client.getImageUploadUrl).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("PUT");
    expect(client.attachImage).toHaveBeenNthCalledWith(1, "listing-1", {
      storagePath: "marketplace/u/l/x",
      position: 1,
    });
    expect(client.attachImage).toHaveBeenNthCalledWith(2, "listing-1", {
      storagePath: "marketplace/u/l/x",
      position: 2,
    });
  });

  it("collects (does not throw) a failed PUT and skips its attach", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500, statusText: "err" }));
    const client = mockClient();
    const result = await uploadListingImages(client, "listing-1", [new File(["a"], "1.png", { type: "image/png" })]);
    expect(result).toEqual({ failed: ["1.png"] });
    expect(client.attachImage).not.toHaveBeenCalled();
  });

  it("keeps positions contiguous when an earlier upload fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, statusText: "err" })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
    const client = mockClient();
    const result = await uploadListingImages(client, "listing-1", [
      new File(["a"], "1.png", { type: "image/png" }),
      new File(["b"], "2.png", { type: "image/png" }),
    ]);
    expect(result).toEqual({ failed: ["1.png"] });
    // The surviving second file takes position 1, not 2 (no gap).
    expect(client.attachImage).toHaveBeenCalledTimes(1);
    expect(client.attachImage).toHaveBeenCalledWith("listing-1", { storagePath: "marketplace/u/l/x", position: 1 });
  });
});
