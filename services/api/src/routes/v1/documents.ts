import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createDocument,
  deleteDocument,
  getPublishedDocumentById,
  listDocuments,
  listPublishedDocuments,
  publishDocument,
  updateDocument,
} from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";

/** Document types accepted on create/update. Mirrors the documents_document_type_check constraint. */
const DocumentTypeSchema = z.enum([
  "required",
  "resource",
  "waiver",
  "culture_contract",
  "policy",
  "guide",
  "announcement",
]);

const DocumentSchema = z
  .object({
    id: z.string(),
    orgId: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    documentType: DocumentTypeSchema,
    content: z.unknown().nullable(),
    requiresEsignature: z.boolean().nullable(),
    year: z.number().int(),
    publishedAt: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .openapi("Document");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("DocumentsError");

// Drizzle rows type content as JSONValue; the API contract narrows to unknown.
type DocumentRow = {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  documentType: string;
  content: unknown;
  requiresEsignature: boolean | null;
  year: number;
  publishedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

function serialize(row: DocumentRow) {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    description: row.description,
    documentType: row.documentType as z.infer<typeof DocumentTypeSchema>,
    content: row.content,
    requiresEsignature: row.requiresEsignature,
    year: row.year,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const listRoute = createRoute({
  method: "get",
  path: "/documents",
  tags: ["Documents"],
  summary: "List camp documents",
  description: "List all camp documents (admin), optionally filtered by type or year.",
  security: [{ apiKey: [] }],
  request: {
    query: z.object({
      type: DocumentTypeSchema.optional().openapi({ description: "Filter by document type" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: z.array(DocumentSchema) } }, description: "List of documents" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const createDocumentRoute = createRoute({
  method: "post",
  path: "/documents",
  tags: ["Documents"],
  summary: "Create a camp document",
  security: [{ apiKey: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            title: z.string().min(1).openapi({ description: "Document title" }),
            type: DocumentTypeSchema.openapi({ description: "Document type" }),
            body: z.unknown().optional().openapi({ description: "Document body/content (stored as JSON)" }),
            description: z.string().nullable().optional().openapi({ description: "Short description" }),
            requiresSignature: z
              .boolean()
              .optional()
              .openapi({ description: "Whether members must e-sign this document" }),
            year: z.coerce.number().int().optional().openapi({ description: "Camp year (defaults to current year)" }),
          }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: DocumentSchema } }, description: "Created document" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const updateDocumentRoute = createRoute({
  method: "patch",
  path: "/documents/{id}",
  tags: ["Documents"],
  summary: "Update a camp document",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              title: z.string().min(1).optional().openapi({ description: "Document title" }),
              type: DocumentTypeSchema.optional().openapi({ description: "Document type" }),
              body: z.unknown().optional().openapi({ description: "Document body/content (stored as JSON)" }),
              description: z.string().nullable().optional().openapi({ description: "Short description" }),
              requiresSignature: z.boolean().optional().openapi({ description: "Whether members must e-sign" }),
            })
            .refine((b) => Object.values(b).some((v) => v !== undefined), {
              message: "At least one field must be provided",
            }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: DocumentSchema } }, description: "Updated document" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const deleteDocumentRoute = createRoute({
  method: "delete",
  path: "/documents/{id}",
  tags: ["Documents"],
  summary: "Delete a camp document",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.literal(true) }) } },
      description: "Document deleted",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const publishDocumentRoute = createRoute({
  method: "post",
  path: "/documents/{id}/publish",
  tags: ["Documents"],
  summary: "Publish a document to members",
  description: "Stamps publishedAt so the document becomes visible to members.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: DocumentSchema } }, description: "Published document" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const listMemberDocumentsRoute = createRoute({
  method: "get",
  path: "/members/documents",
  tags: ["Documents"],
  summary: "List member-visible documents",
  description: "Returns only published documents for the caller's org.",
  security: [{ apiKey: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(DocumentSchema) } },
      description: "List of published documents",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

const getMemberDocumentRoute = createRoute({
  method: "get",
  path: "/members/documents/{id}",
  tags: ["Documents"],
  summary: "Get a member-visible document",
  description: "Returns a single published document for the caller's org.",
  security: [{ apiKey: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: DocumentSchema } }, description: "Published document" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: { content: { "application/json": { schema: ErrorSchema } }, description: "Rate limit exceeded" },
  },
});

export const documentsRouter = new OpenAPIHono();

documentsRouter.use("*", ...withApiKey());

documentsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  const { type, year } = c.req.valid("query");
  const rows = await listDocuments(orgId, { documentType: type, year });
  return c.json(rows.map(serialize), 200);
});

documentsRouter.openapi(createDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  const { title, type, body, description, requiresSignature, year } = c.req.valid("json");
  const row = await createDocument({
    orgId,
    name: title,
    documentType: type,
    content: body,
    description,
    requiresEsignature: requiresSignature,
    year: year ?? new Date().getFullYear(),
  });
  return c.json(serialize(row), 201);
});

documentsRouter.openapi(updateDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  const { id } = c.req.valid("param");
  const { title, type, body, description, requiresSignature } = c.req.valid("json");
  const row = await updateDocument(id, orgId, {
    name: title,
    documentType: type,
    content: body,
    description,
    requiresEsignature: requiresSignature,
  });
  if (!row) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json(serialize(row), 200);
});

documentsRouter.openapi(deleteDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  const { id } = c.req.valid("param");
  const deleted = await deleteDocument(id, orgId);
  if (!deleted) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json({ id, deleted: true as const }, 200);
});

documentsRouter.openapi(publishDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  const { id } = c.req.valid("param");
  const row = await publishDocument(id, orgId);
  if (!row) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json(serialize(row), 200);
});

documentsRouter.openapi(listMemberDocumentsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  const rows = await listPublishedDocuments(orgId);
  return c.json(rows.map(serialize), 200);
});

documentsRouter.openapi(getMemberDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  const { id } = c.req.valid("param");
  const row = await getPublishedDocumentById(id, orgId);
  if (!row) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json(serialize(row), 200);
});
