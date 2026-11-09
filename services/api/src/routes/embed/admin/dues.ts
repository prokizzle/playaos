import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { ContractError } from "@playa-os/portal-data/contracts";
import { createDuesRecord, updateDuesRecord } from "@playa-os/portal-data/dues/admin";
import { MAX_EVENT_SCOPE_YEAR, MIN_EVENT_SCOPE_YEAR } from "@playa-os/portal-data/org/event-scope";
import { authenticateEmbedAdminRequest } from "@playa-os/portal-infra/embed/auth";
import { ConflictError } from "@playa-os/portal-infra/errors";
import { Hono } from "hono";
import { z } from "zod";

import { ApiError } from "../../../lib/errors";
import { resolvePaymentWriteScope } from "../../../lib/event-scope";
import { isEventReadOnlyError } from "../../../middleware/event-read-only";
import { parseEmbedJsonBody } from "../parse-body";

/**
 * Admin embed surface for dues CRUD (PLA-708). Mounted at
 * /api/embed/v1/admin/dues. Bearer-only admin JWT — org + role
 * from verified claims. Creates and updates manual dues records.
 *
 * A record is an org-wide payment root with no dues line (ADR-129). `eventId` (or the legacy
 * `event_id` spelling) or `year` on create (ADR-132), when sent, only checks that
 * `duesCollectionId` belongs to that event, or to that year with no event; this mirrors
 * POST /api/v1/dues. Update takes no scope.
 */
const embedAdminDues = new Hono();

const createSchema = z.object({
  userId: z.string().uuid(),
  amount: z.number().positive(),
  paymentMethod: z.string().optional(),
  duesCollectionId: z.string().uuid().optional(),
  // Same spelling as POST /api/v1/dues, so `admin.dues.create` sends one body to either transport.
  eventId: z.string().uuid().optional(),
  event_id: z.string().uuid().optional(),
  year: z.number().int().min(MIN_EVENT_SCOPE_YEAR).max(MAX_EVENT_SCOPE_YEAR).optional(),
});

const SCOPE_ERROR_CODES: Record<string, string> = {
  NOT_FOUND: "not_found",
  VALIDATION: "validation",
  EVENT_REQUIRED: "event_required",
};

const updateSchema = z.object({
  amount: z.number().positive().optional(),
  paymentStatus: z.string().optional(),
  paymentMethod: z.string().optional(),
});

/** The embed spelling of a domain `EventReadOnlyError` (ADR-132). */
function eventReadOnlyBody(err: unknown) {
  const eventId = (err as { extra?: { eventId?: unknown } }).extra?.eventId;
  return {
    error: "This event is archived and read-only",
    code: "event_read_only",
    ...(typeof eventId === "string" ? { details: { eventId } } : {}),
  };
}

embedAdminDues.post("/", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  const parsed = await parseEmbedJsonBody(c, createSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  const { eventId: camelEventId, event_id: snakeEventId, year, ...input } = parsed.data;
  if (camelEventId && snakeEventId && camelEventId !== snakeEventId) {
    return c.json({ error: "eventId and event_id disagree", code: "validation" }, 400);
  }
  const eventId = camelEventId ?? snakeEventId;
  try {
    const scope =
      eventId !== undefined || year !== undefined
        ? await resolvePaymentWriteScope(auth.orgId, { eventId, year }, { access: "write" })
        : undefined;
    const result = await createDuesRecord(dbAdmin, auth.orgId, input, scope);
    if (result.ok) return c.json({ paymentId: result.paymentId }, 201);
    if (result.reason === "member_not_found") return c.json({ error: "Member not found", code: "not_found" }, 404);
    if (result.reason === "collection_not_found")
      return c.json({ error: "Dues collection not found", code: "not_found" }, 404);
    return c.json({ error: "Dues collection does not belong to the requested event or year", code: "validation" }, 400);
  } catch (err) {
    // A new charge, not reconciliation (ADR-132, playa-0i3qp.11.2.46): the write scope refuses a sent
    // archived event, and the writer refuses an archived collection's event under its lock.
    if (isEventReadOnlyError(err)) return c.json(eventReadOnlyBody(err), 403);
    const code = err instanceof ApiError ? SCOPE_ERROR_CODES[err.code] : undefined;
    if (err instanceof ApiError && code) {
      const status = err.statusCode as 400 | 404 | 409;
      return c.json({ error: err.message, code, ...(err.extra ? { details: err.extra } : {}) }, status);
    }
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to create dues record", code: "server_error" },
      500,
    );
  }
});

embedAdminDues.patch("/:id", async (c) => {
  const auth = await authenticateEmbedAdminRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }

  const parsed = await parseEmbedJsonBody(c, updateSchema, "Invalid request body");
  if (!parsed.ok) return parsed.response;

  try {
    const result = await updateDuesRecord(dbAdmin, auth.orgId, c.req.param("id"), parsed.data);
    return c.json(result, 200);
  } catch (err) {
    // On an archived event a new amount or a status back to pending is new billing and is refused
    // under the event's lock (ADR-132, playa-0i3qp.11.2.47); reconciliation edits pass.
    if (isEventReadOnlyError(err)) return c.json(eventReadOnlyBody(err), 403);
    if (err instanceof ContractError) return c.json({ error: err.message, code: "validation" }, 400);
    if (err instanceof ConflictError) return c.json({ error: err.message, code: "conflict" }, 409);
    const message = err instanceof Error ? err.message : "Failed to update dues record";
    const status = message.includes("not found") ? 404 : 500;
    return c.json({ error: message, code: status === 404 ? "not_found" : "server_error" }, status);
  }
});

export { embedAdminDues };
