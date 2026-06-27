import { listPublicListings } from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public marketplace browse + search (M4), served at /api/public/marketplace.
 * Anonymous, read-only — active listings only, public-safe fields only.
 */
export const publicMarketplace = new Hono();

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
