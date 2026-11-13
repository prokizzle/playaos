import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { getDocumentById, listMemberEvents } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { documentSignatures } from "@playa-os/db/schema";
import {
  createDocumentUploadUrl,
  DocumentOperationError,
  deleteDocumentSignature,
  getContractSections,
  memberDocumentPage,
  renderDocumentContract,
  saveContractSections,
  signatureDownloadUrl,
  sourceDocumentDownloadUrl,
} from "@playa-os/portal-data/documents/admin";
import { ValidationError as DomainValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { EventRequiredError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  eventIdField,
  eventReadOnlyOrForbidden403,
  eventRequired409,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveMemberYearedEventScope,
  type YearedEventScope,
} from "../../lib/event-scope";
import { assertRowEventWritable } from "../../lib/event-writable";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, isAdminMember, requireMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Validation error" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Not found" },
  429: rateLimit429(errorSchema),
};
const section = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1),
  bodyHtml: z.string(),
  sortOrder: z.number().int().nonnegative(),
});
const identity = z.object({ id: z.string().uuid() });
const common = { tags: ["Documents"], security: [{ apiKey: [], memberToken: [] }] };
async function documentOperation<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof DocumentOperationError) {
      if (error.code === "not_found") throw new NotFoundError(error.message);
      throw new ValidationError(error.message);
    }
    // A domain refusal, such as a document with no event or year to render in: a 400 that keeps its
    // message, not a 500.
    if (error instanceof DomainValidationError) throw new ValidationError(error.message);
    throw error;
  }
}
/**
 * Refuse deleting a signature of an archived event (ADR-128/132). The signature's document decides,
 * and so does the signature's own event when it differs (a shared document signed per event). A
 * missing signature passes, so the delete still answers 404. A pre-check on `dbAdmin`.
 */
async function assertSignatureEventWritable(orgId: string, id: string): Promise<void> {
  const signature = await dbAdmin.query.documentSignatures.findFirst({
    where: and(eq(documentSignatures.id, id), eq(documentSignatures.orgId, orgId)),
    columns: { documentId: true, eventId: true },
  });
  if (!signature) return;
  const documentEventId = (await getDocumentById(signature.documentId, orgId))?.eventId ?? null;
  await assertRowEventWritable(dbAdmin, orgId, documentEventId);
  if (signature.eventId && signature.eventId !== documentEventId)
    await assertRowEventWritable(dbAdmin, orgId, signature.eventId);
}
export const documentManagementRouter = new OpenAPIHono();
documentManagementRouter.use("*", ...withApiKeyAndMember());

documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/documents/upload-url",
    summary: "Create a direct document upload URL",
    request: {
      body: {
        required: true,
        content: {
          "application/json": { schema: z.object({ fileName: z.string().min(1).max(255), contentType: z.string() }) },
        },
      },
    },
    responses: {
      200: {
        content: {
          "application/json": {
            schema: z.object({ uploadUrl: z.string(), path: z.string(), token: z.string(), key: z.string() }),
          },
        },
        description: "Upload descriptor",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:write");
    requireAdminMember(c);
    return c.json(await documentOperation(() => createDocumentUploadUrl(orgId, c.req.valid("json"))), 200);
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/documents/source-download-url",
    summary: "Download an accessible source document",
    request: {
      body: {
        required: true,
        content: {
          "application/json": { schema: z.object({ filePath: z.string().min(1), download: z.boolean().optional() }) },
        },
      },
    },
    responses: {
      200: { content: { "application/json": { schema: z.object({ url: z.string() }) } }, description: "Signed URL" },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const admin = isAdminMember(member);
    if (admin) requireAdminMember(c);
    return c.json(
      await documentOperation(() =>
        sourceDocumentDownloadUrl(
          admin
            ? { orgId, ...c.req.valid("json"), admin }
            : { orgId, ...c.req.valid("json"), admin, profileId: member.profileId },
        ),
      ),
      200,
    );
  },
);
for (const method of ["get", "put"] as const) {
  if (method === "get") {
    documentManagementRouter.openapi(
      createRoute({
        ...common,
        method,
        path: "/documents/{id}/sections",
        summary: "Get contract sections",
        request: { params: identity },
        responses: {
          200: { content: { "application/json": { schema: z.array(section) } }, description: "Sections" },
          ...errors,
        },
      }),
      async (c) => {
        const { orgId } = requireApiScope(c, "documents:read");
        requireAdminMember(c);
        return c.json(await documentOperation(() => getContractSections(orgId, c.req.valid("param").id)), 200);
      },
    );
  } else {
    documentManagementRouter.openapi(
      createRoute({
        ...common,
        method,
        path: "/documents/{id}/sections",
        summary: "Replace contract sections",
        request: {
          params: identity,
          body: {
            required: true,
            content: { "application/json": { schema: z.object({ sections: z.array(section).min(1).max(100) }) } },
          },
        },
        responses: {
          200: { content: { "application/json": { schema: z.array(section) } }, description: "Sections" },
          ...errors,
          403: eventReadOnlyOrForbidden403(errorSchema, "Forbidden"),
        },
      }),
      async (c) => {
        const { orgId } = requireApiScope(c, "documents:write");
        requireAdminMember(c);
        // An archived event's contract is read-only (ADR-128/132); a missing document still 404s below.
        const document = await getDocumentById(c.req.valid("param").id, orgId);
        if (document) await assertRowEventWritable(dbAdmin, orgId, document.eventId);
        return c.json(
          await documentOperation(() =>
            saveContractSections(orgId, c.req.valid("param").id, c.req.valid("json").sections),
          ),
          200,
        );
      },
    );
  }
}
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/documents/{id}/render",
    summary: "Render a camp contract",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ html: z.string() }) } },
        description: "Rendered contract",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    requireAdminMember(c);
    return c.json(await documentOperation(() => renderDocumentContract(orgId, c.req.valid("param").id)), 200);
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/documents/signatures/{id}/download-url",
    summary: "Download an own or admin-accessible signature",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ url: z.string(), fileName: z.string() }) } },
        description: "Signature URL",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const admin = isAdminMember(member);
    if (admin) requireAdminMember(c);
    return c.json(
      await documentOperation(() =>
        signatureDownloadUrl({ orgId, id: c.req.valid("param").id, profileId: member.profileId, admin }),
      ),
      200,
    );
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "delete",
    path: "/documents/signatures/{id}",
    summary: "Delete a signature and its stored artifacts",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.literal(true) }) } },
        description: "Deleted",
      },
      ...errors,
      403: eventReadOnlyOrForbidden403(errorSchema, "Forbidden"),
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:write");
    requireAdminMember(c);
    const { id } = c.req.valid("param");
    await assertSignatureEventWritable(orgId, id);
    return c.json(await documentOperation(() => deleteDocumentSignature(orgId, id)), 200);
  },
);

const memberDocumentFields = {
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  filePath: z.string().nullable(),
  externalUrl: z.string().nullable(),
};
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/documents/page",
    summary: "Member documents and own signatures",
    description:
      "Scope with `eventId` or `year` (ADR-132). An event lists its own documents plus the year's unscoped (legacy and shared) documents, never another event's; a year with no event lists that year's documents. With neither, the configured active camp year (400 when none). A member who is not an admin reads an explicit `eventId` only for a published event they participate in, otherwise 404; a year-only or default request for a member without such participation reads that year's documents, as before. A year matching several events fails with 409 EVENT_REQUIRED; for such a member it resolves against the events they take part in (one: that event; none: the year's documents; several: 409 listing only theirs). `pastYearGroups` lists resources from earlier years: annual ones, and those of published or archived events the member took part in, grouped by the event's year.",
    request: { query: z.object(eventScopeQuery) },
    responses: {
      200: {
        description: "Member document page",
        content: {
          "application/json": {
            schema: z.object({
              defaultLegalName: z.string(),
              documents: z.array(
                z.object({
                  ...memberDocumentFields,
                  documentType: z.string(),
                  deadline: z.string().nullable(),
                  htmlContent: z.string().nullable(),
                  signatureId: z.string().nullable(),
                  isSigned: z.boolean(),
                  signedAt: z.string().nullable(),
                }),
              ),
              pastYearGroups: z.array(
                z.object({
                  year: z.number(),
                  documents: z.array(
                    z.object({
                      ...memberDocumentFields,
                      htmlContent: z.string().nullable().openapi({
                        description:
                          "The rendered body of a content-only resource, shown read-only; null when the resource is a file or link.",
                      }),
                      eventId: eventIdField.openapi({
                        description:
                          "The past event this resource belongs to, or null for an annual resource. Group a year's resources by it when the year has more than one.",
                      }),
                      eventName: z.string().nullable().openapi({
                        description:
                          "That event's name, null for an annual resource. A label only: two events of a year may share a name, so group by `eventId`.",
                      }),
                    }),
                  ),
                }),
              ),
              eventId: eventIdField.openapi({
                description:
                  "The event this page resolved to, or null for the annual read. Send it with `documents.sign` so the signature lands in the scope the page offered.",
              }),
            }),
          },
        },
      },
      ...errors,
      409: eventRequired409,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const query = c.req.valid("query");
    // Draft events stay admin-only (an active admin, ADR-128); a member reads only a published event
    // they take part in.
    const readableEventIds = isActiveAdminMember(member)
      ? undefined
      : (await listMemberEvents(orgId, member.profileId)).map((event) => event.id);
    const scope = await resolveMemberPageScope(orgId, query, readableEventIds);
    let eventId = scope.kind === "event" ? scope.event.id : undefined;
    if (readableEventIds) {
      if (eventId && !readableEventIds.includes(eventId)) {
        if (query.eventId) throw new NotFoundError("Event", eventId);
        // A year-only or default request keeps the annual read for a member with no visible
        // participation yet (newly approved, not backfilled, or a draft event), as before ADR-132.
        // That read still hides documents of events the member does not take part in.
        eventId = undefined;
      }
    }
    const page = await documentOperation(() =>
      memberDocumentPage(orgId, member.profileId, scope.year, eventId, { readableEventIds }),
    );
    return c.json({ ...page, eventId: eventId ?? null }, 200);
  },
  rejectInvalidScopeParams,
);

/**
 * Scope for the member document page. A member who is not an admin and sends no `eventId` cannot
 * answer a 409 EVENT_REQUIRED for a year with several events when they take part in none of them:
 * every candidate would be 404 for them. So an ambiguous year resolves against the member's own
 * readable events: exactly one picks that event, none keeps the annual read (which still hides other
 * events' documents), several stays 409 with only the member's events as candidates.
 */
async function resolveMemberPageScope(
  orgId: string,
  query: { year?: number; eventId?: string },
  readableEventIds: string[] | undefined,
): Promise<YearedEventScope> {
  try {
    // Visibility first (ADR-128): a non-admin's draft eventId is 404 before the year is checked.
    return await resolveMemberYearedEventScope(orgId, query, readableEventIds === undefined);
  } catch (err) {
    if (!(err instanceof EventRequiredError) || !readableEventIds || query.eventId) throw err;
    const readable = err.candidates.filter((candidate) => readableEventIds.includes(candidate.id));
    if (readable.length > 1) throw new EventRequiredError(err.year, readable);
    const [only] = readable;
    if (!only) return { kind: "annual", year: err.year };
    const { id, name, slug, startDate } = only;
    return { kind: "event", event: { id, name, slug, startDate }, year: err.year };
  }
}
