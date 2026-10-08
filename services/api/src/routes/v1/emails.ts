import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  countEmailRetriesByStatus,
  EMAIL_RETRY_STATUSES,
  listEmailRetries,
} from "@playa-os/portal-data/email/retries-admin";
import { listEmailTemplates, renderEmailTemplatePreview } from "@playa-os/portal-data/email/templates-admin";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { emailsAdminRouter } from "./emails-admin";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("EmailsError");

const EmailTemplateSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    category: z.string(),
    codeOnly: z.boolean(),
  })
  .openapi("EmailTemplate");

const TemplateListResponseSchema = z
  .object({ data: z.array(EmailTemplateSchema) })
  .openapi("EmailTemplateListResponse");

const TemplatePreviewResponseSchema = z.object({ html: z.string() }).openapi("EmailTemplatePreviewResponse");

const EmailRetrySchema = z
  .object({
    id: z.string().uuid(),
    emailLogId: z.string().uuid().nullable(),
    recipientAddress: z.string(),
    status: z.string(),
    retryCount: z.number().int(),
    nextRetryAt: z.string().nullable(),
    lastSmtpCode: z.number().int().nullable(),
    lastSmtpMessage: z.string().nullable(),
    failureClass: z.string().nullable(),
    emailType: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .openapi("EmailRetry");

const RetryCountSchema = z.object({ status: z.string(), total: z.number().int() }).openapi("EmailRetryCount");

const RetryListResponseSchema = z
  .object({ data: z.array(EmailRetrySchema), counts: z.array(RetryCountSchema) })
  .openapi("EmailRetryListResponse");

const templatesRoute = createRoute({
  method: "get",
  path: "/email/templates",
  tags: ["Emails"],
  summary: "List email templates",
  description: "Admin-only. The template registry, with `codeOnly` for templates rendered in code (PLA-1265).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: TemplateListResponseSchema } }, description: "Templates" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

const previewRoute = createRoute({
  method: "post",
  path: "/email/templates/{id}/preview",
  tags: ["Emails"],
  summary: "Render an email template to HTML",
  description: "Admin-only. Render-only — nothing is sent (PLA-1265).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().openapi({ param: { name: "id", in: "path" } }) }) },
  responses: {
    200: { content: { "application/json": { schema: TemplatePreviewResponseSchema } }, description: "Rendered HTML" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Unknown template" },
    429: rateLimit429(ErrorSchema),
  },
});

const retriesRoute = createRoute({
  method: "get",
  path: "/email/retries",
  tags: ["Emails"],
  summary: "List email delivery retries",
  description:
    "Admin-only. Org-scoped retry rows with retry count, next attempt and SMTP failure detail, plus per-status counts (PLA-1265).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      status: z.string().optional().openapi({ description: "Comma-separated retry statuses" }),
      recipient: z.string().optional().openapi({ description: "Recipient-address search" }),
      from: z.string().datetime({ offset: true }).optional().openapi({ description: "Updated-at lower bound (ISO)" }),
      to: z.string().datetime({ offset: true }).optional().openapi({ description: "Updated-at upper bound (ISO)" }),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      offset: z.coerce.number().int().min(0).optional(),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: RetryListResponseSchema } }, description: "Retry rows + counts" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

export const emailsRouter = new OpenAPIHono();

emailsRouter.use("*", ...withApiKeyAndMember());

emailsRouter.openapi(templatesRoute, (c) => {
  requireApiScope(c, "emails:read");
  requireAdminMember(c);
  return c.json({ data: listEmailTemplates() }, 200);
});

emailsRouter.openapi(previewRoute, async (c) => {
  requireApiScope(c, "emails:read");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const html = await renderEmailTemplatePreview(id);
  if (html === null) throw new NotFoundError("Email template", id);
  return c.json({ html }, 200);
});

emailsRouter.openapi(retriesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "emails:read");
  requireAdminMember(c);
  const { status, recipient, from, to, limit, offset } = c.req.valid("query");
  let statuses: (typeof EMAIL_RETRY_STATUSES)[number][] | undefined;
  if (status !== undefined) {
    const requested = status
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const invalid = requested.filter((s) => !(EMAIL_RETRY_STATUSES as readonly string[]).includes(s));
    if (invalid.length > 0) throw new ValidationError(`Unknown retry status: ${invalid.join(", ")}`);
    // An explicit (even empty) status filter is honoured: empty -> match none.
    statuses = requested as (typeof EMAIL_RETRY_STATUSES)[number][];
  }
  const filters = { orgId, statuses, recipient, fromIso: from, toIso: to, limit, offset };
  const [data, counts] = await Promise.all([
    listEmailRetries(filters),
    // Counts ignore the status filter so the tab badges always show every state.
    countEmailRetriesByStatus({ orgId, recipient, fromIso: from, toIso: to }),
  ]);
  return c.json({ data, counts }, 200);
});

emailsRouter.route("/", emailsAdminRouter);
