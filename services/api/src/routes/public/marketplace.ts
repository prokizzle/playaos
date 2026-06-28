import { createListing, flagListing, LISTING_FLAG_REASONS, listPublicListings } from "@playa-os/db";
import { Hono } from "hono";
import { z } from "zod";

import { getPublicAccount } from "../../lib/public-account-auth";

/**
 * Public marketplace (M4), served at /api/public/marketplace.
 *   GET  /listings        — anonymous browse + FTS search (active, public-safe fields)
 *   POST /listings        — create a listing (signed-in public account)
 *   POST /listings/:id/flag — flag a listing for moderation (signed-in)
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
