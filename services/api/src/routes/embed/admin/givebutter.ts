import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import {
  createDiscountCodeForOrg,
  createTicketForOrg,
  listCampaignsForOrg,
  listDiscountCodesForOrg,
} from "@playa-os/portal-data/givebutter/campaigns";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

const embedAdminGivebutter = new Hono();

embedAdminGivebutter.get("/campaigns", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const result = await listCampaignsForOrg({ db: dbAdmin, orgId: auth.orgId });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, result.code === "not_found" ? 404 : 500);
  return c.json(result.value, 200);
});

embedAdminGivebutter.get("/campaigns/:campaignId/discount-codes", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  const campaignId = c.req.param("campaignId");
  const result = await listDiscountCodesForOrg({ db: dbAdmin, orgId: auth.orgId, campaignId });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, result.code === "not_found" ? 404 : 500);
  return c.json(result.value, 200);
});

// Matches the official Givebutter create-discount-code body (PLA-937): value + percent|fixed type.
const discountCodeSchema = z.object({
  code: z.string(),
  value: z.number(),
  type: z.enum(["percent", "fixed"]),
  expirationDate: z.string().optional(),
});

embedAdminGivebutter.post("/campaigns/:campaignId/discount-codes", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }
  const parsed = discountCodeSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message, code: "validation" }, 400);
  const campaignId = c.req.param("campaignId");
  const result = await createDiscountCodeForOrg({
    db: dbAdmin,
    orgId: auth.orgId,
    campaignId,
    ...parsed.data,
  });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, result.code === "not_found" ? 404 : 500);
  return c.json(result.value, 201);
});

const ticketSchema = z.object({ name: z.string(), price: z.number(), totalQuantity: z.number().optional() });

embedAdminGivebutter.post("/campaigns/:campaignId/tickets", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }
  const parsed = ticketSchema.safeParse(raw);
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message, code: "validation" }, 400);
  const campaignId = parseInt(c.req.param("campaignId"), 10);
  const result = await createTicketForOrg({ db: dbAdmin, orgId: auth.orgId, campaignId, ...parsed.data });
  if (!result.ok) return c.json({ error: result.error, code: result.code }, 500);
  return c.json(result.value, 201);
});

export { embedAdminGivebutter };
