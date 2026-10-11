import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  findMemberReferrers,
  getMemberReferrer,
  getMemberSelfProfile,
  memberSelfProfilePatchSchema,
  memberSelfProfileSchema,
  updateMemberSelfProfile,
} from "@playa-os/portal-data/members/self-profile";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid profile fields" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Insufficient scope" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Member not found" },
  429: rateLimit429(errorSchema),
};
const security = [{ apiKey: [], memberToken: [] }];
const getRoute = createRoute({
  method: "get",
  path: "/members/me/profile",
  tags: ["Members"],
  summary: "Read the acting member's editable profile and travel state",
  security,
  request: { query: z.object({ year: z.coerce.number().int().optional() }) },
  responses: {
    200: { content: { "application/json": { schema: memberSelfProfileSchema } }, description: "Member profile" },
    ...errors,
  },
});
const patchRoute = createRoute({
  method: "patch",
  path: "/members/me/profile",
  tags: ["Members"],
  summary: "Atomically update the acting member's profile, attendance history and camp-year travel fields",
  security,
  request: { body: { required: true, content: { "application/json": { schema: memberSelfProfilePatchSchema } } } },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ profileId: z.string(), year: z.number().nullable() }) } },
      description: "Updated member",
    },
    ...errors,
  },
});
const referrerSchema = z.object({ id: z.string(), name: z.string().nullable() });
const referrersRoute = createRoute({
  method: "get",
  path: "/members/me/referrers",
  tags: ["Members"],
  summary: "Search eligible camp referrers by name",
  security,
  request: { query: z.object({ q: z.string().max(200) }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(referrerSchema) }) } },
      description: "Eligible referrers",
    },
    ...errors,
  },
});
const referrerRoute = createRoute({
  method: "get",
  path: "/members/me/referrers/{id}",
  tags: ["Members"],
  summary: "Read a camp referrer's display name",
  security,
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: referrerSchema } }, description: "Referrer" },
    ...errors,
  },
});
export const memberSelfProfileRouter = new OpenAPIHono();
memberSelfProfileRouter.use("*", ...withApiKeyAndMember());
memberSelfProfileRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const result = await getMemberSelfProfile(orgId, member.profileId, c.req.valid("query").year);
  if (!result) throw new NotFoundError("Member");
  return c.json(memberSelfProfileSchema.parse(result), 200);
});
memberSelfProfileRouter.openapi(patchRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const result = await updateMemberSelfProfile(orgId, member.profileId, c.req.valid("json"));
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Member");
    throw new ValidationError(result.error);
  }
  return c.json(result.value, 200);
});
memberSelfProfileRouter.openapi(referrersRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  return c.json({ data: await findMemberReferrers(orgId, member.profileId, c.req.valid("query").q) }, 200);
});
memberSelfProfileRouter.openapi(referrerRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireMember(c);
  const result = await getMemberReferrer(orgId, c.req.valid("param").id);
  if (!result) throw new NotFoundError("Referrer");
  return c.json(result, 200);
});
