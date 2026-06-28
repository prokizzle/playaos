import {
  addListingImage,
  createListing,
  flagListing,
  getListingOwnerId,
  LISTING_FLAG_REASONS,
  listPublicListings,
} from "@playa-os/db";
import { getPresignedUploadUrl } from "@playa-os/shared/storage";
import { Hono } from "hono";
import { z } from "zod";

import { getPublicAccount } from "../../lib/public-account-auth";
import { randomUUID } from "node:crypto";

/**
 * Public marketplace (M4), served at /api/public/marketplace.
 *   GET  /listings                    — anonymous browse + FTS search (active, public-safe fields)
 *   POST /listings                    — create a listing (signed-in public account)
 *   POST /listings/:id/flag           — flag a listing for moderation (signed-in)
 *   POST /listings/:id/image-upload-url — presigned upload URL for an owner's image (signed-in)
 *   POST /listings/:id/images         — attach an uploaded image to a listing (signed-in owner)
 * Writes are RLS-enforced (owner = the JWT's sub); the IP rate limit on the
 * parent public router also applies.
 */
export const publicMarketplace = new Hono();

const createListingSchema = z.object({
  category: z.enum([
    "for_sale",
    "free",
    "wanted",
    "services",
    "gigs",
    "housing",
    "lost_found",
    "rides",
    "community",
    "missed_connections",
  ]),
  subcategory: z.string().max(100).optional(),
  title: z.string().min(1).max(100),
  body: z.string().min(1).max(5000),
  price: z.number().int().nonnegative().optional(),
  location: z.string().max(200).optional(),
  replyEmail: z.string().email(),
});

const flagSchema = z.object({ reason: z.enum(LISTING_FLAG_REASONS) });

// `listings.id` is a UUID column — reject non-UUID path params with a clean 400
// rather than letting a Postgres cast error surface as a 500.
const uuidParam = z.string().uuid();

const attachImageSchema = z.object({
  storagePath: z.string().min(1),
  position: z.number().int().min(1).max(6),
});

publicMarketplace.get("/listings", async (c) => {
  const category = c.req.query("category") || undefined;
  const query = c.req.query("q") || undefined;
  const limitParam = c.req.query("limit");
  const offsetParam = c.req.query("offset");
  const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
  const offset = offsetParam ? Number.parseInt(offsetParam, 10) : undefined;

  const listings = await listPublicListings({
    category,
    query,
    limit: Number.isFinite(limit) ? limit : undefined,
    offset: Number.isFinite(offset) ? offset : undefined,
  });
  return c.json({ listings });
});

publicMarketplace.post("/listings", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = createListingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid listing", issues: parsed.error.issues }, 400);
  }

  const { id } = await createListing({ supabaseUserId: auth.account.supabaseUserId }, parsed.data);
  return c.json({ id }, 201);
});

publicMarketplace.post("/listings/:id/flag", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const parsed = flagSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid flag reason" }, 400);
  }

  await flagListing({ supabaseUserId: auth.account.supabaseUserId }, listingId, parsed.data.reason);
  return c.json({ ok: true }, 201);
});

publicMarketplace.post("/listings/:id/image-upload-url", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const ownerId = await getListingOwnerId(listingId);
  if (!ownerId) return c.json({ error: "Listing not found" }, 404);
  if (ownerId !== auth.account.supabaseUserId) return c.json({ error: "Not your listing" }, 403);

  // Key is namespaced under the owner so the attach step can verify ownership of
  // the path too (defense-in-depth alongside the RLS write policy).
  const storagePath = `marketplace/${auth.account.supabaseUserId}/${listingId}/${randomUUID()}`;
  const uploadUrl = await getPresignedUploadUrl(storagePath, "image/*");
  return c.json({ uploadUrl, storagePath }, 201);
});

publicMarketplace.post("/listings/:id/images", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const parsed = attachImageSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid image", issues: parsed.error.issues }, 400);
  }

  // Verify ownership up front so a non-owner gets a clean 403 rather than an RLS
  // insert failure surfacing as a 500.
  const ownerId = await getListingOwnerId(listingId);
  if (!ownerId) return c.json({ error: "Listing not found" }, 404);
  if (ownerId !== auth.account.supabaseUserId) return c.json({ error: "Not your listing" }, 403);

  // The path must live under the caller's own prefix — a client can't attach an
  // arbitrary storage object (RLS still enforces listing ownership on insert).
  if (!parsed.data.storagePath.startsWith(`marketplace/${auth.account.supabaseUserId}/`)) {
    return c.json({ error: "Invalid storage path" }, 400);
  }

  const { id } = await addListingImage(
    { supabaseUserId: auth.account.supabaseUserId },
    { listingId, storagePath: parsed.data.storagePath, position: parsed.data.position },
  );
  return c.json({ id }, 201);
});
