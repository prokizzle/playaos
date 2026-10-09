import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getAdminAccounts, operateAdminAccounts } from "@playa-os/portal-data/members/accounts-admin";
import {
  ConflictError as DomainConflictError,
  NotFoundError as DomainNotFoundError,
  ValidationError as DomainValidationError,
} from "@playa-os/portal-infra/errors";

import { ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { description: "Invalid request", content: { "application/json": { schema: ErrorSchema } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: ErrorSchema } } },
  403: { description: "Forbidden", content: { "application/json": { schema: ErrorSchema } } },
  404: { description: "Not found", content: { "application/json": { schema: ErrorSchema } } },
  409: { description: "Conflicting account state", content: { "application/json": { schema: ErrorSchema } } },
  429: rateLimit429(ErrorSchema),
};
function apiError(error: unknown): never {
  if (error instanceof DomainConflictError) throw new ConflictError(error.message);
  if (error instanceof DomainNotFoundError) throw new NotFoundError("Profile");
  if (error instanceof DomainValidationError) throw new ValidationError(error.message);
  throw error;
}
const profile = z.object({
  id: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().nullable(),
  status: z.string().nullable(),
  role: z.string().nullable(),
  supabaseUserId: z.string().uuid().nullable(),
  createdAt: z.string().nullable(),
  provider: z.string().nullable(),
  lastSignIn: z.string().nullable(),
});
const PageSchema = z.object({
  duplicates: z.array(
    z.object({
      normalizedName: z.string(),
      distance: z.number(),
      profiles: z.array(
        profile.extend({ applicationCount: z.number(), campYears: z.array(z.number()), campYearCount: z.number() }),
      ),
    }),
  ),
  needsAttention: z.array(
    profile.extend({
      category: z.enum(["registered-admin", "registered-member", "new-user-signed-in"]),
      applicationCount: z.number(),
    }),
  ),
  orphans: z.array(
    z.object({
      id: z.string().uuid(),
      email: z.string().nullable(),
      createdAt: z.string().nullable(),
      invitedAt: z.string().nullable(),
      provider: z.null(),
    }),
  ),
});
const ids = z.array(z.string().uuid()).min(1).max(100);
const OperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("promote"), profileIds: ids }).strict(),
  z.object({ action: z.literal("delete"), profileIds: ids }).strict(),
  z.object({ action: z.literal("dismiss"), profileIdA: z.string().uuid(), profileIdB: z.string().uuid() }).strict(),
  z.object({ action: z.literal("merge"), primaryId: z.string().uuid(), duplicateId: z.string().uuid() }).strict(),
]);
const getRoute = createRoute({
  method: "get",
  path: "/admin/accounts",
  tags: ["Account Remediation"],
  security: [{ apiKey: [], memberToken: [] }],
  summary: "Review duplicate, stuck and orphan camp profiles",
  responses: {
    200: { description: "Account review", content: { "application/json": { schema: PageSchema } } },
    ...errors,
  },
});
const operateRoute = createRoute({
  method: "post",
  path: "/admin/accounts",
  tags: ["Account Remediation"],
  security: [{ apiKey: [], memberToken: [] }],
  summary: "Remediate camp profiles without deleting global accounts",
  request: { body: { required: true, content: { "application/json": { schema: OperationSchema } } } },
  responses: {
    200: {
      description: "Operation complete",
      content: { "application/json": { schema: z.object({ success: z.literal(true) }) } },
    },
    ...errors,
  },
});
export const accountsAdminRouter = new OpenAPIHono();
accountsAdminRouter.use("*", ...withApiKeyAndMember());
accountsAdminRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  c.header("Cache-Control", "no-store");
  return c.json(await getAdminAccounts(orgId).catch(apiError), 200);
});
accountsAdminRouter.openapi(operateRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const actor = requireAdminMember(c);
  return c.json(await operateAdminAccounts(orgId, actor.profileId, c.req.valid("json")).catch(apiError), 200);
});
