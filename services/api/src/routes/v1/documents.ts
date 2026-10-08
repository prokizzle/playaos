import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  countDocumentSignatures,
  createDocument,
  getDocumentById,
  getPublishedDocumentById,
  listDocumentSignatures,
  listDocuments,
  listPublishedDocuments,
  publishDocument,
  updateDocument,
} from "@playa-os/db";
import {
  DocumentOperationError,
  deleteDocumentWithStorage,
  validateDocumentFilePath,
} from "@playa-os/portal-data/documents/admin";
import { signContractDocument } from "@playa-os/portal-data/documents/contract-signing";
import { getMemberDocumentDownloadUrl, signMemberDocument } from "@playa-os/portal-data/documents/member-signing";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { decodeCursor, paginate, paginationQuery } from "../../lib/cursor";
import { ApiError, ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { documentManagementRouter } from "./documents-management";
import { rateLimit429 } from "./shared/rate-limit-response";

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
    filePath: z.string().nullable(),
    externalUrl: z.string().nullable(),
    deadline: z.string().nullable(),
    isActive: z.boolean().nullable(),
    requiresEsignature: z.boolean().nullable(),
    year: z.number().int(),
    publishedAt: z.string().nullable(),
    createdAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .openapi("Document");

const AdminDocumentSchema = DocumentSchema.extend({ signatureCount: z.number().int() }).openapi("AdminDocument");

const AdminDocumentSignaturesSchema = z
  .object({
    data: z.array(
      z.object({
        id: z.string(),
        documentId: z.string(),
        signedAt: z.string().nullable(),
        signedPdfPath: z.string().nullable(),
        signatureImagePath: z.string().nullable(),
        signerName: z.string().nullable(),
        profile: z
          .object({
            id: z.string(),
            firstName: z.string().nullable(),
            lastName: z.string().nullable(),
            email: z.string().nullable(),
            playaName: z.string().nullable(),
          })
          .nullable(),
      }),
    ),
    nextCursor: z.string().nullable(),
  })
  .openapi("AdminDocumentSignatures");

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("DocumentsError");

const SignDocumentBodySchema = z
  .object({
    strict: z.boolean().optional(),
    audit: z
      .object({
        ipAddress: z.string().max(128).nullable().optional(),
        userAgent: z.string().max(1000).nullable().optional(),
      })
      .optional(),
    signature: z
      .object({
        dataUrl: z.string().openapi({ description: "Base64 PNG data URL of the signature" }),
        type: z.enum(["checkbox", "drawn", "typed"]),
        signerName: z.string().optional(),
      })
      .optional(),
  })
  .openapi("SignDocumentBody");

const DocumentSignatureResponseSchema = z
  .object({ id: z.string(), signedAt: z.string().nullable(), signedPdfPath: z.string().nullable() })
  .openapi("DocumentSignatureResponse");

const DocumentDownloadUrlResponseSchema = z
  .object({ url: z.string(), signed: z.boolean() })
  .openapi("DocumentDownloadUrlResponse");

// Drizzle rows type content as JSONValue; the API contract narrows to unknown.
type DocumentRow = {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  documentType: string;
  content: unknown;
  filePath: string | null;
  externalUrl?: string | null;
  deadline: string | null;
  isActive: boolean | null;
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
    filePath: row.filePath,
    externalUrl: row.externalUrl ?? null,
    deadline: row.deadline,
    isActive: row.isActive,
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
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      type: DocumentTypeSchema.optional().openapi({ description: "Filter by document type" }),
      year: z.coerce.number().int().optional().openapi({ description: "Filter by camp year" }),
      activeYear: z.enum(["true", "false"]).optional(),
    }),
  },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(AdminDocumentSchema) } },
      description: "List of documents",
    },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    429: rateLimit429(ErrorSchema),
  },
});

const getAdminDocumentRoute = createRoute({
  method: "get",
  path: "/documents/{id}",
  tags: ["Documents"],
  summary: "Get a camp document",
  description: "Returns a single document, including unpublished documents. Requires an admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }) },
  responses: {
    200: { content: { "application/json": { schema: AdminDocumentSchema } }, description: "Camp document" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin access required" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: rateLimit429(ErrorSchema),
  },
});

const listAdminDocumentSignaturesRoute = createRoute({
  method: "get",
  path: "/documents/signatures",
  tags: ["Documents"],
  summary: "List document signatures",
  description: "Admin-only paginated member signature read. Requires documents:read and an admin member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      documentId: z.string().uuid().optional(),
      ...paginationQuery,
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: AdminDocumentSignaturesSchema } }, description: "Signatures" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Admin access required" },
    429: rateLimit429(ErrorSchema),
  },
});

const createDocumentRoute = createRoute({
  method: "post",
  path: "/documents",
  tags: ["Documents"],
  summary: "Create a camp document",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z.object({
            filePath: z.string().nullable().optional(),
            externalUrl: z
              .string()
              .url()
              .refine((url) => /^https?:\/\//.test(url), "Must be HTTP or HTTPS")
              .nullable()
              .optional(),
            deadline: z.string().date().nullable().optional(),
            isActive: z.boolean().optional(),
            title: z.string().min(1).openapi({ description: "Document title" }),
            type: DocumentTypeSchema.openapi({ description: "Document type" }),
            body: z.unknown().optional().openapi({ description: "Document body/content (stored as JSON)" }),
            description: z.string().nullable().optional().openapi({ description: "Short description" }),
            requiresSignature: z
              .boolean()
              .optional()
              .openapi({ description: "Whether members must e-sign this document" }),
            year: z.coerce
              .number()
              .int()
              .optional()
              .openapi({ description: "Camp year (defaults to active camp year)" }),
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
    429: rateLimit429(ErrorSchema),
  },
});

const updateDocumentRoute = createRoute({
  method: "patch",
  path: "/documents/{id}",
  tags: ["Documents"],
  summary: "Update a camp document",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
    body: {
      required: true,
      content: {
        "application/json": {
          schema: z
            .object({
              filePath: z.string().nullable().optional(),
              externalUrl: z
                .string()
                .url()
                .refine((url) => /^https?:\/\//.test(url), "Must be HTTP or HTTPS")
                .nullable()
                .optional(),
              deadline: z.string().date().nullable().optional(),
              isActive: z.boolean().optional(),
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
    429: rateLimit429(ErrorSchema),
  },
});

const deleteDocumentRoute = createRoute({
  method: "delete",
  path: "/documents/{id}",
  tags: ["Documents"],
  summary: "Delete a camp document",
  security: [{ apiKey: [], memberToken: [] }],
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
    429: rateLimit429(ErrorSchema),
  },
});

const publishDocumentRoute = createRoute({
  method: "post",
  path: "/documents/{id}/publish",
  tags: ["Documents"],
  summary: "Publish a document to members",
  description: "Stamps publishedAt so the document becomes visible to members.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
  },
  responses: {
    200: { content: { "application/json": { schema: DocumentSchema } }, description: "Published document" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: rateLimit429(ErrorSchema),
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
    429: rateLimit429(ErrorSchema),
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
    429: rateLimit429(ErrorSchema),
  },
});

const signMemberDocumentRoute = createRoute({
  method: "post",
  path: "/members/documents/{id}/sign",
  tags: ["Documents"],
  summary: "Sign a camp document",
  description:
    "Signs a document for the acting member and best-effort renders a signed PDF. Requires documents:write and a member token (PLA-1258).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }),
    body: { content: { "application/json": { schema: SignDocumentBodySchema } }, required: true },
  },
  responses: {
    200: { content: { "application/json": { schema: DocumentSignatureResponseSchema } }, description: "Signature" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Already signed" },
    429: rateLimit429(ErrorSchema),
  },
});

const memberDocumentDownloadUrlRoute = createRoute({
  method: "get",
  path: "/members/documents/{id}/download-url",
  tags: ["Documents"],
  summary: "Get a signed download URL for a document",
  description:
    "Returns a short-lived URL for the member's signed copy if present, otherwise the source file. Requires documents:read and a member token (PLA-1258).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid().openapi({ description: "Document ID (uuid)" }) }) },
  responses: {
    200: {
      content: { "application/json": { schema: DocumentDownloadUrlResponseSchema } },
      description: "Download URL",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "No downloadable file" },
    401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
    403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Document not found" },
    429: rateLimit429(ErrorSchema),
  },
});

export const documentsRouter = new OpenAPIHono();

// Org-level documents are camp-visible (ADR-086); the member signing + download
// routes additionally require a member token via `requireMember` (PLA-1258), so
// the router installs the member-aware middleware (PLA-1195).
documentsRouter.use("*", ...withApiKeyAndMember());

documentsRouter.route("/", documentManagementRouter);

documentsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  requireAdminMember(c);
  const { type, year, activeYear } = c.req.valid("query");
  if (activeYear === "true" && year !== undefined) throw new ValidationError("Use year or activeYear, not both");
  const resolvedYear = activeYear === "true" ? await getActiveCampYear(orgId) : year;
  const rows = await listDocuments(orgId, { documentType: type, year: resolvedYear });
  const counts = await countDocumentSignatures(
    orgId,
    rows.map((row) => row.id),
  );
  const countByDocumentId = new Map(counts.map((row) => [row.documentId, row.count]));
  return c.json(
    rows.map((row) => ({ ...serialize(row), signatureCount: countByDocumentId.get(row.id) ?? 0 })),
    200,
  );
});

documentsRouter.openapi(listAdminDocumentSignaturesRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  requireAdminMember(c);
  const { documentId, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const rows = await listDocumentSignatures(orgId, { documentId, limit: limit + 1, offset });
  const page = paginate(rows, limit, offset);
  return c.json({ data: page.data, nextCursor: page.nextCursor }, 200);
});

documentsRouter.openapi(getAdminDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const row = await getDocumentById(id, orgId);
  if (!row) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  const [countRow] = await countDocumentSignatures(orgId, [id]);
  return c.json({ ...serialize(row), signatureCount: countRow?.count ?? 0 }, 200);
});

documentsRouter.openapi(createDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  requireAdminMember(c);
  const { title, type, body, description, requiresSignature, year, filePath, externalUrl, deadline, isActive } =
    c.req.valid("json");
  try {
    validateDocumentFilePath(filePath, orgId);
  } catch (error) {
    if (error instanceof DocumentOperationError) throw new ValidationError(error.message);
    throw error;
  }
  if (filePath && externalUrl) throw new ValidationError("A document cannot have both a file and external URL");
  const row = await createDocument({
    orgId,
    name: title,
    documentType: type,
    content: body,
    description,
    requiresEsignature: requiresSignature,
    year: year ?? (await getActiveCampYear(orgId)),
    filePath,
    externalUrl,
    deadline,
    isActive,
  });
  return c.json(serialize(row), 201);
});

documentsRouter.openapi(updateDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const { title, type, body, description, requiresSignature, filePath, externalUrl, deadline, isActive } =
    c.req.valid("json");
  const current = await getDocumentById(id, orgId);
  if (!current) throw new NotFoundError("Document", id);
  if (filePath !== current.filePath) {
    try {
      validateDocumentFilePath(filePath, orgId);
    } catch (error) {
      if (error instanceof DocumentOperationError) throw new ValidationError(error.message);
      throw error;
    }
  }
  if (
    (filePath === undefined ? current.filePath : filePath) &&
    (externalUrl === undefined ? current.externalUrl : externalUrl)
  )
    throw new ValidationError("A document cannot have both a file and external URL");
  const row = await updateDocument(id, orgId, {
    name: title,
    documentType: type,
    content: body,
    description,
    requiresEsignature: requiresSignature,
    filePath,
    externalUrl,
    deadline,
    isActive,
  });
  if (!row) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json(serialize(row), 200);
});

documentsRouter.openapi(deleteDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  requireAdminMember(c);
  const { id } = c.req.valid("param");
  const deleted = await deleteDocumentWithStorage(orgId, id);
  if (!deleted) return c.json({ error: "Document not found", code: "NOT_FOUND" }, 404);
  return c.json({ id, deleted: true as const }, 200);
});

documentsRouter.openapi(publishDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  requireAdminMember(c);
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

documentsRouter.openapi(signMemberDocumentRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:write");
  const member = requireMember(c);
  const { id } = c.req.valid("param");
  const { signature, strict, audit } = c.req.valid("json");
  const ipAddress = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const result = strict
    ? await signContractDocument({
        orgId,
        profileId: member.profileId,
        documentId: id,
        signature,
        ipAddress: audit?.ipAddress ?? ipAddress,
        userAgent: audit?.userAgent ?? c.req.header("user-agent") ?? null,
      })
    : await signMemberDocument({
        orgId,
        profileId: member.profileId,
        email: member.email,
        documentId: id,
        ipAddress,
        signature,
      });
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Document", id);
    if (result.code === "conflict") throw new ConflictError("Document is already signed");
    if (result.code === "validation") throw new ValidationError(result.error);
    throw new ApiError(result.error, "UNKNOWN", 500);
  }
  return c.json(result.value, 200);
});

documentsRouter.openapi(memberDocumentDownloadUrlRoute, async (c) => {
  const { orgId } = requireApiScope(c, "documents:read");
  const member = requireMember(c);
  const { id } = c.req.valid("param");
  const result = await getMemberDocumentDownloadUrl({ orgId, profileId: member.profileId, documentId: id });
  if (!result.ok) {
    if (result.code === "not_found") throw new NotFoundError("Document", id);
    if (result.code === "validation") throw new ValidationError(result.error);
    throw new ApiError(result.error, "UNKNOWN", 500);
  }
  return c.json(result.value, 200);
});
