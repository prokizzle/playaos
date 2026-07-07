import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { sendAnnouncement } from "@playa-os/portal-data/announcements/send";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

/**
 * Admin embed surface for announcements (PLA-706). Mounted at
 * /api/embed/v1/admin/announcements. Bearer-only admin JWT
 * (org + role from verified claims). Sends email blasts to
 * accepted members via Resend.
 */
const embedAdminAnnouncements = new Hono();

const sendSchema = z.object({
  subject: z.string().min(1),
  body: z.string().min(1),
  filters: z
    .object({
      role: z.string().optional(),
      status: z.string().optional(),
      shiftTypeId: z.string().optional(),
    })
    .optional(),
  dryRun: z.boolean().optional(),
});

embedAdminAnnouncements.post("/send", async (c) => {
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

  const parsed = sendSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Invalid request body", code: "validation" }, 400);
  }

  const result = await sendAnnouncement(dbAdmin, auth.orgId, {
    subject: parsed.data.subject,
    body: parsed.data.body,
    filters: parsed.data.filters,
    dryRun: parsed.data.dryRun,
  });

  return c.json(result, 200);
});

export { embedAdminAnnouncements };
