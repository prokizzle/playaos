import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import { sendAnnouncement } from "@playa-os/portal-data/announcements/send";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("AnnouncementsError");

const SendBody = z
  .object({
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
  })
  .openapi("AnnouncementSendBody");

const sendRoute = createRoute({
  method: "post",
  path: "/announcements/send",
  tags: ["Announcements"],
  summary: "Send an email blast to camp members",
  description: "Admin-only. Requires emails:write and a member token (ADR-087 / PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: SendBody } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Send result" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

export const announcementsRouter = new OpenAPIHono();

announcementsRouter.use("*", ...withApiKeyAndMember());

announcementsRouter.openapi(sendRoute, async (c) => {
  const { orgId } = requireApiScope(c, "emails:write");
  requireAdminMember(c);
  const body = c.req.valid("json");
  const result = await sendAnnouncement(dbAdmin, orgId, {
    subject: body.subject,
    body: body.body,
    filters: body.filters,
    dryRun: body.dryRun,
  });
  return c.json(result, 200);
});
