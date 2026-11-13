import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  getDuesStatus,
  getProfileById,
  listDuesSummary,
  listDuesTypePayors,
  listEventDuesPayments,
  listEventMemberDuesStatus,
  listMemberDuesStatus,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { duesType } from "@playa-os/db/schema";
import { ContractError } from "@playa-os/portal-data/contracts";
import { createDuesRecord, updateDuesRecord } from "@playa-os/portal-data/dues/admin";
import { listEventDuesStatus } from "@playa-os/portal-data/payments/event-dues-status";
import { ConflictError as PortalConflictError } from "@playa-os/portal-infra/errors";

import { decodeCursor, paginate, paginatedResponse, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveMemberYearedEventScope,
  resolvePaymentWriteScope,
  resolveYearedEventScope,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isEventReadOnlyError } from "../../middleware/event-read-only";
import { isActiveAdminMember, requireMember, scopeToMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const DuesStatusSchema = z
  .object({
    userId: z.string().nullable(),
    year: z.number().nullable(),
    paymentStatus: z.string().nullable(),
    amountOwed: z.string().nullable(),
    amountPaid: z.string().nullable(),
    balance: z.string().nullable(),
    eventId: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .openapi({ description: "Event the row is for; absent on the annual path" }),
  })
  .openapi("DuesStatus");

const DuesListResponseSchema = paginatedResponse(DuesStatusSchema, "DuesListResponse");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("DuesError");

function mapDuesWriteError(err: unknown, fallback: string): never {
  if (err instanceof ContractError) throw new ValidationError(err.message);
  // The error handler answers it as 403 EVENT_READ_ONLY (ADR-132).
  if (isEventReadOnlyError(err)) throw err;
  if (err instanceof PortalConflictError) throw new ConflictError(err.message);
  const message = err instanceof Error ? err.message : fallback;
  if (message.includes("not found")) throw new NotFoundError("Dues record");
  throw new ApiError(message, "UNKNOWN", 500);
}

const listRoute = createRoute({
  method: "get",
  path: "/dues",
  tags: ["Dues"],
  summary: "List dues payment status",
  description:
    "Returns per-member dues rows with owed/paid/balance amounts. Requires a member token; members see only their own rows, admins may filter by any member or none. Scope with `eventId` or `year` (ADR-132): an event reads its participants from `event_user_payment_status` and adds `eventId`; a year with no event reads the annual `user_payment_status`, which counts annual (`event_id IS NULL`) rows only. With neither, the organization's configured active camp year is used and resolved the same way; when no active year is configured the request is 400. An unknown event is 404, and a year matching several events fails with 409 EVENT_REQUIRED.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      userId: z.string().uuid().optional().openapi({ description: "Filter to a single member" }),
      ...eventScopeQuery,
      paymentStatus: z
        .enum(["unpaid", "partial", "paid"])
        .optional()
        .openapi({ description: "Filter by computed payment status" }),
      ...paginationQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: DuesListResponseSchema } },
      description: "Dues status rows",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope or filter" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
    409: eventRequired409,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const CreateDuesBody = z
  .object({
    userId: z.string().uuid(),
    amount: z.number().positive(),
    paymentMethod: z.string().optional(),
    duesCollectionId: z.string().uuid().optional(),
    ...eventScopeBody,
  })
  .openapi("CreateDuesBody");

const UpdateDuesBody = z
  .object({
    amount: z.number().positive().optional(),
    paymentStatus: z.string().optional(),
    paymentMethod: z.string().optional(),
  })
  .openapi("UpdateDuesBody");

const createRouteDef = createRoute({
  method: "post",
  path: "/dues",
  tags: ["Dues"],
  summary: "Create a manual dues record",
  description:
    "Admin-only. Requires dues:write and a member token (ADR-087 / PLA-1203). Creates a pending payment root, which is organization-wide (ADR-129), and no dues line. `eventId` or `year` (ADR-132), when sent, only checks that `duesCollectionId` belongs to that event, or to that year with no event (400 otherwise). An unknown event is 404 and a year matching several events fails with 409 EVENT_REQUIRED. With neither, the collection only has to belong to the organization. A new record is a charge, not reconciliation, so a collection of an archived event, or a sent archived event, is 403 EVENT_READ_ONLY; unarchive the event to bill late.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateDuesBody } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: z.unknown() } }, description: "Created" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Forbidden, or EVENT_READ_ONLY for an archived event",
    },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Member, collection or event not found",
    },
    409: eventRequired409,
    429: rateLimit429(ErrorSchema),
  },
});

const MemberDuesStatusSchema = z
  .object({
    userId: z.string().nullable(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    memberStatus: z.string().nullable(),
    year: z.number().nullable(),
    hasPaidBaseDues: z.boolean().nullable(),
    hasPaidRvDues: z.boolean().nullable(),
    rvType: z.string().nullable(),
    totalPaid: z.string().nullable(),
    totalDonations: z.string().nullable(),
    ownsRvShelter: z.boolean().nullable(),
    rvAmperage: z.number().nullable(),
    attendanceResponse: z.string().nullable(),
    /** Whether the member has ever signed in (PLA-1343). */
    hasLoggedIn: z.boolean().nullable(),
    eventId: z
      .string()
      .uuid()
      .nullable()
      .optional()
      .openapi({ description: "Event the row is for; absent or null on the annual path" }),
    participationStatus: z
      .string()
      .nullable()
      .optional()
      .openapi({ description: "Event participation status; absent or null on the annual path" }),
  })
  .openapi("MemberDuesStatus");

const DuesSummaryRowSchema = z
  .object({
    year: z.number().nullable(),
    duesType: z.string().nullable(),
    displayName: z.string().nullable(),
    tierPrice: z.string().nullable(),
    memberCount: z.number().nullable(),
    totalCollected: z.string().nullable(),
    paymentCount: z.number().nullable(),
  })
  .openapi("DuesSummaryRow");

const DuesTypePayorSchema = z
  .object({
    id: z.string(),
    userId: z.string().nullable(),
    name: z.string().nullable(),
    email: z.string().nullable(),
    amount: z.string().nullable(),
    paidAt: z.string().nullable(),
  })
  .openapi("DuesTypePayor");

const scopeErrors = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope, or none configured" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
  409: eventRequired409,
};

const SCOPE_NOTE =
  "Scope with `eventId` or `year` (ADR-132). With neither, the org's configured active camp year; 400 when none is configured. A year matching several events fails with EVENT_REQUIRED.";

const duesStatusRoute = createRoute({
  method: "get",
  path: "/admin/dues/status",
  tags: ["Dues"],
  summary: "List the per-member dues status view (admin)",
  description: `Admin-only (PLA-1336). Paid base/RV dues, RV shelter state, donation totals and attendance per member. ${SCOPE_NOTE} An event reads \`event_member_dues_status\` and adds \`eventId\` and \`participationStatus\`; the annual \`member_dues_status\` view only has rows for the active camp year. Requires dues:read and a member token.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(MemberDuesStatusSchema) }) } },
      description: "Dues status rows",
    },
    ...scopeErrors,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

const duesSummaryRoute = createRoute({
  method: "get",
  path: "/admin/dues/summary",
  tags: ["Dues"],
  summary: "List the per-tier dues summary view (admin)",
  description: `Admin-only (PLA-1336). Member count and amount collected per active tier, plus donation/other rollups, from \`dues_summary\` or, for an event, \`event_dues_summary\`. ${SCOPE_NOTE} Requires dues:read and a member token.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(DuesSummaryRowSchema) }) } },
      description: "Dues summary rows",
    },
    ...scopeErrors,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

const duesPayorsRoute = createRoute({
  method: "get",
  path: "/admin/dues/payors",
  tags: ["Dues"],
  summary: "List who paid a given dues type (admin)",
  description: `Admin-only (PLA-1336). Non-refunded \`dues_payments\` lines on succeeded, non-refunded payments for one dues type, joined to the payer profile and payment date, sorted by name. ${SCOPE_NOTE} Requires dues:read and a member token.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      duesType: z.enum(duesType.enumValues).openapi({ description: "Dues type to list payors for" }),
      ...eventScopeQuery,
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ data: z.array(DuesTypePayorSchema) }) } },
      description: "Dues type payors",
    },
    ...scopeErrors,
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
    429: rateLimit429(ErrorSchema),
  },
});

type EventMemberDuesStatusRow = Awaited<ReturnType<typeof listEventMemberDuesStatus>>[number];
type EventDuesLine = Awaited<ReturnType<typeof listEventDuesPayments>>[number];

/** Event rows in the annual `MemberDuesStatus` contract, plus event identity. */
function toEventMemberDuesStatus(row: EventMemberDuesStatusRow, year: number) {
  return {
    userId: row.userId,
    name: row.name,
    email: row.email,
    memberStatus: row.memberStatus,
    year,
    hasPaidBaseDues: row.hasPaidBaseDues,
    hasPaidRvDues: row.hasPaidRvDues,
    rvType: row.rvType,
    totalPaid: row.totalPaid,
    totalDonations: row.totalDonations,
    ownsRvShelter: row.ownsRvShelter,
    rvAmperage: row.rvAmperage,
    attendanceResponse: row.attendanceResponse,
    hasLoggedIn: row.hasLoggedIn,
    eventId: row.eventId,
    participationStatus: row.participationStatus,
  };
}

/**
 * Event dues lines as payors, with the annual `listDuesTypePayors` rule: only non-refunded lines
 * on succeeded, non-refunded payments, sorted by name (nulls last, as Postgres sorts ASC).
 */
function toEventDuesTypePayors(lines: EventDuesLine[]) {
  return lines
    .filter((l) => l.paymentStatus === "succeeded" && l.paymentRefundedAt === null && l.lineRefunded === false)
    .map((l) => ({ id: l.id, userId: l.userId, name: l.name, email: l.email, amount: l.total, paidAt: l.paymentDate }))
    .sort((a, b) => {
      if (a.name === b.name) return 0;
      if (a.name === null) return 1;
      if (b.name === null) return -1;
      return a.name.localeCompare(b.name);
    });
}

const patchRouteDef = createRoute({
  method: "patch",
  path: "/dues/{id}",
  tags: ["Dues"],
  summary: "Update a dues record",
  description:
    "Admin-only. Requires dues:write and a member token (ADR-087 / PLA-1203). Edits the organization-wide payment root (ADR-129) and takes no event or year. On an archived event (reached through the record's collection or its dues lines) a new `amount`, or `paymentStatus` back to `pending`, is new billing and is 403 EVENT_READ_ONLY (ADR-132); marking a record succeeded or failed and changing `paymentMethod` stay writable. A field sent with its current value is not an edit. A billing edit on a record whose collection reference is missing is 409 CONFLICT; reconciliation edits still pass. `paymentStatus` moves only along pending to succeeded or failed, and failed to pending. Any other move is 400 (playa-0i3qp.11.2.52). A dues edit never marks a record refunded: `paymentStatus: refunded` is 400 VALIDATION unless the record is already refunded, which is no edit. Refund a payment with the `refund` or `link_refund` action of `POST /api/v1/admin/payments/operations`, which also records `refundedAt` and the refunded dues lines (playa-0i3qp.11.2.53). A `paymentStatus` change on a void or manual refund entry, or on a payment that a void or manual refund already reversed, is 409 CONFLICT (playa-0i3qp.11.78).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: { content: { "application/json": { schema: UpdateDuesBody } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: z.unknown() } }, description: "Updated" },
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Validation error, a paymentStatus change the transition table does not allow, or a move to refunded (use the refund action)",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Forbidden, or EVENT_READ_ONLY: the edit bills an archived event",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "CONFLICT: a billing edit on a record whose collection reference is missing, or a status change that would undo a manual void or refund",
    },
    429: rateLimit429(ErrorSchema),
  },
});

export const duesRouter = new OpenAPIHono();

duesRouter.use("*", ...withApiKeyAndMember());

duesRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    const { userId, year, eventId, paymentStatus, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Member-scoped (PLA-1195): a non-admin caller is pinned to their own profile id.
    const filters = { userId: scopeToMember(c, userId), paymentStatus, limit: limit + 1, offset };
    // Neither param reads the configured active camp year, resolved like a year-only request
    // (playa-0i3qp.29): the annual ledger now excludes event rows, so an event year must read
    // its event or its dues would show as unpaid. Drafts are admin-only (ADR-128, playa-0i3qp.11.127).
    const scope = await resolveMemberYearedEventScope(orgId, { year, eventId }, isActiveAdminMember(requireMember(c)));
    if (scope.kind === "event") {
      const rows = await listEventDuesStatus(orgId, scope.event.id, filters);
      return c.json(
        paginate(
          rows.map((row) => ({ ...row, year: scope.year })),
          limit,
          offset,
        ),
        200,
      );
    }
    const rows = await getDuesStatus(orgId, { ...filters, year: scope.year });
    return c.json(paginate(rows, limit, offset), 200);
  },
  rejectInvalidScopeParams,
);

duesRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  const body = c.req.valid("json");
  const member = await getProfileById(body.userId, orgId);
  if (!member) throw new NotFoundError("Member", body.userId);
  // A new charge, not reconciliation: an archived event is 403 EVENT_READ_ONLY here, and the writer
  // re-checks the collection's event under its lock (ADR-132, playa-0i3qp.11.2.46).
  const scope =
    body.year !== undefined || body.eventId !== undefined
      ? await resolvePaymentWriteScope(orgId, body, { access: "write" })
      : undefined;
  let result: Awaited<ReturnType<typeof createDuesRecord>>;
  try {
    result = await createDuesRecord(dbAdmin, orgId, body, scope);
  } catch (err) {
    mapDuesWriteError(err, "Failed to create dues record");
  }
  if (result.ok) return c.json({ paymentId: result.paymentId }, 201);
  if (result.reason === "member_not_found") throw new NotFoundError("Member", body.userId);
  if (result.reason === "collection_not_found") throw new NotFoundError("Dues collection", body.duesCollectionId);
  throw new ValidationError("Dues collection does not belong to the requested event or year", {
    duesCollectionId: "Not in the requested event or year",
  });
});

duesRouter.openapi(patchRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  try {
    return c.json(await updateDuesRecord(dbAdmin, orgId, c.req.valid("param").id, c.req.valid("json")), 200);
  } catch (err) {
    mapDuesWriteError(err, "Failed to update dues record");
  }
});

duesRouter.openapi(
  duesStatusRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    requireAdminMember(c);
    const scope = await resolveYearedEventScope(orgId, c.req.valid("query"));
    if (scope.kind === "annual") {
      return c.json({ data: await listMemberDuesStatus(orgId, { year: scope.year }) }, 200);
    }
    const rows = await listEventMemberDuesStatus(orgId, scope.event.id);
    return c.json({ data: rows.map((row) => toEventMemberDuesStatus(row, scope.year)) }, 200);
  },
  rejectInvalidScopeParams,
);

duesRouter.openapi(
  duesSummaryRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    requireAdminMember(c);
    const scope = await resolveYearedEventScope(orgId, c.req.valid("query"));
    if (scope.kind === "annual") return c.json({ data: await listDuesSummary(orgId, { year: scope.year }) }, 200);
    const rows = await listDuesSummary(orgId, { eventId: scope.event.id });
    return c.json({ data: rows.map((row) => ({ ...row, year: scope.year })) }, 200);
  },
  rejectInvalidScopeParams,
);

duesRouter.openapi(
  duesPayorsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "dues:read");
    requireAdminMember(c);
    const { duesType: type, ...scopeParams } = c.req.valid("query");
    const scope = await resolveYearedEventScope(orgId, scopeParams);
    if (scope.kind === "annual") {
      return c.json({ data: await listDuesTypePayors(orgId, { duesType: type, year: scope.year }) }, 200);
    }
    const lines = await listEventDuesPayments(orgId, scope.event.id, { duesType: type });
    return c.json({ data: toEventDuesTypePayors(lines) }, 200);
  },
  rejectInvalidScopeParams,
);
