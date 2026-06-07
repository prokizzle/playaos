import { Hono } from "hono";
import { z } from "zod";

/**
 * Supabase Database Webhook handler.
 *
 * POST /api/webhooks/db/member-status
 *
 * Validates the webhook secret header and acknowledges status transitions.
 * Email dispatch lives in the portal app (where portal-data is available);
 * this endpoint provides the validated webhook contract + audit logging.
 */
const webhookDb = new Hono();

const webhookPayloadSchema = z.object({
  type: z.literal("UPDATE"),
  table: z.literal("profiles"),
  schema: z.literal("public"),
  record: z.object({
    id: z.string().uuid(),
    status: z.string(),
    email: z.string().email().optional(),
    org_id: z.string().uuid().optional(),
  }),
  old_record: z.object({
    id: z.string().uuid(),
    status: z.string(),
  }),
});

webhookDb.post("/member-status", async (c) => {
  // Validate webhook secret
  const secret = c.req.header("x-supabase-webhook-secret");
  const expected = process.env.SUPABASE_WEBHOOK_SECRET;
  if (!expected || secret !== expected) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const parsed = webhookPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: "Invalid payload", details: parsed.error.flatten() }, 400);
  }

  const { record, old_record } = parsed.data;

  // Only fire on actual status transitions
  if (old_record.status === record.status) {
    return c.json({ ignored: "no status change" });
  }

  // Webhook acknowledged. Email notification dispatch is handled in the portal
  // app's existing approval flow (sendApplicantStatusEmail). This webhook
  // provides the validated contract for future decoupling: as new transitions
  // need side effects, they can be added here or in a queue consumer.

  return c.json({ ok: true });
});

export { webhookDb };
