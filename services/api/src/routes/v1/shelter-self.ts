import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getMemberShelterPage } from "@playa-os/portal-data/shelters/member-page";
import {
  createOwnedShelter,
  deleteOwnedShelter,
  OwnerShelterError,
  updateOwnedShelter,
} from "@playa-os/portal-data/shelters/owner";

import { ApiError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const shelterTypes = z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]);
export const OwnerShelterPatchSchema = z
  .object({
    name: z.string().max(100).nullable().optional(),
    maxOccupants: z.number().int().min(1).max(100).optional(),
    rvLengthFt: z.number().int().positive().nullable().optional(),
    rvAmperage: z
      .union([z.literal(30), z.literal(50)])
      .nullable()
      .optional(),
    shelterLengthFt: z.number().positive().nullable().optional(),
    shelterWidthFt: z.number().positive().nullable().optional(),
    shelterHeightFt: z.number().positive().nullable().optional(),
    needsPower: z.boolean().optional(),
    needsPumping: z.boolean().optional(),
    shelterDescription: z.string().max(2000).nullable().optional(),
  })
  .strict()
  .openapi("OwnerShelterPatch");
export const OwnerShelterCreateSchema = OwnerShelterPatchSchema.extend({
  year: z.number().int().min(2000).max(2100).optional(),
  shelterType: shelterTypes,
  maxOccupants: z.number().int().min(1).max(100),
  payerUserId: z.string().uuid().nullable().optional(),
  mateUserIds: z.array(z.string().uuid()).max(99).optional(),
  completeWizard: z.boolean().optional(),
  hasSpaceForOthers: z.boolean().optional(),
  askingPrice: z.number().min(0).max(1000000).nullable().optional(),
})
  .strict()
  .openapi("OwnerShelterCreate");
const MemberShelterSchema = z
  .object({
    id: z.string(),
    name: z.string().nullable(),
    shelterType: z.string(),
    maxOccupants: z.number(),
    rvLengthFt: z.number().nullable(),
    rvAmperage: z.number().nullable(),
    shelterLengthFt: z.number().nullable(),
    shelterWidthFt: z.number().nullable(),
    shelterHeightFt: z.number().nullable(),
    needsPower: z.boolean().nullable(),
    needsPumping: z.boolean().nullable(),
    shelterDescription: z.string().nullable(),
    members: z.array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        isOwner: z.boolean(),
        assignmentId: z.string(),
        status: z.string(),
      }),
    ),
  })
  .openapi("MemberShelter");
export const MemberShelterPageSchema = z
  .object({
    currentAssignment: z.object({ id: z.string(), isOwner: z.boolean(), shelter: MemberShelterSchema }).nullable(),
    availableShelters: z.array(MemberShelterSchema),
    pendingInvites: z.array(
      z.object({
        id: z.string(),
        shelter: z.object({
          id: z.string(),
          name: z.string().nullable(),
          shelterType: z.string(),
          ownerName: z.string().nullable(),
        }),
      }),
    ),
  })
  .openapi("MemberShelterPage");
const errors = z.object({ error: z.string(), code: z.string() });
const failures = {
  400: { description: "Invalid input", content: { "application/json": { schema: errors } } },
  401: { description: "Unauthorized", content: { "application/json": { schema: errors } } },
  403: { description: "Forbidden", content: { "application/json": { schema: errors } } },
  404: { description: "Not found", content: { "application/json": { schema: errors } } },
  409: { description: "Conflict", content: { "application/json": { schema: errors } } },
  429: rateLimit429(errors),
};
const security = [{ apiKey: [], memberToken: [] }];
const tags = ["Shelters"];
const listRoute = createRoute({
  method: "get",
  path: "/members/me/shelters",
  tags,
  security,
  summary: "Get the acting member's shelter page",
  request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }) },
  responses: {
    200: {
      description: "Member shelter cards and own invitations",
      content: { "application/json": { schema: MemberShelterPageSchema } },
    },
    ...failures,
  },
});
const create = createRoute({
  method: "post",
  path: "/members/me/shelters",
  tags,
  security,
  summary: "Create an owned shelter and optional wizard invitations",
  request: { body: { required: true, content: { "application/json": { schema: OwnerShelterCreateSchema } } } },
  responses: {
    201: {
      description: "Shelter created",
      content: { "application/json": { schema: z.object({ shelterId: z.string(), shareUrl: z.string().nullable() }) } },
    },
    ...failures,
  },
});
const update = createRoute({
  method: "patch",
  path: "/members/me/shelters/{id}",
  tags,
  security,
  summary: "Update an owned shelter",
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { required: true, content: { "application/json": { schema: OwnerShelterPatchSchema } } },
  },
  responses: {
    200: {
      description: "Shelter updated",
      content: { "application/json": { schema: z.object({ updated: z.literal(true) }) } },
    },
    ...failures,
  },
});
const remove = createRoute({
  method: "delete",
  path: "/members/me/shelters/{id}",
  tags,
  security,
  summary: "Delete an owned shelter and its RV addon assignment",
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: {
      description: "Shelter deleted",
      content: { "application/json": { schema: z.object({ shelterType: z.string() }) } },
    },
    ...failures,
  },
});
async function ownerOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof OwnerShelterError) {
      const status = { validation: 400, forbidden: 403, not_found: 404, conflict: 409 }[error.code];
      const code = {
        validation: "VALIDATION",
        forbidden: "FORBIDDEN",
        not_found: "NOT_FOUND",
        conflict: "CONFLICT",
      } as const;
      throw new ApiError(error.message, code[error.code], status);
    }
    throw error;
  }
}
export const shelterSelfRouter = new OpenAPIHono();
shelterSelfRouter.use("*", ...withApiKeyAndMember());
shelterSelfRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { profileId: userId } = requireMember(c);
  return c.json(await getMemberShelterPage({ orgId, userId, year: c.req.valid("query").year }), 200);
});
shelterSelfRouter.openapi(create, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { profileId: userId, supabaseUserId } = requireMember(c);
  return c.json(
    await ownerOperation(() => createOwnedShelter({ orgId, userId, supabaseUserId }, c.req.valid("json"))),
    201,
  );
});
shelterSelfRouter.openapi(update, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { profileId: userId } = requireMember(c);
  return c.json(
    await ownerOperation(() => updateOwnedShelter({ orgId, userId }, c.req.valid("param").id, c.req.valid("json"))),
    200,
  );
});
shelterSelfRouter.openapi(remove, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { profileId: userId } = requireMember(c);
  return c.json(await ownerOperation(() => deleteOwnedShelter({ orgId, userId }, c.req.valid("param").id)), 200);
});
