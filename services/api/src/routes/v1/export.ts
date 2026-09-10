import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { listProfiles, listShifts } from "@playa-os/db";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const MemberExportSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    firstName: z.string(),
    lastName: z.string(),
    email: z.string().nullable(),
    role: z.string().nullable(),
    status: z.string().nullable(),
    playaName: z.string().nullable(),
    createdAt: z.string().nullable(),
  })
  .openapi("MemberExportRow");

const ShiftExportSchema = z
  .object({
    id: z.string().uuid(),
    orgId: z.string().uuid(),
    year: z.number().int(),
    shiftDate: z.string(),
    startTime: z.string().nullable(),
    endTime: z.string().nullable(),
    shiftTypeName: z.string().nullable(),
    maxSlots: z.number().int().nullable(),
    signupCount: z.number().int(),
    isPublished: z.boolean().nullable(),
  })
  .openapi("ShiftExportRow");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("ExportError");

const membersExportRoute = createRoute({
  method: "get",
  path: "/export/members",
  tags: ["Export"],
  summary: "Export member roster rows",
  description:
    "Flat member rows for spreadsheet export (portal admin roster). Cursor-paginated. Requires the export:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      role: z.enum(["member", "admin", "applicant", "super_admin"]).optional(),
      status: z.string().optional(),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: paginatedResponse(MemberExportSchema, "MemberExportList") } },
      description: "Member export rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const shiftsExportRoute = createRoute({
  method: "get",
  path: "/export/shifts",
  tags: ["Export"],
  summary: "Export shift schedule rows",
  description:
    "Flat shift rows for spreadsheet export (portal calendar export). Cursor-paginated. Requires the export:read scope.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: paginatedResponse(ShiftExportSchema, "ShiftExportList") } },
      description: "Shift export rows",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

export const exportRouter = new OpenAPIHono();

// Org-level (ADR-086): exports are an admin surface — the key acts as the camp, no member token.
exportRouter.use("*", ...withApiKey());

exportRouter.openapi(membersExportRoute, async (c) => {
  const { orgId } = requireApiScope(c, "export:read");
  const { role, status, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listProfiles(orgId, { role, status, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        firstName: row.firstName,
        lastName: row.lastName,
        email: row.email,
        role: row.role,
        status: row.status,
        playaName: row.playaName,
        createdAt: row.createdAt,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});

exportRouter.openapi(shiftsExportRoute, async (c) => {
  const { orgId } = requireApiScope(c, "export:read");
  const { year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listShifts(orgId, { year, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json(
    {
      data: page.data.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        year: row.year,
        shiftDate: row.shiftDate,
        startTime: row.startTime,
        endTime: row.endTime,
        shiftTypeName: row.shiftType?.name ?? null,
        maxSlots: row.maxSlots,
        // Occupying signups only — canceled/waitlisted do not take a slot (PLA-983).
        signupCount: row.shiftSignups.filter((s) => s.canceledAt == null && s.waitlistedAt == null).length,
        isPublished: row.isPublished,
      })),
      nextCursor: page.nextCursor,
    },
    200,
  );
});
