import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { createBookingToken, getBookingToken } from "@playa-os/portal-data/scheduling/tokens";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

const embedAdminBookingTokens = new Hono();

const createSchema = z.object({
  applicationId: z.string().uuid(),
  bookingLinkId: z.string().uuid(),
  expiresAt: z.string().datetime().optional(),
});

embedAdminBookingTokens.post("/", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  try {
    const result = await createBookingToken(dbAdmin, auth.orgId, parsed.data);
    return c.json(result, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create booking token";
    const status = message.includes("not found") ? 404 : 400;
    return c.json({ error: message, code: status === 404 ? "not_found" : "invalid_request" }, status);
  }
});

embedAdminBookingTokens.get("/:applicationId", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) return c.json({ error: auth.error, code: "auth" }, auth.status);

  const result = await getBookingToken(dbAdmin, auth.orgId, c.req.param("applicationId"));
  if (!result) return c.json({ error: "Booking token not found", code: "not_found" }, 404);
  return c.json(result, 200);
});

export { embedAdminBookingTokens };
