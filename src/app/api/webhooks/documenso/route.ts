import { type NextRequest, NextResponse } from "next/server";

import { and, eq } from "drizzle-orm";

import { identifyFromDb } from "@/lib/analytics";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { documentSignatures, documents, profiles, webhookLogs } from "@/lib/drizzle/schema/schema";
import { logError } from "@/lib/errors/logger";

import { timingSafeEqual } from "node:crypto";

interface DocumensoWebhookPayload {
  event: string;
  payload: {
    id: number;
    templateId: number | null;
    externalId: string | null;
    status: string;
    title: string;
    completedAt: string | null;
    recipients: Array<{
      id: number;
      email: string;
      name: string;
      signingStatus: string;
      signedAt: string | null;
      token: string;
    }>;
  };
}

function verifyDocumensoSecret(request: NextRequest, secret: string): boolean {
  const headerSecret = request.headers.get("x-documenso-secret");
  if (!headerSecret) return false;

  try {
    return timingSafeEqual(Buffer.from(headerSecret), Buffer.from(secret));
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.DOCUMENSO_WEBHOOK_SECRET;
  if (!secret) {
    logError("DOCUMENSO_WEBHOOK_SECRET not configured", { action: "webhook:documenso" });
    return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  }

  if (!verifyDocumensoSecret(request, secret)) {
    return NextResponse.json({ error: "Invalid secret" }, { status: 401 });
  }

  const orgId = await getDefaultOrgId();
  let webhookLogId: string | null = null;
  let body: DocumensoWebhookPayload;

  try {
    body = await request.json();

    const [webhookLog] = await db
      .insert(webhookLogs)
      .values({
        provider: "documenso",
        eventType: body.event || "unknown",
        payload: body,
        processingStatus: "pending",
        orgId,
      })
      .returning({ id: webhookLogs.id });
    webhookLogId = webhookLog?.id || null;
  } catch (e) {
    logError(e, { action: "webhook:documenso" });
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    if (body.event !== "DOCUMENT_COMPLETED") {
      if (webhookLogId) {
        await db
          .update(webhookLogs)
          .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
          .where(eq(webhookLogs.id, webhookLogId));
      }
      return NextResponse.json({ received: true, processed: false });
    }

    const { payload } = body;

    for (const recipient of payload.recipients) {
      if (recipient.signingStatus !== "SIGNED") continue;

      // Look up member by email
      const profile = await db.query.profiles.findFirst({
        columns: { id: true },
        where: and(eq(profiles.email, recipient.email), eq(profiles.orgId, orgId)),
      });

      if (!profile) continue;

      // Find the waffles-admin document linked to this Documenso template
      const doc = await db.query.documents.findFirst({
        columns: { id: true },
        where: and(eq(documents.documensoTemplateId, String(payload.templateId)), eq(documents.orgId, orgId)),
      });

      if (!doc) continue;

      // Upsert signature
      try {
        await db
          .insert(documentSignatures)
          .values({
            documentId: doc.id,
            userId: profile.id,
            signedAt: recipient.signedAt || new Date().toISOString(),
            documensoDocumentId: String(payload.id),
            orgId,
          })
          .onConflictDoUpdate({
            target: [documentSignatures.documentId, documentSignatures.userId],
            set: {
              signedAt: recipient.signedAt || new Date().toISOString(),
              documensoDocumentId: String(payload.id),
            },
          });

        identifyFromDb(profile.id);
      } catch (sigError) {
        logError(sigError, {
          action: "webhook:documenso",
          extra: { documentId: doc.id, userId: profile.id },
        });
      }
    }

    invalidate.memberDocuments();
    invalidate.adminDocuments();

    if (webhookLogId) {
      await db
        .update(webhookLogs)
        .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
        .where(eq(webhookLogs.id, webhookLogId));
    }

    return NextResponse.json({ received: true, processed: true });
  } catch (error) {
    if (webhookLogId) {
      await db
        .update(webhookLogs)
        .set({
          processingStatus: "failed",
          errorMessage: error instanceof Error ? error.message : "Unknown error",
          processedAt: new Date().toISOString(),
        })
        .where(eq(webhookLogs.id, webhookLogId));
    }
    logError(error, { action: "webhook:documenso" });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
