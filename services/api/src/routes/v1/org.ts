import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getOrgConfig } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth.js";
import { withApiKey } from "../../middleware/with-api-key.js";

const OrgSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    preset: z.string().nullable(),
    customDomain: z.string().nullable(),
    settings: z.record(z.string(), z.unknown()).nullable(),
    features: z.record(z.string(), z.unknown()).nullable(),
    plan: z.string().nullable(),
    logoUrl: z.string().nullable(),
  })
  .openapi("Org");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("OrgError");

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
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

export const orgRouter = new OpenAPIHono();

orgRouter.use("*", ...withApiKey());

orgRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "org:read");
  const org = await getOrgConfig(orgId);
  if (!org) {
    return c.json({ error: "Organization not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(
    {
      id: org.id,
      name: org.name,
      slug: org.slug,
      preset: org.preset,
      customDomain: org.customDomain,
      settings: org.settings as Record<string, unknown> | null,
      features: org.features as Record<string, unknown> | null,
      plan: org.plan,
      logoUrl: org.logoUrl,
    },
    200,
  );
});
