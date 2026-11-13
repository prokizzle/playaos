import { and, count, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { bikeRentals, documentReminders, documentSignatures, documents, profiles } from "../schema/schema";
import { excludeDraftEventRows } from "./annual-rows";
import { eventOrSharedYearRows } from "./event-scope-rows";

type DocumentFilters = {
  /** Filter to a single document type (waiver, policy, guide, announcement, …). */
  documentType?: string;
  /** Filter to a specific camp year. With `eventId`, the year whose unscoped documents the event also shows. */
  year?: number;
  /** Filter to one canonical event (ADR-132): its documents plus `year`'s unscoped ones. */
  eventId?: string;
  /**
   * Only the year-scoped rows (`event_id IS NULL`), the ADR-132 annual path. Ignored when
   * `eventId` is set. Without it a year filter also matches event rows that carry that year.
   */
  annualOnly?: boolean;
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
  /** Canonical event the document belongs to; null/absent keeps it an annual document. */
  eventId?: string | null;
  filePath?: string | null;
  externalUrl?: string | null;
  deadline?: string | null;
  isActive?: boolean;
};

/** Partial update payload for a camp document. Only provided fields are written. */
export type UpdateDocumentInput = {
  name?: string;
  description?: string | null;
  documentType?: string;
  content?: unknown;
  requiresEsignature?: boolean;
  filePath?: string | null;
  externalUrl?: string | null;
  deadline?: string | null;
  isActive?: boolean;
};

/** List all documents for an org (admin scope), newest first. */
export async function listDocuments(orgId: string, filters: DocumentFilters = {}) {
  const conditions: SQL[] = [eq(documents.orgId, orgId)];

  if (filters.documentType !== undefined) conditions.push(eq(documents.documentType, filters.documentType));
  if (filters.eventId !== undefined) conditions.push(eventOrSharedYearRows(documents, filters.eventId, filters.year));
  else {
    if (filters.year !== undefined) conditions.push(eq(documents.year, filters.year));
    if (filters.annualOnly) conditions.push(isNull(documents.eventId));
  }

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

/**
 * Create a camp document. Returns the inserted row. Pass a transaction as `executor` to insert inside
 * it, after the caller has checked the event (ADR-132).
 */
export async function createDocument(input: CreateDocumentInput, executor: Pick<Tx, "insert"> = dbAdmin) {
  const [row] = await executor
    .insert(documents)
    .values({
      orgId: input.orgId,
      name: input.name,
      description: input.description ?? null,
      documentType: input.documentType,
      content: input.content ?? null,
      requiresEsignature: input.requiresEsignature ?? false,
      year: input.year,
      eventId: input.eventId ?? null,
      filePath: input.filePath ?? null,
      externalUrl: input.externalUrl ?? null,
      deadline: input.deadline ?? null,
      isActive: input.isActive ?? true,
      publishedAt: input.isActive === true ? new Date().toISOString() : null,
      source: input.content ? "generated" : "uploaded",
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
  if (input.content !== undefined) {
    set.content = input.content;
    set.source = input.content ? "generated" : "uploaded";
  }
  if (input.requiresEsignature !== undefined) set.requiresEsignature = input.requiresEsignature;
  if (input.filePath !== undefined) set.filePath = input.filePath;
  if (input.externalUrl !== undefined) set.externalUrl = input.externalUrl;
  if (input.deadline !== undefined) set.deadline = input.deadline;
  if (input.isActive !== undefined) {
    set.isActive = input.isActive;
    set.publishedAt = input.isActive ? sql`coalesce(${documents.publishedAt}, now())` : null;
  }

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
    where: and(eq(documents.orgId, orgId), eq(documents.isActive, true), isNotNull(documents.publishedAt)),
    orderBy: desc(documents.publishedAt),
  });
}

/**
 * Get a single published (member-visible) document by ID, org-scoped. With `hideDraftEvents` a draft
 * event's document is not found, as an unknown id is: drafts are admin-only (ADR-128, playa-0i3qp.11.138).
 */
export async function getPublishedDocumentById(id: string, orgId: string, options: { hideDraftEvents?: boolean } = {}) {
  return dbAdmin.query.documents.findFirst({
    where: and(
      eq(documents.id, id),
      eq(documents.orgId, orgId),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      options.hideDraftEvents ? excludeDraftEventRows(documents, orgId) : undefined,
    ),
  });
}
