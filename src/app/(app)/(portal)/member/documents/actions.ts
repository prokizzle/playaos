"use server";

import { headers } from "next/headers";

import { and, eq } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { documentSignatures } from "@/lib/drizzle/schema/schema";
import { ConflictError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { getSignedDownloadUrl, uploadFile } from "@/lib/storage/client";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { SignatureType } from "@/lib/waivers/types";

interface SignatureData {
  dataUrl: string;
  type: SignatureType;
  signerName: string;
}

export async function signDocument(documentId: string, signatureData?: SignatureData) {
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

      // Upload signature PNG to storage (consumer reads it from there)
      let signatureImagePath: string | undefined;
      if (signatureData?.dataUrl) {
        const base64Data = signatureData.dataUrl.replace(/^data:image\/\w+;base64,/, "");
        const signatureBuffer = Buffer.from(base64Data, "base64");
        signatureImagePath = `${orgId}/signatures/${profileId}/${documentId}.png`;
        await uploadFile("documents", signatureImagePath, signatureBuffer, "image/png");
      }

      // Insert signature row — signedPdfPath is null; consumer fills it in after PDF generation
      const [signatureRow] = await db
        .insert(documentSignatures)
        .values({
          documentId,
          userId: profileId,
          ipAddress: ip,
          orgId,
        })
        .returning({ id: documentSignatures.id });

      // Enqueue PDF generation for async processing
      if (signatureData?.dataUrl) {
        const supabase = createServerSupabaseClient();
        await supabase.rpc("pgmq_send", {
          queue_name: "playaos_document_signing_queue",
          message: {
            signatureId: signatureRow.id,
            documentId,
            profileId,
            orgId,
            signatureImagePath,
            signerName: signatureData.signerName,
            ipAddress: ip,
            signedAt: new Date().toISOString(),
          },
        });
      }

      invalidate.memberDocuments();
      identifyFromDb(profileId);
      track(profileId, EVENTS.DOCUMENT_SIGNED, { documentId });
    },
    { action: "signDocument" },
  );
}

export async function getDocumentDownloadUrl(filePath: string) {
  try {
    const url = await getSignedDownloadUrl("documents", filePath);
    return { url };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to generate download URL" };
  }
}
