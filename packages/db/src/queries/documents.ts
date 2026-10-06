import { and, count, desc, eq, inArray, isNotNull, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { bikeRentals, documentReminders, documentSignatures, documents, profiles } from "../schema/schema";

type DocumentFilters = {
  /** Filter to a single document type (waiver, policy, guide, announcement, …). */
  documentType?: string;
  /** Filter to a specific camp year. */
  year?: number;
};

/** Insert payload for a camp document created via the v1 API. */
export type CreateDocumentInput = {
  orgId: string;
  name: string;
  description?: string | null;
  documentType: string;
  content?: unknown;
  requiresEsignature?: boolean;
  year: number;
};

/** Partial update payload for a camp document. Only provided fields are written. */
export type UpdateDocumentInput = {
  name?: string;
  description?: string | null;
  documentType?: string;
  content?: unknown;
  requiresEsignature?: boolean;
};

/** List all documents for an org (admin scope), newest first. */
export async function listDocuments(orgId: string, filters: DocumentFilters = {}) {
  const conditions: SQL[] = [eq(documents.orgId, orgId)];

  if (filters.documentType !== undefined) conditions.push(eq(documents.documentType, filters.documentType));
  if (filters.year !== undefined) conditions.push(eq(documents.year, filters.year));

  return dbAdmin.query.documents.findMany({
    where: and(...conditions),
    orderBy: desc(documents.createdAt),
  });
}

/** Get a single document by ID, org-scoped. */
export async function getDocumentById(id: string, orgId: string) {
  return dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId)),
  });
}

/** Count member-linked signatures for documents in an org. */
export async function countDocumentSignatures(orgId: string, documentIds: string[]) {
  if (documentIds.length === 0) return [];
  return dbAdmin
    .select({ documentId: documentSignatures.documentId, count: count() })
    .from(documentSignatures)
    .where(
      and(
        eq(documentSignatures.orgId, orgId),
        isNotNull(documentSignatures.userId),
        inArray(documentSignatures.documentId, documentIds),
      ),
    )
    .groupBy(documentSignatures.documentId);
}

/** List member-linked signatures with org-scoped profile data for admin views. */
export async function listDocumentSignatures(
  orgId: string,
  options: { documentId?: string; limit: number; offset: number },
) {
  const conditions = [eq(documentSignatures.orgId, orgId), isNotNull(documentSignatures.userId)];
  if (options.documentId) conditions.push(eq(documentSignatures.documentId, options.documentId));

  return dbAdmin
    .select({
      id: documentSignatures.id,
      documentId: documentSignatures.documentId,
      signedAt: documentSignatures.signedAt,
      signedPdfPath: documentSignatures.signedPdfPath,
      signatureImagePath: documentSignatures.signatureImagePath,
      signerName: documentSignatures.signerName,
      profile: {
        id: profiles.id,
        firstName: profiles.firstName,
        lastName: profiles.lastName,
        email: profiles.email,
        playaName: profiles.playaName,
      },
    })
    .from(documentSignatures)
    .leftJoin(profiles, and(eq(profiles.id, documentSignatures.userId), eq(profiles.orgId, orgId)))
    .where(and(...conditions))
    .orderBy(desc(documentSignatures.signedAt), desc(documentSignatures.id))
    .limit(options.limit)
    .offset(options.offset);
}

/** Create a camp document. Returns the inserted row. */
export async function createDocument(input: CreateDocumentInput) {
  const [row] = await dbAdmin
    .insert(documents)
    .values({
      orgId: input.orgId,
      name: input.name,
      description: input.description ?? null,
      documentType: input.documentType,
      content: input.content ?? null,
      requiresEsignature: input.requiresEsignature ?? false,
      year: input.year,
    })
    .returning();

  if (!row) throw new Error("Failed to create document");
  return row;
}

/**
 * Update a camp document. Only fields present in `input` are written.
 * Returns the updated row, or null when no document matches in this org.
 */
export async function updateDocument(id: string, orgId: string, input: UpdateDocumentInput) {
  const set: Record<string, unknown> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.description !== undefined) set.description = input.description;
  if (input.documentType !== undefined) set.documentType = input.documentType;
  if (input.content !== undefined) set.content = input.content;
  if (input.requiresEsignature !== undefined) set.requiresEsignature = input.requiresEsignature;

  // No updatable fields → an empty SET would be invalid SQL. Return the
  // existing row unchanged (or null when none matches in this org).
  if (Object.keys(set).length === 0) {
    return getDocumentById(id, orgId).then((row) => row ?? null);
  }

  const [row] = await dbAdmin
    .update(documents)
    .set(set)
    .where(and(eq(documents.id, id), eq(documents.orgId, orgId)))
    .returning();

  return row ?? null;
}

/**
 * Delete a document and its dependent signature + reminder rows, org-scoped.
 * Returns true when a document was deleted, false when none matched.
 */
export async function deleteDocument(id: string, orgId: string): Promise<boolean> {
  return dbAdmin.transaction(async (tx) => {
    await tx
      .delete(documentSignatures)
      .where(and(eq(documentSignatures.documentId, id), eq(documentSignatures.orgId, orgId)));

    await tx
      .delete(documentReminders)
      .where(and(eq(documentReminders.documentId, id), eq(documentReminders.orgId, orgId)));

    // bike_rentals.waiver_document_id → documents has no ON DELETE CASCADE, so
    // clear any references before deleting to avoid an FK violation.
    await tx
      .update(bikeRentals)
      .set({ waiverDocumentId: null })
      .where(and(eq(bikeRentals.waiverDocumentId, id), eq(bikeRentals.orgId, orgId)));

    const deleted = await tx
      .delete(documents)
      .where(and(eq(documents.id, id), eq(documents.orgId, orgId)))
      .returning({ id: documents.id });

    return deleted.length > 0;
  });
}

/**
 * Mark a document as published (member-visible) by stamping published_at.
 * Returns the updated row, or null when no document matches in this org.
 */
export async function publishDocument(id: string, orgId: string) {
  const [row] = await dbAdmin
    .update(documents)
    .set({ publishedAt: sql`now()` })
    .where(and(eq(documents.id, id), eq(documents.orgId, orgId)))
    .returning();

  return row ?? null;
}

/** List member-visible (published) documents for an org, newest first. */
export async function listPublishedDocuments(orgId: string) {
  return dbAdmin.query.documents.findMany({
    where: and(eq(documents.orgId, orgId), isNotNull(documents.publishedAt)),
    orderBy: desc(documents.publishedAt),
  });
}

/** Get a single published (member-visible) document by ID, org-scoped. */
export async function getPublishedDocumentById(id: string, orgId: string) {
  return dbAdmin.query.documents.findFirst({
    where: and(eq(documents.id, id), eq(documents.orgId, orgId), isNotNull(documents.publishedAt)),
  });
}
