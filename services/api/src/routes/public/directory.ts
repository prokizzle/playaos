import { listPublicCamps } from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public camp directory (PLA-853) — anonymous list of camps that opted into a
 * public profile, optionally filtered by `?community=<slug>` and a fuzzy
 * `?q=<name>` search. No auth; rate-limited via the parent publicRouter.
 */
export const publicDirectory = new Hono();

publicDirectory.get("/", async (c) => {
  const community = c.req.query("community") || undefined;
  const query = c.req.query("q") || undefined;
  return c.json({ camps: await listPublicCamps({ communitySlug: community, query }) });
});
