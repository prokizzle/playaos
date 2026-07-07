import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { createDuesRecord, updateDuesRecord } from "@playa-os/portal-data/dues/admin";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for dues CRUD (PLA-708). Mounted at
 * /api/embed/v1/admin/dues. Bearer-only admin JWT — org + role
 * from verified claims. Creates and updates manual dues records.
 */
const embedAdminDues = new Hono();

const createSchema = z.object({
  userId: z.string().uuid(),
  amount: z.number().positive(),
  paymentMethod: z.string().optional(),
  duesCollectionId: z.string().uuid().optional(),
});

const updateSchema = z.object({
  amount: z.number().positive().optional(),
  paymentStatus: z.string().optional(),
  paymentMethod: z.string().optional(),
});

embedAdminDues.post("/", async (c) => {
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

  const parsed = createSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  try {
    const result = await createDuesRecord(dbAdmin, auth.orgId, parsed.data);
    return c.json(result, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to create dues record", code: "server_error" },
      500,
    );
  }
});

embedAdminDues.patch("/:id", async (c) => {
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
    const result = await updateDuesRecord(dbAdmin, auth.orgId, c.req.param("id"), parsed.data);
    return c.json(result, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update dues record";
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message, code: status === 404 ? "not_found" : "server_error" }, status);
  }
});

export { embedAdminDues };
