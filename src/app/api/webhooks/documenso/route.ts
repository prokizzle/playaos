import { type NextRequest, NextResponse } from "next/server";

import { identifyFromDb } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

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

  const supabase = createServiceClient();

  let webhookLogId: string | null = null;
  let body: DocumensoWebhookPayload;

  try {
    body = await request.json();

    const { data: webhookLog } = await supabase
      .from("webhook_logs")
      .insert({
        provider: "documenso",
        event_type: body.event || "unknown",
        payload: body as unknown as Json,
        processing_status: "pending",
      })
      .select("id")
      .single();
    webhookLogId = webhookLog?.id || null;
  } catch (e) {
    logError(e, { action: "webhook:documenso" });
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  try {
    if (body.event !== "DOCUMENT_COMPLETED") {
      if (webhookLogId) {
        await supabase
          .from("webhook_logs")
          .update({ processing_status: "processed", processed_at: new Date().toISOString() })
          .eq("id", webhookLogId);
      }
      return NextResponse.json({ received: true, processed: false });
    }

    const { payload } = body;

    for (const recipient of payload.recipients) {
      if (recipient.signingStatus !== "SIGNED") continue;

      // Look up member by email
      const { data: profile } = await supabase.from("profiles").select("id").eq("email", recipient.email).single();

      if (!profile) continue;

      // Find the waffles-admin document linked to this Documenso template
      const { data: doc } = await supabase
        .from("documents")
        .select("id")
        .eq("documenso_template_id", String(payload.templateId))
        .single();

      if (!doc) continue;

      const { error: sigError } = await supabase.from("document_signatures").upsert(
        {
          document_id: doc.id,
          user_id: profile.id,
          signed_at: recipient.signedAt || new Date().toISOString(),
          documenso_document_id: String(payload.id),
        },
        { onConflict: "document_id,user_id" },
      );

      if (sigError) {
        logError(sigError, {
          action: "webhook:documenso",
          extra: { documentId: doc.id, userId: profile.id },
        });
      } else {
        identifyFromDb(profile.id);
      }
    }

    invalidate.memberDocuments();
    invalidate.adminDocuments();

    if (webhookLogId) {
      await supabase
        .from("webhook_logs")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", webhookLogId);
    }

    return NextResponse.json({ received: true, processed: true });
  } catch (error) {
    if (webhookLogId) {
      await supabase
        .from("webhook_logs")
        .update({
          processing_status: "failed",
          error_message: error instanceof Error ? error.message : "Unknown error",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookLogId);
    }
    logError(error, { action: "webhook:documenso" });
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
