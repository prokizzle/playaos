import { sendSupportRequestEmail } from "@playa-os/portal-data/email/send-support-request";
import { supportRequestSchema } from "@playa-os/portal-data/email/support-request";
import { Hono } from "hono";

import { publicRateLimit } from "../../middleware/public-rate-limit";

/**
 * Public support form, served at POST /api/public/support-requests. Anonymous: it emails the
 * platform owner and returns success only once the message is queued.
 *
 * Every submission from playaos.app/support arrives from the marketing app's server, so visitors
 * share its IP buckets. The limit is therefore sized for the whole form, not for one person, and
 * still caps one address at 20 emails per 10 minutes per instance.
 */
export const publicSupportRequests = new Hono();

publicSupportRequests.post("/", publicRateLimit({ limit: 20, windowMs: 10 * 60_000 }), async (c) => {
  const parsed = supportRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid support request", issues: parsed.error.issues }, 400);
  }

  if (!(await sendSupportRequestEmail(parsed.data))) {
    return c.json({ error: "Support is temporarily unavailable. Please try again later." }, 503);
  }
  return c.json({ ok: true }, 202);
});
