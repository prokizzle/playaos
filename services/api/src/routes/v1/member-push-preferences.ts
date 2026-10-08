import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getMemberPushPreferences,
  pushPreferencesPatchSchema,
  pushPreferencesSchema,
  updateMemberPushPreferences,
} from "@playa-os/portal-data/notifications/push-preferences";

import { NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const responses = {
  200: { content: { "application/json": { schema: pushPreferencesSchema } }, description: "Push topic preferences" },
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid preferences" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Member not found" },
  429: rateLimit429(errorSchema),
};
const getRoute = createRoute({
  method: "get",
  path: "/members/me/push-preferences",
  tags: ["Members"],
  summary: "Read the acting member's push topic preferences",
  security: [{ apiKey: [], memberToken: [] }],
  responses,
});
const patchRoute = createRoute({
  method: "patch",
  path: "/members/me/push-preferences",
  tags: ["Members"],
  summary: "Merge the acting member's push topic preferences",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: pushPreferencesPatchSchema } } } },
  responses,
});
export const memberPushPreferencesRouter = new OpenAPIHono();
memberPushPreferencesRouter.use("*", ...withApiKeyAndMember());
memberPushPreferencesRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const prefs = await getMemberPushPreferences(orgId, member.profileId);
  if (!prefs) throw new NotFoundError("Member");
  return c.json(prefs, 200);
});
memberPushPreferencesRouter.openapi(patchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const prefs = await updateMemberPushPreferences(orgId, member.profileId, c.req.valid("json"));
  if (!prefs) throw new NotFoundError("Member");
  return c.json(prefs, 200);
});
