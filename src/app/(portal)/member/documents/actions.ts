"use server";

import { headers } from "next/headers";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { createSigningRequest, getTemplateRecipientId } from "@/lib/documenso/actions";
import { createClient, createServiceClient } from "@/lib/supabase/server";

export async function createSigningRequestForDocument(
  documentId: string,
): Promise<{ token: string; documensoDocumentId: number; host: string }> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");

  // Get the document's Documenso template ID
  const serviceClient = createServiceClient();
  const { data: doc } = await serviceClient.from("documents").select("*").eq("id", documentId).single();

  if (!doc) throw new Error("Document not found");

  const documensoTemplateId = doc.documenso_template_id;
  if (!documensoTemplateId) throw new Error("Document does not have a Documenso template");

  // Get the member's profile for name/email
  const { data: profile } = await serviceClient.from("profiles").select("email, name").eq("id", user.id).single();

  if (!profile?.email) throw new Error("Profile not found");

  const recipientId = await getTemplateRecipientId(documensoTemplateId);

  track(user.id, EVENTS.SIGNING_REQUEST_CREATED, { documentId });
  return createSigningRequest(documensoTemplateId, recipientId, profile.email, profile.name || profile.email);
}

export async function signDocument(documentId: string) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  // Profile id = auth user id
  // Check not already signed
  const { data: existing } = await supabase
    .from("document_signatures")
    .select("id")
    .eq("document_id", documentId)
    .eq("user_id", user.id)
    .single();

  if (existing) return { error: "Already signed" };

  // Get IP address for audit
  const headersList = await headers();
  const ip = headersList.get("x-forwarded-for")?.split(",")[0] || "unknown";

  const { error } = await supabase.from("document_signatures").insert({
    document_id: documentId,
    user_id: user.id,
    ip_address: ip,
  });

  if (error) return { error: error.message };

  invalidate.memberDocuments();
  identifyFromDb(user.id);
  track(user.id, EVENTS.DOCUMENT_SIGNED, { documentId });
  return { success: true };
}

export async function getDocumentDownloadUrl(filePath: string) {
  const supabase = await createClient();

  const { data, error } = await supabase.storage.from("documents").createSignedUrl(filePath, 300); // 5 minute expiry for inline viewer

  if (error) return { error: error.message };
  return { url: data.signedUrl };
}
