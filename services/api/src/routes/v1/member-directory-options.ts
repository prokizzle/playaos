import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberDirectoryOptions } from "@playa-os/portal-data/members/directory-options";

import { ConflictError, ValidationError } from "../../lib/errors";
import { requireConfiguredCampYear } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const responseSchema = z.object({
  year: z.number().int(),
  myShelterId: z.string().nullable(),
  shiftTypes: z.array(z.object({ id: z.string(), name: z.string() })),
});
const errorSchema = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "get",
  path: "/members/me/directory-options",
  tags: ["Members"],
  summary: "Get member-safe campmate directory filter options",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: responseSchema } }, description: "Active-year directory options" },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
    409: { content: { "application/json": { schema: errorSchema } }, description: "No active camp year" },
    429: rateLimit429(errorSchema),
  },
});
export const memberDirectoryOptionsRouter = new OpenAPIHono();
memberDirectoryOptionsRouter.use("*", ...withApiKeyAndMember());
memberDirectoryOptionsRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId } = requireMember(c);
  // No scope params yet (11.3.6 adds eventId): the configured camp year, never the clock. A missing
  // year stays the documented 409 rather than requireConfiguredCampYear's 400 (playa-0i3qp.11.4.9).
  let year: number;
  try {
    year = await requireConfiguredCampYear(orgId);
  } catch (error) {
    if (error instanceof ValidationError) throw new ConflictError("No active camp year configured");
    throw error;
  }
  return c.json(responseSchema.parse(await getMemberDirectoryOptions({ orgId, profileId }, { year })), 200);
});
