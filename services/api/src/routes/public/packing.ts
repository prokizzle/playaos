import { createPersonalItem, listPackingCatalogItems, voteOnCatalogItem } from "@playa-os/db";
import { Hono } from "hono";
import { z } from "zod";

import { getPublicAccount } from "../../lib/public-account-auth";

/**
 * Public packing catalog + personal items (M6.8), served at /api/public/packing.
 *   GET  /catalog       — anonymous browse of the crowdsourced catalog (vote score desc)
 *   POST /catalog/vote  — up/down-vote a catalog item (signed-in public account)
 *   POST /items         — add an item to your personal packing list (signed-in)
 *
 * These give the CLI/agents an HTTP path to the same actions the public MCP
 * write tools reach in-process (PLA-886). Writes require a Supabase JWT or a
 * personal pk_user_* key; the IP rate limit on the parent public router applies.
 */
export const publicPacking = new Hono();

publicPacking.get("/catalog", async (c) => {
  const category = c.req.query("category") || undefined;
  const items = await listPackingCatalogItems({ category });
  return c.json({ items });
});

const voteSchema = z.object({
  catalogItemId: z.string().uuid(),
  value: z.union([z.literal(1), z.literal(-1)]),
});

publicPacking.post("/catalog/vote", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = voteSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid vote", issues: parsed.error.issues }, 400);
  }

  await voteOnCatalogItem(auth.account.supabaseUserId, parsed.data.catalogItemId, parsed.data.value);
  return c.json({ ok: true }, 201);
});

const addItemSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.string().min(1).max(60),
  qty: z.number().int().min(1).optional(),
});

publicPacking.post("/items", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = addItemSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid item", issues: parsed.error.issues }, 400);
  }

  const { id } = await createPersonalItem(auth.account.supabaseUserId, parsed.data);
  return c.json({ id }, 201);
});
