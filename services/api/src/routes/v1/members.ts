import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { countProfiles, getMemberListEnrichment, getProfileById, listProfiles } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  createMemberForOrg,
  deactivateMemberForOrg,
  type MemberWriteErrorCode,
  updateMemberForOrg,
} from "@playa-os/portal-data/members/admin";
import { deleteMemberDevice, listMemberDevices, registerMemberDevice } from "@playa-os/portal-data/members/devices";
import {
  createProfilePhotoUploadUrl,
  deleteProfilePhoto,
  getProfilePhotoDownloadUrl,
  setProfilePhoto,
} from "@playa-os/portal-data/members/profile-photo";
import { updateMemberSelf } from "@playa-os/portal-data/members/self-update";
import { getMemberPreferences, updateMemberPreferences } from "@playa-os/portal-data/settings/member-preferences";
import { isAdminRole } from "@playa-os/shared";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  requireConfiguredCampYear,
  resolveMemberYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import {
  getMember,
  isActiveAdminMember,
  isAdminMember,
  requireMember,
  resolveMemberTarget,
} from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import {
  presentDirectoryMember,
  presentMember,
  presentMemberForAdmin,
  presentMemberSummary,
  presentMemberSummaryForAdmin,
} from "./member-presenter";
import {
  CreatePhotoUploadUrlBodySchema,
  DeleteDeviceBodySchema,
  DeleteDeviceResponseSchema,
  DeletePhotoResponseSchema,
  DirectoryMemberSchema,
  MemberDevicesResponseSchema,
  MemberPreferencesSchema,
  MemberPreferencesUpdateSchema,
  MemberSchema,
  MembersErrorSchema,
  PhotoResponseSchema,
  PhotoUploadUrlResponseSchema,
  RegisterDeviceBodySchema,
  RegisterDeviceResponseSchema,
  SetPhotoBodySchema,
} from "./members-schemas";
import { rateLimit429 } from "./shared/rate-limit-response";

const MembersListResponseSchema = paginatedResponse(
  z.union([MemberSchema, DirectoryMemberSchema]),
  "MembersListResponse",
).extend({
  total: z.number().int().openapi({ description: "Total rows matching the filters, across all pages" }),
});

function throwMemberWriteError(code: MemberWriteErrorCode, error: string): never {
  if (code === "validation") throw new ValidationError(error);
  if (code === "not_found") throw new NotFoundError("Member");
  if (code === "forbidden") throw new ForbiddenError(error);
  if (code === "conflict") throw new ConflictError(error);
  if (code === "plan_limit") throw new ApiError(error, "PLAN_LIMIT", 402);
  throw new ApiError(error, "UNKNOWN", 500);
}

const CreateMemberBodySchema = z
  .object({
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    email: z.string().email(),
    phone: z.string().nullable().optional(),
    role: z.enum(["member", "admin", "super_admin"]).optional(),
    status: z.string().optional(),
  })
  .openapi("CreateMemberBody");

const CreateMemberResponseSchema = z.object({ profileId: z.string().uuid() }).openapi("CreateMemberResponse");

const PatchMemberBodySchema = z
  .object({
    firstName: z.string().min(1).optional(),
    lastName: z.string().min(1).optional(),
    phone: z.string().nullable().optional(),
    status: z.literal("inactive").optional(),
  })
  .openapi("PatchMemberBody");

const PatchMemberResponseSchema = z
  .object({
    profileId: z.string().uuid(),
    status: z.string().optional(),
  })
  .openapi("PatchMemberResponse");

const SelfUpdateBodySchema = z
  .object({
    bio: z.string().nullable().optional(),
    playaName: z.string().nullable().optional(),
    socialMedia: z.record(z.string(), z.unknown()).nullable().optional(),
    showSocialsInDirectory: z.boolean().optional(),
    phone: z.string().nullable().optional(),
    emergencyContactName: z.string().nullable().optional(),
    emergencyContactRelationship: z.string().nullable().optional(),
    emergencyContactPhone: z.string().nullable().optional(),
    profilePhotoPath: z.string().nullable().optional(),
    yearJoined: z.number().int().nullable().optional(),
  })
  .strict()
  .openapi("MemberSelfUpdateBody");

const SelfUpdateResponseSchema = z.object({ profileId: z.string().uuid() }).openapi("MemberSelfUpdateResponse");

const listRoute = createRoute({
  method: "get",
  path: "/members",
  tags: ["Members"],
  summary: "List camp members",
  description:
    "List camp members using an org API key. Directory mode additionally requires a verified X-PlayaOS-Member-Token; other list modes remain org-level.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      role: z
        .enum(["member", "admin", "applicant", "super_admin"])
        .optional()
        .openapi({ description: "Filter by role" }),
      status: z.string().optional().openapi({ description: "Filter by status" }),
      roles: z
        .string()
        .optional()
        .openapi({ description: "Comma-separated roles; wins over `role` (e.g. admin,member)" }),
      statuses: z
        .string()
        .optional()
        .openapi({ description: "Comma-separated statuses; wins over `status` (e.g. active,inactive)" }),
      q: z
        .string()
        .optional()
        .openapi({ description: "Name/email search; directory mode searches name/playa name only" }),
      directory: z
        .enum(["true"])
        .optional()
        .openapi({ description: "Verified-member directory projection, fixed roles and name order" }),
      id: z.string().uuid().optional().openapi({ description: "Directory-only profile ID filter" }),
      homeCity: z.string().min(1).max(200).optional().openapi({ description: "Directory-only literal city substring" }),
      shelterId: z.string().uuid().optional().openapi({ description: "Directory-only shelter membership filter" }),
      shiftTypeId: z
        .string()
        .uuid()
        .optional()
        .openapi({ description: "Directory-only active-year shift-type membership filter" }),
      sortBy: z
        .enum(["name", "email", "role", "status", "createdAt"])
        .optional()
        .openapi({ description: "Sort column (default createdAt)" }),
      sortOrder: z.enum(["asc", "desc"]).optional().openapi({ description: "Sort direction (default desc)" }),
      attending: z.enum(["true", "false"]).optional().openapi({
        description: "Filter by attendance in the request's scope: `eventId`, `year`, or the configured camp year",
      }),
      year: eventScopeQuery.year,
      eventId: eventScopeQuery.eventId.openapi({
        description:
          "Canonical event (`events.id`) to scope attendance, shelters and shift types to; without `attending`, lists that event's participants",
      }),
      ...paginationQuery,
      offset: z.coerce
        .number()
        .int()
        .min(0)
        .optional()
        .openapi({ description: "Raw row offset, mutually exclusive with `cursor`" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MembersListResponseSchema } },
      description: "List of members",
    },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Invalid query parameters" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    429: rateLimit429(MembersErrorSchema),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/members/{id}",
  tags: ["Members"],
  summary: "Get a member by ID",
  description:
    'Full profile including phone and emergency contact. Requires a member token; members may fetch only themselves (use the id "me"), admins anyone in the camp.',
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({
      id: z
        .string()
        .uuid()
        .or(z.literal("me"))
        .openapi({ description: "Member profile ID (uuid), or 'me' for the acting member" }),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: MemberSchema } },
      description: "Member profile",
    },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Member not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/members",
  tags: ["Members"],
  summary: "Create a camp member",
  description:
    "Admin-only. Creates a profile (and Supabase auth user when email is set). Requires members:write, a member token, and admin/super_admin (ADR-087 / PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateMemberBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: CreateMemberResponseSchema } }, description: "Created" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    402: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Plan limit" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Forbidden" },
    409: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Conflict" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const patchRouteDef = createRoute({
  method: "patch",
  path: "/members/{id}",
  tags: ["Members"],
  summary: "Update or deactivate a camp member",
  description:
    'Admin-only. Patch profile fields, or pass `status: "inactive"` to deactivate. Requires members:write, a member token, and admin/super_admin (ADR-087 / PLA-1203).',
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { "application/json": { schema: PatchMemberBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: PatchMemberResponseSchema } }, description: "Updated" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const photoUploadUrlRoute = createRoute({
  method: "post",
  path: "/members/me/photo/upload-url",
  tags: ["Members"],
  summary: "Create a presigned profile-photo upload URL",
  description:
    "Returns a signed URL the client PUTs the photo to (max 5 MiB), then `POST /members/me/photo` with the key. Presigning keeps the photo out of the API body limit (PLA-1263).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreatePhotoUploadUrlBodySchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: PhotoUploadUrlResponseSchema } }, description: "Upload URL" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const selfPhotoDownloadRoute = createRoute({
  method: "get",
  path: "/members/me/photo/download-url",
  tags: ["Members"],
  summary: "Get the acting member's original photo",
  description:
    "Returns a short-lived signed original photo URL. Never falls back to the cropped avatar or accepts another member's ID.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ url: z.string(), fileName: z.string() }) } },
      description: "Signed original photo URL",
    },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Original photo not found" },
    500: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Storage unavailable" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const setPhotoRoute = createRoute({
  method: "post",
  path: "/members/me/photo",
  tags: ["Members"],
  summary: "Point the profile at a just-uploaded photo",
  description: "Sets `profilePhotoPath` to the public URL for the given key. Requires a member token (PLA-1263).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: SetPhotoBodySchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: PhotoResponseSchema } }, description: "Photo set" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const deletePhotoRoute = createRoute({
  method: "delete",
  path: "/members/me/photo",
  tags: ["Members"],
  summary: "Remove the acting member's profile photo",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: DeletePhotoResponseSchema } }, description: "Removed" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const listDevicesRoute = createRoute({
  method: "get",
  path: "/members/devices",
  tags: ["Members"],
  summary: "List the acting member's push devices",
  description: "Active device tokens for the acting member. Requires a member token (PLA-1261).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: MemberDevicesResponseSchema } }, description: "Devices" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const registerDeviceRoute = createRoute({
  method: "post",
  path: "/members/devices",
  tags: ["Members"],
  summary: "Register a push device",
  description: "Upserts on (userId, token). Requires a member token (PLA-1261).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: RegisterDeviceBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: RegisterDeviceResponseSchema } }, description: "Registered" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const deleteDeviceRoute = createRoute({
  method: "delete",
  path: "/members/devices",
  tags: ["Members"],
  summary: "Unregister a push device",
  description: "Deactivates a device token. Requires a member token (PLA-1261).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: DeleteDeviceBodySchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: DeleteDeviceResponseSchema } }, description: "Unregistered" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const getPreferencesRoute = createRoute({
  method: "get",
  path: "/members/me/preferences",
  tags: ["Members"],
  summary: "Get the acting member's preferences",
  description:
    "Communication preferences (email marketing opt-in) and, for admins, admin notification preferences. Requires a member token (PLA-1262).",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: { content: { "application/json": { schema: MemberPreferencesSchema } }, description: "Preferences" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const updatePreferencesRoute = createRoute({
  method: "patch",
  path: "/members/me/preferences",
  tags: ["Members"],
  summary: "Update the acting member's preferences",
  description: "Set email marketing opt-in; `adminNotifications` is admin-only. Requires a member token (PLA-1262).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: MemberPreferencesUpdateSchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: MemberPreferencesSchema } }, description: "Preferences" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

const selfUpdateRoute = createRoute({
  method: "put",
  path: "/members/me",
  tags: ["Members"],
  summary: "Update the acting member's own profile",
  description:
    "Self-scoped profile fields (bio, playa name, emergency contact, …). The subject is always the member token — there is no path id. Requires members:write and a member token (PLA-1203).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: SelfUpdateBodySchema } }, required: true } },
  responses: {
    200: { content: { "application/json": { schema: SelfUpdateResponseSchema } }, description: "Updated" },
    400: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});

export const membersRouter = new OpenAPIHono();

// GET /members stays org-level except directory=true, which requires a verified member token.
membersRouter.use("*", ...withApiKeyAndMember());

membersRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const {
      role,
      status,
      roles,
      statuses,
      q,
      directory,
      id,
      homeCity,
      shelterId,
      shiftTypeId,
      sortBy,
      sortOrder,
      attending,
      year: yearParam,
      eventId: eventIdParam,
      limit,
      cursor,
      offset: rawOffset,
    } = c.req.valid("query");
    if (cursor !== undefined && rawOffset !== undefined) {
      throw new ValidationError("Provide either cursor or offset, not both");
    }
    if (directory && requireMember(c).role === "applicant") throw new ForbiddenError("Camp membership required");
    if (!directory && (id || homeCity || shelterId || shiftTypeId))
      throw new ValidationError("Directory filters require directory=true");
    const offset = rawOffset ?? decodeCursor(cursor);

    const parseList = (value: string | undefined) =>
      value
        ?.split(",")
        .map((part) => part.trim())
        .filter(Boolean);

    // Camp-year history / attendance / shelter state for this page, in one batch, for one scope
    // (ADR-132), never the server clock. A scoped request (year, eventId, attending or directory)
    // resolves it: a foreign event is 404, an ambiguous year 409, no configured year 400. A plain
    // list stays available without a configured year and then carries no year context.
    const scoped =
      yearParam !== undefined || eventIdParam !== undefined || attending !== undefined || directory !== undefined;
    let year: number | null;
    let eventId: string | undefined;
    if (scoped) {
      // Drafts are admin-only (ADR-128, playa-0i3qp.11.127): a member token that is not an active
      // admin gets the member rule; a bare org key keeps seeing every event.
      const caller = getMember(c);
      const seesDrafts = !caller || isActiveAdminMember(caller);
      const scope = await resolveMemberYearedEventScope(orgId, { year: yearParam, eventId: eventIdParam }, seesDrafts);
      year = scope.year;
      eventId = scope.kind === "event" ? scope.event.id : undefined;
    } else {
      year = await requireConfiguredCampYear(orgId).catch((error: unknown) => {
        if (error instanceof ValidationError) return null;
        throw error;
      });
    }
    const filters = {
      role: directory ? undefined : role,
      status: directory ? undefined : status,
      roles: directory ? undefined : parseList(roles),
      statuses: directory ? undefined : parseList(statuses),
      search: q,
      sortBy: directory ? ("name" as const) : sortBy,
      sortOrder: directory ? ("asc" as const) : sortOrder,
      ...(directory ? { directory: true, id, homeCity, shelterId, shiftTypeId, year: year ?? undefined } : {}),
      // With an event, attendance reads that event's participations; otherwise it
      // is only meaningful against a year, so the two travel together.
      ...(eventId
        ? { eventId, ...(attending !== undefined ? { attending: attending === "true" } : {}) }
        : attending !== undefined && year !== null
          ? { attending: attending === "true", year }
          : {}),
    };

    const [members, total] = await Promise.all([
      listProfiles(orgId, { ...filters, limit: limit + 1, offset }),
      countProfiles(orgId, filters),
    ]);
    const page = paginate(members, limit, offset);
    const profileIds = page.data.map((member) => member.id);
    const enrichment = directory
      ? await getMemberListEnrichment(orgId, profileIds, year, { directory: true, ...(eventId ? { eventId } : {}) })
      : eventId
        ? await getMemberListEnrichment(orgId, profileIds, year, { eventId })
        : await getMemberListEnrichment(orgId, profileIds, year);

    // Admin callers get contact + shelter state for the members table; the
    // org-key-only directory summary stays free of PII (PLA-1312).
    const caller = getMember(c);
    const present = directory
      ? presentDirectoryMember
      : caller && isAdminMember(caller)
        ? presentMemberSummaryForAdmin
        : presentMemberSummary;

    return c.json(
      { data: page.data.map((m) => present(m, enrichment.get(m.id))), nextCursor: page.nextCursor, total },
      200,
    );
  },
  rejectInvalidScopeParams,
);

// Literal `/members/me` before `/members/{id}` so "me" is not treated as a uuid param.
membersRouter.openapi(selfUpdateRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const payload = c.req.valid("json");
  const result = await updateMemberSelf({
    db: dbAdmin,
    orgId,
    profileId: member.profileId,
    payload,
  });
  if (!result.ok) throwMemberWriteError(result.code, result.error);
  return c.json({ profileId: result.value.profileId }, 200);
});

function throwPreferenceError(code: string, error: string): never {
  if (code === "not_found") throw new NotFoundError("Member");
  if (code === "forbidden") throw new ForbiddenError(error);
  if (code === "validation") throw new ValidationError(error);
  throw new ApiError(error, "UNKNOWN", 500);
}

membersRouter.openapi(getPreferencesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const result = await getMemberPreferences({ db: dbAdmin, orgId, profileId: member.profileId });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(updatePreferencesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const body = c.req.valid("json");
  const result = await updateMemberPreferences({
    db: dbAdmin,
    orgId,
    profileId: member.profileId,
    emailMarketingOptIn: body.emailMarketingOptIn,
    adminNotifications: body.adminNotifications,
  });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(selfPhotoDownloadRoute, async (c) => {
  c.header("Cache-Control", "private, no-store");
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const result = await getProfilePhotoDownloadUrl({
    db: dbAdmin,
    orgId,
    profileId: member.profileId,
    original: true,
    fallbackToAvatar: false,
  });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(photoUploadUrlRoute, async (c) => {
  requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { contentType, kind } = c.req.valid("json");
  const result = await createProfilePhotoUploadUrl({ profileId: member.profileId, contentType, kind });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(setPhotoRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { key, originalKey } = c.req.valid("json");
  const result = await setProfilePhoto({ db: dbAdmin, orgId, profileId: member.profileId, key, originalKey });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(deletePhotoRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const result = await deleteProfilePhoto({ db: dbAdmin, orgId, profileId: member.profileId });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

membersRouter.openapi(listDevicesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const member = requireMember(c);
  const result = await listMemberDevices({ db: dbAdmin, orgId, profileId: member.profileId });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json({ devices: result.value }, 200);
});

membersRouter.openapi(registerDeviceRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const body = c.req.valid("json");
  const result = await registerMemberDevice({
    db: dbAdmin,
    orgId,
    profileId: member.profileId,
    token: body.token,
    platform: body.platform,
    environment: body.environment,
  });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json({ id: result.value.id, registered: true }, 201);
});

membersRouter.openapi(deleteDeviceRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const member = requireMember(c);
  const { token } = c.req.valid("json");
  const result = await deleteMemberDevice({ db: dbAdmin, orgId, profileId: member.profileId, token });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json({ unregistered: true }, 200);
});

membersRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { id } = c.req.valid("param");
  // Member-scoped (PLA-1195): the full profile carries private contact fields.
  const m = await getProfileById(resolveMemberTarget(c, id), orgId);
  if (!m) {
    return c.json({ error: "Member not found", code: "NOT_FOUND" }, 404);
  }
  // Admin callers get the editable profile row the camp's member editor needs
  // (PLA-1312); a member can only ever resolve themselves (resolveMemberTarget),
  // so they get the curated shape.
  const caller = getMember(c);
  return c.json(caller && isAdminMember(caller) ? presentMemberForAdmin(m) : presentMember(m), 200);
});

membersRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const actor = requireAdminMember(c);
  const body = c.req.valid("json");
  if (isAdminRole(body.role) && actor.role !== "super_admin") {
    throw new ForbiddenError("Only a super_admin can create an admin");
  }
  const result = await createMemberForOrg({
    db: dbAdmin,
    orgId,
    actorProfileId: actor.profileId,
    actorRole: actor.role,
    firstName: body.firstName,
    lastName: body.lastName,
    email: body.email,
    phone: body.phone ?? null,
    role: body.role,
    status: body.status,
  });
  if (!result.ok) throwMemberWriteError(result.code, result.error);
  return c.json({ profileId: result.value.profileId }, 201);
});

membersRouter.openapi(patchRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const actor = requireAdminMember(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  if (body.status === "inactive") {
    const target = await getProfileById(id, orgId);
    if (!target) throw new NotFoundError("Member", id);
    if ((target.role === "admin" || target.role === "super_admin") && actor.role !== "super_admin") {
      throw new ForbiddenError("Only a super_admin can deactivate an admin");
    }
    const result = await deactivateMemberForOrg({
      db: dbAdmin,
      orgId,
      actorProfileId: actor.profileId,
      actorRole: actor.role,
      profileId: id,
    });
    if (!result.ok) throwMemberWriteError(result.code, result.error);
    return c.json({ profileId: result.value.profileId, status: result.value.status }, 200);
  }

  const result = await updateMemberForOrg({
    db: dbAdmin,
    orgId,
    actorProfileId: actor.profileId,
    profileId: id,
    firstName: body.firstName,
    lastName: body.lastName,
    phone: body.phone,
  });
  if (!result.ok) throwMemberWriteError(result.code, result.error);
  return c.json({ profileId: result.value.profileId }, 200);
});

const adminPhotoUploadRoute = createRoute({
  ...photoUploadUrlRoute,
  path: "/members/{id}/photo/upload-url",
  summary: "Create an upload URL for a member photo (admin)",
  request: { ...photoUploadUrlRoute.request, params: z.object({ id: z.string().uuid() }) },
});
const adminSetPhotoRoute = createRoute({
  ...setPhotoRoute,
  path: "/members/{id}/photo",
  summary: "Save a member photo and optional original (admin)",
  request: { ...setPhotoRoute.request, params: z.object({ id: z.string().uuid() }) },
});
const adminDeletePhotoRoute = createRoute({
  ...deletePhotoRoute,
  path: "/members/{id}/photo",
  summary: "Remove a member photo and original (admin)",
  request: { params: z.object({ id: z.string().uuid() }) },
});
membersRouter.openapi(adminPhotoUploadRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  if (!(await getProfileById(id, orgId))) throw new NotFoundError("Member", id);
  const result = await createProfilePhotoUploadUrl({ profileId: id, ...c.req.valid("json") });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});
membersRouter.openapi(adminSetPhotoRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const result = await setProfilePhoto({
    db: dbAdmin,
    orgId,
    profileId: c.req.valid("param").id,
    ...c.req.valid("json"),
  });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});
membersRouter.openapi(adminDeletePhotoRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  const result = await deleteProfilePhoto({ db: dbAdmin, orgId, profileId: c.req.valid("param").id });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});

const photoDownloadRoute = createRoute({
  method: "get",
  path: "/members/{id}/photo/download-url",
  tags: ["Members"],
  summary: "Get an original or cropped member photo (admin)",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    query: z.object({ original: z.enum(["true", "false"]).optional() }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ url: z.string(), fileName: z.string() }) } },
      description: "Signed photo URL",
    },
    401: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Forbidden" },
    404: { content: { "application/json": { schema: MembersErrorSchema } }, description: "Photo not found" },
    429: rateLimit429(MembersErrorSchema),
  },
});
membersRouter.openapi(photoDownloadRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  requireAdminMember(c);
  const result = await getProfilePhotoDownloadUrl({
    db: dbAdmin,
    orgId,
    profileId: c.req.valid("param").id,
    original: c.req.valid("query").original !== "false",
  });
  if (!result.ok) throwPreferenceError(result.code, result.error);
  return c.json(result.value, 200);
});
