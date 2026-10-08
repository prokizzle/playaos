import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getAdminMemberExport } from "@playa-os/portal-data/members/admin-export";
import { adminImportOperationSchema, runAdminImportOperation } from "@playa-os/portal-data/members/admin-import";
import {
  AdminMemberError,
  getAdminMemberDetail,
  getAdminMemberHistory,
  runAdminMemberOperation,
} from "@playa-os/portal-data/members/admin-operations";
import { adminMemberOperationSchema } from "@playa-os/portal-data/members/admin-operations-schema";
import { memberSelfProfileSchema } from "@playa-os/portal-data/members/self-profile";

import { ApiError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid input" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Not found" },
  409: { content: { "application/json": { schema: errorSchema } }, description: "Conflict" },
  429: rateLimit429(errorSchema),
};
const common = { tags: ["Members"], security: [{ apiKey: [], memberToken: [] }] };
async function operation<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AdminMemberError)
      throw new ApiError(
        error.message,
        error.code === "forbidden"
          ? "FORBIDDEN"
          : error.code === "not_found"
            ? "NOT_FOUND"
            : error.code === "conflict"
              ? "CONFLICT"
              : "VALIDATION",
        error.code === "forbidden" ? 403 : error.code === "not_found" ? 404 : error.code === "conflict" ? 409 : 400,
      );
    throw error;
  }
}
export const membersAdminOperationsRouter = new OpenAPIHono();
membersAdminOperationsRouter.use("*", ...withApiKeyAndMember());
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/members/admin/operation",
    request: { body: { required: true, content: { "application/json": { schema: adminMemberOperationSchema } } } },
    responses: {
      ...errors,
      200: {
        description: "Updated",
        content: {
          "application/json": {
            schema: z.object({
              success: z.literal(true),
              profileId: z.string().optional(),
              year: z.number().optional(),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const actor = requireAdminMember(c);
    return c.json(
      await operation(() => runAdminMemberOperation({ orgId, profileId: actor.profileId }, c.req.valid("json"))),
      200,
    );
  },
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/members/admin/import-operation",
    request: { body: { required: true, content: { "application/json": { schema: adminImportOperationSchema } } } },
    responses: {
      ...errors,
      200: {
        description: "Import or invitation result",
        content: {
          "application/json": {
            schema: z.object({
              duplicates: z.array(z.string()).optional(),
              created: z.number().optional(),
              failed: z.number().optional(),
              errors: z.array(z.string()).optional(),
              createdRows: z.array(z.object({ index: z.number(), profileId: z.string() })).optional(),
              sent: z.number().optional(),
              skipped: z.number().optional(),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const actor = requireAdminMember(c);
    return c.json(
      await operation(() => runAdminImportOperation({ orgId, profileId: actor.profileId }, c.req.valid("json"))),
      200,
    );
  },
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/{id}/detail",
    request: {
      params: z.object({ id: z.string().uuid() }),
      query: z.object({ year: z.coerce.number().int().optional() }),
    },
    responses: {
      ...errors,
      200: {
        description: "Member profile and travel fields",
        content: { "application/json": { schema: memberSelfProfileSchema } },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const result = await getAdminMemberDetail(orgId, c.req.valid("param").id, c.req.valid("query").year);
    if (!result) throw new NotFoundError("Member");
    return c.json(memberSelfProfileSchema.parse(result), 200);
  },
);
membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/{id}/history",
    request: { params: z.object({ id: z.string().uuid() }) },
    responses: {
      ...errors,
      200: {
        description: "Profile edit history",
        content: {
          "application/json": {
            schema: z.object({
              data: z.array(
                z.object({ id: z.string(), editorName: z.string(), changes: z.unknown(), createdAt: z.string() }),
              ),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    return c.json({ data: await getAdminMemberHistory(orgId, c.req.valid("param").id) }, 200);
  },
);

membersAdminOperationsRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/admin/export",
    request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2100) }) },
    responses: {
      ...errors,
      200: {
        description: "Member contact export",
        content: {
          "application/json": {
            schema: z.object({
              data: z.array(
                z.object({
                  email: z.string().nullable(),
                  firstName: z.string().nullable(),
                  lastName: z.string().nullable(),
                  status: z.string().nullable(),
                  role: z.string().nullable(),
                  hasPaidBaseDues: z.boolean(),
                  hasPaidRvDues: z.boolean(),
                  ownsRvShelter: z.boolean(),
                  shelterType: z.string().nullable(),
                  isAttending: z.boolean(),
                }),
              ),
            }),
          },
        },
      },
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    return c.json({ data: await getAdminMemberExport(orgId, c.req.valid("query").year) }, 200);
  },
);
