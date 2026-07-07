import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { updateOrg } from "@playa-os/portal-data/org/admin";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for org settings (PLA-709). Mounted at
 * /api/embed/v1/admin/org. Bearer-only admin JWT — org + role
 * from verified claims. Updates camp configuration fields.
 */
const embedAdminOrg = new Hono();

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  logoUrl: z.string().url().nullable().optional(),
  tagline: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  settings: z.record(z.string(), z.unknown()).nullable().optional(),
  features: z.record(z.string(), z.unknown()).nullable().optional(),
});

embedAdminOrg.patch("/", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON", code: "invalid_json" }, 400);
  }

  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  try {
    const result = await updateOrg(dbAdmin, auth.orgId, parsed.data);
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update organization";
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message, code: status === 404 ? "not_found" : "server_error" }, status);
  }
});

export { embedAdminOrg };
