import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listListingsByOwner: vi.fn(async () => [{ id: "mine-1", title: "My bike", status: "active" }]),
  listPublicListings: vi.fn(async () => [
    {
      id: "l1",
      category: "for_sale",
      subcategory: null,
      title: "Bike",
      body: "A good bike",
      price: 50,
      location: null,
      createdAt: "2026-01-01T00:00:00Z",
    },
  ]),
  createListing: vi.fn(async () => ({ id: "new-id" })),
  flagListing: vi.fn(async () => undefined),
  getListingOwnerId: vi.fn(async () => "user-1"),
  addListingImage: vi.fn(async () => ({ id: "img-1" })),
  getListingReplyTarget: vi.fn(async () => ({ replyEmail: "seller@example.com", title: "Bike", status: "active" })),
  createListingReply: vi.fn(async () => ({ id: "reply-1" })),
  getPublicListingById: vi.fn(async () => ({ id: "l1", title: "Bike", status: "active" })),
  getListingImages: vi.fn(async () => [{ storagePath: "marketplace/u/l/x", position: 1 }]),
  getFirstImagesForListings: vi.fn(async () => new Map<string, string>()),
  LISTING_FLAG_REASONS: ["spam", "prohibited", "other"],
}));

vi.mock("@playa-os/shared/storage", () => ({
  getPresignedUploadUrl: vi.fn(async () => "https://signed.example/upload"),
  getPresignedDownloadUrl: vi.fn(async () => "https://signed.example/download"),
  getPresignedDownloadUrls: vi.fn(async () => new Map<string, string>()),
}));

vi.mock("@playa-os/queue", () => ({
  enqueue: vi.fn(async () => ({ msgId: 1 })),
  isQueueEnabled: vi.fn(() => true),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("../../lib/public-account-auth", () => ({ getPublicAccount: vi.fn() }));

import {
  addListingImage,
  createListing,
  createListingReply,
  flagListing,
  getFirstImagesForListings,
  getListingImages,
  getListingOwnerId,
  getListingReplyTarget,
  getPublicListingById,
  listListingsByOwner,
  listPublicListings,
} from "@playa-os/db";
import { enqueue, isQueueEnabled } from "@playa-os/queue";
import { getPresignedDownloadUrl, getPresignedDownloadUrls } from "@playa-os/shared/storage";

import { getPublicAccount } from "../../lib/public-account-auth";
import { publicMarketplace } from "./marketplace";

const USER_ID = "22222222-2222-4222-8222-222222222222";
const LISTING_ID = "11111111-1111-4111-8111-111111111111";

function authed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: { supabaseUserId: USER_ID, email: "a@b.com" },
    error: null,
  });
}
function unauthed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: null,
    error: "Missing or invalid authorization header",
    status: 401,
  });
}

function post(path: string, body: unknown) {
  return publicMarketplace.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer ey" },
    body: JSON.stringify(body),
  });
}

describe("public marketplace endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks resets call history but not mockResolvedValue overrides, so
    // re-establish per-test defaults that individual cases override.
    vi.mocked(getListingOwnerId).mockResolvedValue("user-1");
    vi.mocked(getListingReplyTarget).mockResolvedValue({
      replyEmail: "seller@example.com",
      title: "Bike",
      status: "active",
    });
    vi.mocked(isQueueEnabled).mockReturnValue(true);
    vi.mocked(getPublicListingById).mockResolvedValue({
      id: "l1",
      category: "for_sale",
      subcategory: null,
      title: "Bike",
      body: "b",
      price: null,
      location: null,
      createdAt: null,
    });
    vi.mocked(getListingImages).mockResolvedValue([{ storagePath: "marketplace/u/l/x", position: 1 }]);
  });

  it("GET /mine requires auth and lists the caller's listings (PLA-1111)", async () => {
    unauthed();
    expect((await publicMarketplace.request("/mine")).status).toBe(401);
    authed();
    const res = await publicMarketplace.request("/mine", { headers: { Authorization: "Bearer pk_user_x" } });
    expect(res.status).toBe(200);
    expect(vi.mocked(listListingsByOwner)).toHaveBeenCalledWith(USER_ID);
  });

  it("GET /listings lists active listings anonymously", async () => {
    const res = await publicMarketplace.request("/listings");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { listings: Array<{ id: string }> };
    expect(body.listings).toHaveLength(1);
  });

  it("GET passes category, q, limit, offset through", async () => {
    await publicMarketplace.request("/listings?category=for_sale&q=bike&limit=10&offset=20");
    expect(vi.mocked(listPublicListings)).toHaveBeenCalledWith({
      category: "for_sale",
      query: "bike",
      limit: 10,
      offset: 20,
    });
  });

  it("GET images returns signed URLs for an active listing (no-store)", async () => {
    const res = await publicMarketplace.request(`/listings/${LISTING_ID}/images`);
    expect(res.status).toBe(200);
    // Signed URLs expire — the response must not be cacheable.
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await res.json()) as { images: Array<{ url: string; position: number }> };
    expect(body.images).toEqual([{ url: "https://signed.example/download", position: 1 }]);
  });

  it("GET images skips an image whose signing fails (partial, not 500)", async () => {
    vi.mocked(getListingImages).mockResolvedValue([
      { storagePath: "p1", position: 1 },
      { storagePath: "p2", position: 2 },
    ]);
    vi.mocked(getPresignedDownloadUrl)
      .mockResolvedValueOnce("https://signed.example/1")
      .mockRejectedValueOnce(new Error("sign failed"));
    const res = await publicMarketplace.request(`/listings/${LISTING_ID}/images`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { images: Array<{ url: string; position: number }> };
    expect(body.images).toEqual([{ url: "https://signed.example/1", position: 1 }]);
  });

  it("GET images 404 for a missing/inactive listing", async () => {
    vi.mocked(getPublicListingById).mockResolvedValue(null);
    const res = await publicMarketplace.request(`/listings/${LISTING_ID}/images`);
    expect(res.status).toBe(404);
    expect(vi.mocked(getListingImages)).not.toHaveBeenCalled();
  });

  it("GET images 400 on a non-UUID listing id", async () => {
    const res = await publicMarketplace.request("/listings/not-a-uuid/images");
    expect(res.status).toBe(400);
    expect(vi.mocked(getPublicListingById)).not.toHaveBeenCalled();
  });

  it("GET thumbnails returns signed first-image urls keyed by listing id", async () => {
    vi.mocked(getFirstImagesForListings).mockResolvedValue(new Map([[LISTING_ID, "p1"]]));
    vi.mocked(getPresignedDownloadUrls).mockResolvedValue(new Map([["p1", "https://signed.example/thumb"]]));
    const res = await publicMarketplace.request(`/thumbnails?ids=${LISTING_ID}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { thumbnails: Record<string, string> }).thumbnails).toEqual({
      [LISTING_ID]: "https://signed.example/thumb",
    });
  });

  it("GET thumbnails returns {} (no query) for no valid ids", async () => {
    const res = await publicMarketplace.request("/thumbnails?ids=not-a-uuid");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { thumbnails: Record<string, string> }).thumbnails).toEqual({});
    expect(vi.mocked(getFirstImagesForListings)).not.toHaveBeenCalled();
  });

  it("GET thumbnails dedupes repeated ids before querying", async () => {
    vi.mocked(getFirstImagesForListings).mockResolvedValue(new Map());
    const res = await publicMarketplace.request(`/thumbnails?ids=${LISTING_ID},${LISTING_ID},${LISTING_ID}`);
    expect(res.status).toBe(200);
    expect(vi.mocked(getFirstImagesForListings)).toHaveBeenCalledWith([LISTING_ID]);
  });

  it("POST /listings creates a listing for a signed-in account (201)", async () => {
    authed();
    const res = await post("/listings", {
      category: "for_sale",
      title: "Bike",
      body: "Nice bike",
      replyEmail: "a@b.com",
    });
    expect(res.status).toBe(201);
    expect((await res.json()).id).toBe("new-id");
    expect(vi.mocked(createListing)).toHaveBeenCalledWith(
      { supabaseUserId: USER_ID },
      expect.objectContaining({ category: "for_sale", title: "Bike", replyEmail: "a@b.com" }),
    );
  });

  it("POST /listings rejects a reply email that does not match the signed-in account", async () => {
    authed();
    const res = await post("/listings", {
      category: "for_sale",
      title: "Bike",
      body: "Nice bike",
      replyEmail: "victim@example.com",
    });

    expect(res.status).toBe(400);
    expect(vi.mocked(createListing)).not.toHaveBeenCalled();
  });

  it("POST /listings rejects an account without an email contact", async () => {
    vi.mocked(getPublicAccount).mockResolvedValue({
      account: { supabaseUserId: USER_ID, email: null },
      error: null,
    });

    const res = await post("/listings", {
      category: "for_sale",
      title: "Bike",
      body: "Nice bike",
      replyEmail: "a@b.com",
    });

    expect(res.status).toBe(400);
    expect(vi.mocked(createListing)).not.toHaveBeenCalled();
  });

  it("POST /listings 401 without auth", async () => {
    unauthed();
    const res = await post("/listings", { category: "for_sale", title: "x", body: "y", replyEmail: "a@b.com" });
    expect(res.status).toBe(401);
    expect(vi.mocked(createListing)).not.toHaveBeenCalled();
  });

  it("POST /listings 400 on invalid body", async () => {
    authed();
    const res = await post("/listings", { category: "nope", title: "", body: "y" });
    expect(res.status).toBe(400);
  });

  it("POST /listings/:id/flag flags a listing (201)", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "spam" });
    expect(res.status).toBe(201);
    expect(vi.mocked(getPublicListingById)).toHaveBeenCalledWith(LISTING_ID);
    expect(vi.mocked(flagListing)).toHaveBeenCalledWith({ supabaseUserId: USER_ID }, LISTING_ID, "spam");
  });

  it("POST flag 404s for non-public listings", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);

    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "spam" });
    expect(res.status).toBe(404);
    expect(vi.mocked(flagListing)).not.toHaveBeenCalled();
  });

  it("POST flag 400 on invalid reason", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "bogus" });
    expect(res.status).toBe(400);
  });

  it("POST flag 400 on non-UUID listing id", async () => {
    authed();
    const res = await post("/listings/not-a-uuid/flag", { reason: "spam" });
    expect(res.status).toBe(400);
    expect(vi.mocked(flagListing)).not.toHaveBeenCalled();
  });

  it("POST flag 401 without auth", async () => {
    unauthed();
    const res = await post(`/listings/${LISTING_ID}/flag`, { reason: "spam" });
    expect(res.status).toBe(401);
    expect(vi.mocked(flagListing)).not.toHaveBeenCalled();
  });

  it("POST image-upload-url returns a signed URL + owner-namespaced path (201)", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue(USER_ID);
    const res = await post(`/listings/${LISTING_ID}/image-upload-url`, {});
    expect(res.status).toBe(201);
    expect(vi.mocked(getPublicListingById)).toHaveBeenCalledWith(LISTING_ID);
    const body = (await res.json()) as { uploadUrl: string; storagePath: string };
    expect(body.uploadUrl).toBe("https://signed.example/upload");
    expect(body.storagePath).toMatch(new RegExp(`^marketplace/${USER_ID}/${LISTING_ID}/`));
  });

  it("POST image-upload-url 404s for non-public listings before owner lookup", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);

    const res = await post(`/listings/${LISTING_ID}/image-upload-url`, {});

    expect(res.status).toBe(404);
    expect(vi.mocked(getListingOwnerId)).not.toHaveBeenCalled();
  });

  it("POST image-upload-url 403 when not the owner", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue("33333333-3333-4333-8333-333333333333");
    const res = await post(`/listings/${LISTING_ID}/image-upload-url`, {});
    expect(res.status).toBe(403);
  });

  it("POST image-upload-url 404 when the listing is missing", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue(null);
    const res = await post(`/listings/${LISTING_ID}/image-upload-url`, {});
    expect(res.status).toBe(404);
  });

  it("POST image-upload-url 404 for a non-public listing", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);
    const res = await post(`/listings/${LISTING_ID}/image-upload-url`, {});
    expect(res.status).toBe(404);
    expect(vi.mocked(getListingOwnerId)).not.toHaveBeenCalled();
  });

  it("POST image-upload-url 400 on non-UUID listing id", async () => {
    authed();
    const res = await post("/listings/not-a-uuid/image-upload-url", {});
    expect(res.status).toBe(400);
    expect(vi.mocked(getListingOwnerId)).not.toHaveBeenCalled();
  });

  it("POST images attaches an image under the owner's prefix (201)", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue(USER_ID);
    const res = await post(`/listings/${LISTING_ID}/images`, {
      storagePath: `marketplace/${USER_ID}/${LISTING_ID}/abc.jpg`,
      position: 1,
    });
    expect(res.status).toBe(201);
    expect(vi.mocked(getPublicListingById)).toHaveBeenCalledWith(LISTING_ID);
    expect(vi.mocked(addListingImage)).toHaveBeenCalledWith(
      { supabaseUserId: USER_ID },
      { listingId: LISTING_ID, storagePath: `marketplace/${USER_ID}/${LISTING_ID}/abc.jpg`, position: 1 },
    );
  });

  it("POST images 404s for non-public listings before owner lookup", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);

    const res = await post(`/listings/${LISTING_ID}/images`, {
      storagePath: `marketplace/${USER_ID}/${LISTING_ID}/abc.jpg`,
      position: 1,
    });

    expect(res.status).toBe(404);
    expect(vi.mocked(getListingOwnerId)).not.toHaveBeenCalled();
    expect(vi.mocked(addListingImage)).not.toHaveBeenCalled();
  });

  it("POST images 403 when not the owner", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue("33333333-3333-4333-8333-333333333333");
    const res = await post(`/listings/${LISTING_ID}/images`, {
      storagePath: `marketplace/${USER_ID}/${LISTING_ID}/abc.jpg`,
      position: 1,
    });
    expect(res.status).toBe(403);
    expect(vi.mocked(addListingImage)).not.toHaveBeenCalled();
  });

  it("POST images 404 for a non-public listing", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);
    const res = await post(`/listings/${LISTING_ID}/images`, {
      storagePath: `marketplace/${USER_ID}/${LISTING_ID}/abc.jpg`,
      position: 1,
    });
    expect(res.status).toBe(404);
    expect(vi.mocked(getListingOwnerId)).not.toHaveBeenCalled();
    expect(vi.mocked(addListingImage)).not.toHaveBeenCalled();
  });

  it("POST images 400 when the storage path is outside the caller's prefix", async () => {
    authed();
    vi.mocked(getListingOwnerId).mockResolvedValue(USER_ID);
    const res = await post(`/listings/${LISTING_ID}/images`, {
      storagePath: "marketplace/someone-else/x.jpg",
      position: 1,
    });
    expect(res.status).toBe(400);
    expect(vi.mocked(addListingImage)).not.toHaveBeenCalled();
  });

  it("POST reply records the contact + enqueues an owner email (201)", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/reply`, { message: "Is this available?" });
    expect(res.status).toBe(201);
    expect(vi.mocked(getPublicListingById)).toHaveBeenCalledWith(LISTING_ID);
    expect(vi.mocked(createListingReply)).toHaveBeenCalledWith({ supabaseUserId: USER_ID }, LISTING_ID);
    expect(vi.mocked(enqueue)).toHaveBeenCalledWith(
      "email",
      expect.objectContaining({ to: "seller@example.com", emailType: "marketplace_reply", replyTo: "a@b.com" }),
    );
  });

  it("POST reply 404s for non-public listings before reading the reply target", async () => {
    authed();
    vi.mocked(getPublicListingById).mockResolvedValue(null);

    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(404);
    expect(vi.mocked(getListingReplyTarget)).not.toHaveBeenCalled();
    expect(vi.mocked(createListingReply)).not.toHaveBeenCalled();
  });

  it("POST reply 404 when getListingReplyTarget returns null after the public guard", async () => {
    authed();
    vi.mocked(getListingReplyTarget).mockResolvedValue(null);
    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(404);
    expect(vi.mocked(createListingReply)).not.toHaveBeenCalled();
  });

  it("POST reply 409 when the listing is not active", async () => {
    authed();
    vi.mocked(getListingReplyTarget).mockResolvedValue({ replyEmail: "s@x.com", title: "X", status: "removed" });
    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(409);
    expect(vi.mocked(createListingReply)).not.toHaveBeenCalled();
  });

  it("POST reply 401 without auth", async () => {
    unauthed();
    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(401);
  });

  it("POST reply records but skips email when the queue is disabled", async () => {
    authed();
    vi.mocked(isQueueEnabled).mockReturnValue(false);
    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(201);
    expect(vi.mocked(createListingReply)).toHaveBeenCalled();
    expect(vi.mocked(enqueue)).not.toHaveBeenCalled();
  });

  it("POST reply still succeeds (201) when enqueue fails — email is best-effort", async () => {
    authed();
    vi.mocked(enqueue).mockRejectedValueOnce(new Error("queue down"));
    const res = await post(`/listings/${LISTING_ID}/reply`, {});
    expect(res.status).toBe(201);
    expect(vi.mocked(createListingReply)).toHaveBeenCalled();
  });

  it("POST reply 400 on non-UUID listing id", async () => {
    authed();
    const res = await post("/listings/not-a-uuid/reply", { message: "hi" });
    expect(res.status).toBe(400);
    expect(vi.mocked(createListingReply)).not.toHaveBeenCalled();
  });

  it("POST reply 400 on invalid message type", async () => {
    authed();
    const res = await post(`/listings/${LISTING_ID}/reply`, { message: 12345 });
    expect(res.status).toBe(400);
    expect(vi.mocked(createListingReply)).not.toHaveBeenCalled();
  });
});
