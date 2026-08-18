import { listUserCamps } from "@playa-os/db";
import { Hono } from "hono";

import { getPublicAccount } from "../../lib/public-account-auth";

/**
 * Authenticated public camp membership (PLA-1111).
 *   GET /mine — camps the caller belongs to (`pk_user_*` or Supabase JWT)
 */
export const publicCamps = new Hono();

publicCamps.get("/mine", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  const { camps } = await listUserCamps(auth.account.supabaseUserId);
  return c.json({ camps });
});
