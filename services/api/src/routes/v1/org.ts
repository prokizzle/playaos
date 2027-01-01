import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getOrgConfig, listEvents } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { updateOrg } from "@playa-os/portal-data/org/admin";
import { isReservedOrgName, RESERVED_ORG_NAME_MESSAGE } from "@playa-os/shared";

import { ApiError, NotFoundError } from "../../lib/errors";
import { configuredCampYear } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { OrgEventSchema, toOrgEvents } from "./org-presenter";
import { rateLimit429 } from "./shared/rate-limit-response";

const OrgSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    preset: z.string().nullable(),
    customDomain: z.string().nullable(),
    settings: z.record(z.string(), z.unknown()).nullable(),
    features: z.record(z.string(), z.unknown()).nullable(),
    logoUrl: z.string().nullable(),
    tagline: z.string().nullable(),
    description: z.string().nullable(),
    activeCampYear: z.number().int().openapi({
      deprecated: true,
      description:
        "Display and legacy use only: the configured active camp year, else the current calendar year. Not an event scope (ADR-132); send eventId or an explicit year.",
    }),
    configuredActiveCampYear: z.number().int().nullable(),
    events: z.array(OrgEventSchema).openapi({ description: "The organization's events, ordered by start date" }),
  })
  .openapi("Org");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("OrgError");

const UpdateOrgBody = z
  .object({
    name: z
      .string()
      .min(1)
      .refine((name) => !isReservedOrgName(name), RESERVED_ORG_NAME_MESSAGE)
      .optional(),
    logoUrl: z.string().url().nullable().optional(),
    tagline: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    settings: z.record(z.string(), z.unknown()).nullable().optional(),
    features: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .openapi("UpdateOrgBody");

const getRoute = createRoute({
  method: "get",
  path: "/org",
  tags: ["Org"],
  summary: "Get organization config",
  description: "Returns the organization's settings, features, and branding.",
  security: [{ apiKey: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: OrgSchema } },
      description: "Organization config",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Org not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const patchRoute = createRoute({
  method: "patch",
  path: "/org",
  tags: ["Org"],
  summary: "Update organization config",
  description: "Admin-only. Requires members:write (no org:write scope) and a member token (ADR-087 / PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: UpdateOrgBody } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Updated" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const orgRouter = new OpenAPIHono();

// withApiKeyAndMember: GET stays org-level (no member token required); PATCH
// calls requireAdminMember which 401s without a token.
orgRouter.use("*", ...withApiKeyAndMember());

orgRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "org:read");
  const org = await getOrgConfig(orgId);
  if (!org) {
    return c.json({ error: "Organization not found", code: "NOT_FOUND" }, 404);
  }
  const [configured, orgEvents] = await Promise.all([configuredCampYear(orgId), listEvents(orgId)]);
  return c.json(
    {
      id: org.id,
      name: org.name,
      slug: org.slug,
      preset: org.preset,
      customDomain: org.customDomain,
      settings: org.settings as Record<string, unknown> | null,
      features: org.features as Record<string, unknown> | null,
      logoUrl: org.logoUrl,
      tagline: org.tagline,
      description: org.description,
      activeCampYear: configured ?? new Date().getFullYear(),
      configuredActiveCampYear: configured,
      events: toOrgEvents(orgEvents),
    },
    200,
  );
});

orgRouter.openapi(patchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    return c.json(await updateOrg(dbAdmin, orgId, c.req.valid("json")), 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update organization";
    if (message.includes("not found")) throw new NotFoundError("Organization");
    throw new ApiError(message, "UNKNOWN", 500);
  }
});
