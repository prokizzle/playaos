import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { dbAdmin } from "@playa-os/db/client";
import {
  createDiscountCodeForOrg,
  createTicketForOrg,
  listCampaignsForOrg,
  listDiscountCodesForOrg,
} from "@playa-os/portal-data/givebutter/campaigns";

import { ApiError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("GivebutterError");

const authResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  429: rateLimit429(ErrorSchema),
};

function throwGbError(code: string, error: string): never {
  if (code === "not_found") throw new NotFoundError("Givebutter resource");
  throw new ApiError(error, "UNKNOWN", 500);
}

const listCampaignsRoute = createRoute({
  method: "get",
  path: "/givebutter/campaigns",
  tags: ["Givebutter"],
  summary: "List Givebutter campaigns",
  description: "Admin-only. Requires dues:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Campaigns" },
    ...authResponses,
  },
});

const listCodesRoute = createRoute({
  method: "get",
  path: "/givebutter/campaigns/{campaignId}/discount-codes",
  tags: ["Givebutter"],
  summary: "List discount codes for a campaign",
  description: "Admin-only. Requires dues:read and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ campaignId: z.string() }) },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Codes" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const createCodeRoute = createRoute({
  method: "post",
  path: "/givebutter/campaigns/{campaignId}/discount-codes",
  tags: ["Givebutter"],
  summary: "Create a discount code",
  description: "Admin-only. Requires dues:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ campaignId: z.string() }),
    body: {
      content: {
        "application/json": {
          schema: z
            .object({
              code: z.string(),
              value: z.number(),
              type: z.enum(["percent", "fixed"]),
              expirationDate: z.string().optional(),
            })
            .openapi("GivebutterDiscountCodeBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.unknown() } }, description: "Created" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

const createTicketRoute = createRoute({
  method: "post",
  path: "/givebutter/campaigns/{campaignId}/tickets",
  tags: ["Givebutter"],
  summary: "Create a campaign ticket",
  description: "Admin-only. Requires dues:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ campaignId: z.string() }),
    body: {
      content: {
        "application/json": {
          schema: z
            .object({ name: z.string(), price: z.number(), totalQuantity: z.number().optional() })
            .openapi("GivebutterTicketBody"),
        },
      },
      required: true,
    },
  },
  responses: {
    201: { content: { "application/json": { schema: z.unknown() } }, description: "Created" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid campaign id" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...authResponses,
  },
});

export const givebutterRouter = new OpenAPIHono();

givebutterRouter.use("*", ...withApiKeyAndMember());

givebutterRouter.openapi(listCampaignsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  requireAdminMember(c);
  const result = await listCampaignsForOrg({ db: dbAdmin, orgId });
  if (!result.ok) throwGbError(result.code, result.error);
  return c.json(result.value, 200);
});

givebutterRouter.openapi(listCodesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:read");
  requireAdminMember(c);
  const { campaignId } = c.req.valid("param");
  const result = await listDiscountCodesForOrg({ db: dbAdmin, orgId, campaignId });
  if (!result.ok) throwGbError(result.code, result.error);
  return c.json(result.value, 200);
});

givebutterRouter.openapi(createCodeRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  const { campaignId } = c.req.valid("param");
  const body = c.req.valid("json");
  const result = await createDiscountCodeForOrg({ db: dbAdmin, orgId, campaignId, ...body });
  if (!result.ok) throwGbError(result.code, result.error);
  return c.json(result.value, 201);
});

givebutterRouter.openapi(createTicketRoute, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  const rawCampaignId = c.req.valid("param").campaignId;
  if (!/^\d+$/.test(rawCampaignId)) {
    throw new ValidationError("campaignId must be a positive integer");
  }
  const campaignId = Number.parseInt(rawCampaignId, 10);
  if (!Number.isSafeInteger(campaignId) || campaignId <= 0) {
    throw new ValidationError("campaignId must be a positive integer");
  }
  const body = c.req.valid("json");
  const result = await createTicketForOrg({ db: dbAdmin, orgId, campaignId, ...body });
  if (!result.ok) throwGbError(result.code, result.error);
  return c.json(result.value, 201);
});
