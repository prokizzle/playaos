"use server";

import { headers } from "next/headers";

import { and, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { createSigningRequest, getTemplateRecipientId } from "@/lib/documenso/actions";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents, profiles } from "@/lib/drizzle/schema/schema";
import { ConflictError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { getPresignedDownloadUrl } from "@/lib/storage/client";

export async function createSigningRequestForDocument(
  documentId: string,
): Promise<{ token: string; documensoDocumentId: number; host: string }> {
  const { orgId, profileId } = await requireOrgContext();

  // Get the document's Documenso template ID
  const doc = await db.query.documents.findFirst({
    where: and(eq(documents.id, documentId), eq(documents.orgId, orgId)),
  });

  if (!doc) throw new Error("Document not found");

  const documensoTemplateId = doc.documensoTemplateId;
  if (!documensoTemplateId) throw new Error("Document does not have a Documenso template");

  // Get the member's profile for name/email
  const profile = await db.query.profiles.findFirst({
    where: eq(profiles.id, profileId),
    columns: { email: true, name: true },
  });

  if (!profile?.email) throw new Error("Profile not found");

  const recipientId = await getTemplateRecipientId(documensoTemplateId);

  track(profileId, EVENTS.SIGNING_REQUEST_CREATED, { documentId });
  return createSigningRequest(documensoTemplateId, recipientId, profile.email, profile.name || profile.email);
}

export async function signDocument(documentId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();

      // Check not already signed
      const existing = await db.query.documentSignatures.findFirst({
        where: and(
          eq(documentSignatures.documentId, documentId),
          eq(documentSignatures.userId, profileId),
          eq(documentSignatures.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existing) throw new ConflictError("Already signed");

      // Get IP address for audit
      const headersList = await headers();
      const ip = headersList.get("x-forwarded-for")?.split(",")[0] || "unknown";

      await db.insert(documentSignatures).values({
        documentId,
        userId: profileId,
        ipAddress: ip,
        orgId,
      });

      invalidate.memberDocuments();
      identifyFromDb(profileId);
      track(profileId, EVENTS.DOCUMENT_SIGNED, { documentId });
    },
    { action: "signDocument" },
  );
}

export async function getDocumentDownloadUrl(filePath: string) {
  const bucket = process.env.R2_BUCKET_DOCUMENTS ?? "";

  try {
    const url = await getPresignedDownloadUrl(bucket, filePath);
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}
