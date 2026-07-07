import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { documentReminders, documentSignatures, documents } from "../../../../../packages/db/src/schema/schema";
import { NotFoundError } from "../../lib/errors";
import { protectedProcedure, router } from "../trpc";

/**
 * Documents router — admin document management, member signing, and Google Drive.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/documents/actions.ts
 *   - src/app/(app)/(portal)/member/documents/actions.ts
 *   - src/app/(app)/(portal)/admin/drive/actions.ts
 */
export const documentsRouter = router({
  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/documents/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a new document with optional e-signature template. */
  createDocument: protectedProcedure
    .input(
      z.object({
        name: z.string(),
        description: z.string().optional(),
        documentType: z.string(),
        deadline: z.string().nullable().optional(),
        filePath: z.string().nullable().optional(),
        requiresEsignature: z.boolean().optional(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      const year = new Date().getFullYear();

      // TODO: When e-signature is required and a file path is provided,
      // auto-create a Documenso template. Requires Documenso + storage integration.
      let documensoTemplateId: string | null = null;
      if (input.requiresEsignature && input.filePath) {
        // Documenso template creation deferred to integration phase
        documensoTemplateId = null;
      }

      await ctx.dbAdmin.insert(documents).values({
        name: input.name,
        description: input.description || null,
        documentType: input.documentType,
        deadline: input.deadline || null,
        filePath: input.filePath || null,
        requiresEsignature: input.requiresEsignature || false,
        documensoTemplateId,
        year,
        orgId: ctx.orgId,
      });

      return { documensoTemplateId: documensoTemplateId ? Number(documensoTemplateId) : undefined };
    }),

  /** Toggle a document's active state. */
  toggleDocumentActive: protectedProcedure
    .input(z.object({ id: z.string(), isActive: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(documents)
        .set({ isActive: input.isActive })
        .where(and(eq(documents.id, input.id), eq(documents.orgId, ctx.orgId)));
    }),

  /** Get a presigned download URL for a document file. */
  getDocumentDownloadUrl: protectedProcedure.input(z.object({ filePath: z.string() })).query(async () => {
    // TODO: Requires S3/R2 storage integration — getPresignedDownloadUrl()
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires storage integration for presigned download URLs",
    });
  }),

  /** Delete a signature record. */
  deleteSignature: protectedProcedure.input(z.object({ signatureId: z.string() })).mutation(async ({ input, ctx }) => {
    await ctx.dbAdmin
      .delete(documentSignatures)
      .where(and(eq(documentSignatures.id, input.signatureId), eq(documentSignatures.orgId, ctx.orgId)));
  }),

  /** Delete a document and its associated resources (file, signatures, reminders, Documenso template). */
  deleteDocument: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ input, ctx }) => {
    // Get file path and Documenso template ID for cleanup
    const [_doc] = await ctx.dbAdmin
      .select({ filePath: documents.filePath, documensoTemplateId: documents.documensoTemplateId })
      .from(documents)
      .where(and(eq(documents.id, input.id), eq(documents.orgId, ctx.orgId)))
      .limit(1);

    // TODO: Delete from S3/R2 storage if doc?.filePath exists
    // TODO: Delete linked Documenso template if doc?.documensoTemplateId exists

    // Delete signatures
    await ctx.dbAdmin
      .delete(documentSignatures)
      .where(and(eq(documentSignatures.documentId, input.id), eq(documentSignatures.orgId, ctx.orgId)));

    // Delete reminders
    await ctx.dbAdmin
      .delete(documentReminders)
      .where(and(eq(documentReminders.documentId, input.id), eq(documentReminders.orgId, ctx.orgId)));

    // Delete document
    await ctx.dbAdmin.delete(documents).where(and(eq(documents.id, input.id), eq(documents.orgId, ctx.orgId)));
  }),

  /** Update a document's name and description. */
  updateDocument: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        name: z.string(),
        description: z.string().nullable(),
      }),
    )
    .mutation(async ({ input, ctx }) => {
      await ctx.dbAdmin
        .update(documents)
        .set({ name: input.name, description: input.description })
        .where(and(eq(documents.id, input.id), eq(documents.orgId, ctx.orgId)));
    }),

  /** Get a document by ID. */
  getDocumentById: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ input, ctx }) => {
    const [doc] = await ctx.dbAdmin
      .select()
      .from(documents)
      .where(and(eq(documents.id, input.id), eq(documents.orgId, ctx.orgId)))
      .limit(1);

    if (!doc) {
      throw new NotFoundError("Document", input.id);
    }

    return doc;
  }),

  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/member/documents/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a Documenso signing request for a document. */
  createSigningRequestForDocument: protectedProcedure.input(z.object({ documentId: z.string() })).mutation(async () => {
    // TODO: Requires Documenso integration — createSigningRequest()
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Documenso integration for signing requests",
    });
  }),

  /** Sign a document (record signature with IP audit). */
  signDocument: protectedProcedure.input(z.object({ documentId: z.string() })).mutation(async ({ input, ctx }) => {
    const userId = ctx.profileId;
    if (!userId) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Profile not found in context" });
    }

    // Check not already signed
    const [existing] = await ctx.dbAdmin
      .select({ id: documentSignatures.id })
      .from(documentSignatures)
      .where(
        and(
          eq(documentSignatures.documentId, input.documentId),
          eq(documentSignatures.userId, userId),
          eq(documentSignatures.orgId, ctx.orgId),
        ),
      )
      .limit(1);

    if (existing) {
      throw new TRPCError({ code: "CONFLICT", message: "Already signed" });
    }

    // Note: IP address is not available in the API context the same way as Next.js headers.
    // TODO: Pass IP from gateway/proxy layer when available.
    await ctx.dbAdmin.insert(documentSignatures).values({
      documentId: input.documentId,
      userId,
      ipAddress: "api-service",
      orgId: ctx.orgId,
    });
  }),

  /** Get download URL for a document file (member side). */
  getMemberDocumentDownloadUrl: protectedProcedure.input(z.object({ filePath: z.string() })).query(async () => {
    // TODO: Requires S3/R2 storage integration — getPresignedDownloadUrl()
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires storage integration for presigned download URLs",
    });
  }),

  // ---------------------------------------------------------------------------
  // From: src/app/(app)/(portal)/admin/drive/actions.ts
  // ---------------------------------------------------------------------------

  /** List Google Drive files in a folder. */
  listDriveFiles: protectedProcedure
    .input(
      z.object({
        folderId: z.string().optional(),
        searchQuery: z.string().optional(),
      }),
    )
    .query(async () => {
      // TODO: Requires Google Drive integration
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Google Drive integration",
      });
    }),

  /** Get a single Google Drive file by ID. */
  getDriveFile: protectedProcedure.input(z.object({ fileId: z.string() })).query(async () => {
    // TODO: Requires Google Drive integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Drive integration",
    });
  }),

  /** Get breadcrumb path for a Google Drive folder. */
  getDriveBreadcrumbs: protectedProcedure.input(z.object({ folderId: z.string() })).query(async () => {
    // TODO: Requires Google Drive integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Drive integration",
    });
  }),
});
