import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getProfileById, listProfiles } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

const MemberSchema = z
  .object({
    id: z.string(),
    firstName: z.string(),
    lastName: z.string(),
    name: z.string().nullable(),
    email: z.string(),
    phone: z.string().nullable().optional(),
    role: z.string().nullable(),
    status: z.string().nullable(),
    orgId: z.string(),
    createdAt: z.string().nullable(),
    bio: z.string().nullable().optional(),
    playaName: z.string().nullable().optional(),
    socialMedia: z.record(z.string(), z.unknown()).nullable().optional(),
    showSocialsInDirectory: z.boolean().optional(),
    profilePhotoPath: z.string().nullable().optional(),
    emergencyContactName: z.string().nullable().optional(),
    emergencyContactRelationship: z.string().nullable().optional(),
    emergencyContactPhone: z.string().nullable().optional(),
    yearJoined: z.number().int().nullable().optional(),
  })
  .openapi("Member");

const ErrorSchema = z
  .object({
    error: z.string(),
    code: z.string(),
  })
  .openapi("MembersError");

const listRoute = createRoute({
  method: "get",
  path: "/members",
  tags: ["Members"],
  summary: "List camp members",
  description: "List camp members, optionally filtered by role or status.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      role: z
        .enum(["member", "admin", "applicant", "super_admin"])
        .optional()
        .openapi({ description: "Filter by role" }),
      status: z.string().optional().openapi({ description: "Filter by status" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(MemberSchema) } },
      description: "List of members",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/members/{id}",
  tags: ["Members"],
  summary: "Get a member by ID",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Member profile ID (uuid)" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MemberSchema } },
      description: "Member profile",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Member not found" },
    429: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Rate limit exceeded — see Retry-After header for backoff seconds and X-RateLimit-{Limit,Remaining} for current quota",
    },
  },
});

export const membersRouter = new OpenAPIHono();

membersRouter.use("*", ...withApiKey());

membersRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { role, status } = c.req.valid("query");
  const members = await listProfiles(orgId, { role, status });
  return c.json(
    members.map((m) => ({
      id: m.id,
      firstName: m.firstName,
      lastName: m.lastName,
      name: m.name,
      email: m.email,
      role: m.role,
      status: m.status,
      orgId: m.orgId,
      createdAt: m.createdAt,
      bio: m.bio,
      playaName: m.playaName,
      // Server-side enforcement: only expose socials when the member opted in.
      // Drizzle jsonb types as JSONValue; API contract narrows to Record<string, unknown>|null.
      socialMedia: m.showSocialsInDirectory ? (m.socialMedia as Record<string, unknown> | null) : null,
      showSocialsInDirectory: m.showSocialsInDirectory ?? undefined,
      profilePhotoPath: m.profilePhotoPath,
      yearJoined: m.yearJoined,
    })),
    200,
  );
});

membersRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  const m = await getProfileById(id, orgId);
  if (!m) {
    return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(
    {
      id: m.id,
      firstName: m.firstName,
      lastName: m.lastName,
      name: m.name,
      email: m.email,
      phone: m.phone,
      role: m.role,
      status: m.status,
      orgId: m.orgId,
      createdAt: m.createdAt,
      bio: m.bio,
      playaName: m.playaName,
      socialMedia: m.showSocialsInDirectory ? (m.socialMedia as Record<string, unknown> | null) : null,
      showSocialsInDirectory: m.showSocialsInDirectory ?? undefined,
      profilePhotoPath: m.profilePhotoPath,
      emergencyContactName: m.emergencyContactName,
      emergencyContactRelationship: m.emergencyContactRelationship,
      emergencyContactPhone: m.emergencyContactPhone,
      yearJoined: m.yearJoined,
    },
    200,
  );
});
