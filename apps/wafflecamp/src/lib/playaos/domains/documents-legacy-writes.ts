import type { z } from "zod";

import { renderContractHtml } from "@/lib/documents/contract-template";
import {
  createDocumentsBucketSignedUrl,
  DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS,
} from "@/lib/documents/document-signed-url";
import { ActionError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { unwrap } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import {
  createContractSchema,
  createDocumentSchema,
  saveSectionsSchema,
  updateContractSchema,
  updateDocumentMetadataSchema,
  updateDocumentSchema,
} from "@/lib/playaos/domains/documents-inputs";
import { createServiceClient } from "@/lib/supabase/server";
import type { ContractSection } from "@/types/documents";

export async function createDocument(data: z.input<typeof createDocumentSchema>): Promise<void> {
  const parsed = createDocumentSchema.parse(data);
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  const { error } = await supabase.from("documents").insert({
    name: parsed.name,
    description: parsed.description || null,
    document_type: parsed.document_type,
    deadline: parsed.deadline || null,
    file_path: parsed.file_path || null,
    external_url: parsed.external_url || null,
    html_content: parsed.html_content || null,
    year,
  });

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function createContract(data: z.input<typeof createContractSchema>): Promise<void> {
  const parsed = createContractSchema.parse(data);
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  const { error } = await supabase.from("documents").insert({
    name: parsed.name,
    description: parsed.description || null,
    document_type: "required",
    deadline: parsed.deadline || null,
    html_content: parsed.html_content,
    year,
  });

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function updateContract(id: string, data: z.input<typeof updateContractSchema>): Promise<void> {
  const parsed = updateContractSchema.parse(data);
  const supabase = createServiceClient();

  const { data: existingDocument, error: existingDocumentError } = await supabase
    .from("documents")
    .select("id")
    .eq("id", id)
    .single();

  if (existingDocumentError) {
    if (existingDocumentError.code === "PGRST116") {
      throw new NotFoundError("Contract", id);
    }

    throw new ActionError(existingDocumentError.message, "DATABASE");
  }

  if (!existingDocument) {
    throw new NotFoundError("Contract", id);
  }

  const { error } = await supabase
    .from("documents")
    .update({
      name: parsed.name,
      description: parsed.description,
      html_content: parsed.html_content,
    })
    .eq("id", id);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function toggleDocumentActive(id: string, isActive: boolean): Promise<void> {
  const supabase = createServiceClient();

  const { error } = await supabase.from("documents").update({ is_active: isActive }).eq("id", id);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function getDocumentDownloadUrl(filePath: string): Promise<{ url: string }> {
  const supabase = createServiceClient();

  const { data, error } = await createDocumentsBucketSignedUrl(supabase, filePath);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  return { url: data.signedUrl };
}

export async function getSignatureDownloadUrl(signatureId: string): Promise<{ url: string; fileName: string }> {
  const supabase = createServiceClient();

  const signatureResult = await supabase
    .from("document_signatures")
    .select(
      `
        signed_pdf_path,
        signature_image_path,
        documents!document_id(name),
        profiles!user_id(name)
      `,
    )
    .eq("id", signatureId)
    .single();
  const signature = unwrap(signatureResult, "Document signature") as NonNullable<typeof signatureResult.data>;

  const documentName = (signature.documents as { name: string } | null)?.name ?? "Document";
  const memberName = (signature.profiles as { name: string | null } | null)?.name?.trim() ?? "Member";
  const base = sanitizeSignatureDownloadBase(`${documentName} - ${memberName}`);

  let bucket: "documents" | "signatures";
  let storagePath: string;
  let fileName: string;

  if (signature.signed_pdf_path) {
    bucket = getSignedPdfBucket(signature.signed_pdf_path);
    storagePath = signature.signed_pdf_path;
    fileName = `${base}.pdf`;
  } else if (signature.signature_image_path) {
    bucket = "signatures";
    storagePath = signature.signature_image_path;
    fileName = `${base}.png`;
  } else {
    throw new ValidationError("No downloadable file for this signature");
  }

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  return { url: data.signedUrl, fileName };
}

export async function deleteSignature(signatureId: string): Promise<void> {
  const supabase = createServiceClient();

  const { data: signature, error: signatureError } = await supabase
    .from("document_signatures")
    .select("signature_image_path, signed_pdf_path")
    .eq("id", signatureId)
    .single();

  if (signatureError) {
    if (signatureError.code === "PGRST116") {
      throw new NotFoundError("Document signature");
    }
    throw new ActionError(signatureError.message, "DATABASE");
  }

  await removeFromBucket(supabase, "signatures", [signature.signature_image_path]);
  await removeSignedPdfPaths(supabase, [signature.signed_pdf_path]);

  const { error } = await supabase.from("document_signatures").delete().eq("id", signatureId);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function deleteDocument(id: string): Promise<void> {
  const supabase = createServiceClient();

  const { data: doc, error: docError } = await supabase.from("documents").select("file_path").eq("id", id).single();

  if (docError) {
    if (docError.code === "PGRST116") {
      throw new NotFoundError("Document", id);
    }

    throw new ActionError(docError.message, "DATABASE");
  }

  if (!doc) {
    throw new NotFoundError("Document", id);
  }

  await removeFromBucket(supabase, "documents", [doc.file_path]);

  // Load signature paths before deleting rows so we can clean up storage
  const { data: sigs, error: signaturesError } = await supabase
    .from("document_signatures")
    .select("signature_image_path, signed_pdf_path")
    .eq("document_id", id);

  if (signaturesError) {
    throw new ActionError(signaturesError.message, "DATABASE");
  }

  if (sigs) {
    const signaturePaths: string[] = [];
    const signedPdfPaths: string[] = [];
    for (const sig of sigs) {
      if (sig.signature_image_path) signaturePaths.push(sig.signature_image_path);
      if (sig.signed_pdf_path) signedPdfPaths.push(sig.signed_pdf_path);
    }
    await removeFromBucket(supabase, "signatures", signaturePaths);
    await removeSignedPdfPaths(supabase, signedPdfPaths);
  }

  const { error: sigDeleteError } = await supabase.from("document_signatures").delete().eq("document_id", id);
  if (sigDeleteError) {
    throw new ActionError(sigDeleteError.message, "DATABASE");
  }

  const { error: reminderDeleteError } = await supabase.from("document_reminders").delete().eq("document_id", id);
  if (reminderDeleteError) {
    throw new ActionError(reminderDeleteError.message, "DATABASE");
  }

  const { error } = await supabase.from("documents").delete().eq("id", id);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function updateDocument(id: string, data: z.input<typeof updateDocumentSchema>): Promise<void> {
  const parsed = updateDocumentSchema.parse(data);
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("documents")
    .update({ name: parsed.name, description: parsed.description })
    .eq("id", id);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function updateDocumentMetadata(
  id: string,
  data: z.input<typeof updateDocumentMetadataSchema>,
): Promise<void> {
  const parsed = updateDocumentMetadataSchema.parse(data);
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("documents")
    .update({
      name: parsed.name,
      description: parsed.description,
      document_type: parsed.document_type,
      deadline: parsed.deadline,
      is_active: parsed.is_active,
    })
    .eq("id", id);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }
}

export async function getDocumentSections(documentId: string): Promise<ContractSection[]> {
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("contract_sections")
    .select("id, title, body_html, sort_order")
    .eq("document_id", documentId)
    .order("sort_order");

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    bodyHtml: row.body_html,
    sortOrder: row.sort_order,
  }));
}

export async function saveDocumentSections(
  documentId: string,
  sections: z.input<typeof saveSectionsSchema>,
): Promise<void> {
  const parsed = saveSectionsSchema.parse(sections);
  const supabase = createServiceClient();

  const { data: existingDoc, error: docError } = await supabase
    .from("documents")
    .select("id")
    .eq("id", documentId)
    .single();

  if (docError) {
    if (docError.code === "PGRST116") {
      throw new NotFoundError("Document", documentId);
    }
    throw new ActionError(docError.message, "DATABASE");
  }

  if (!existingDoc) {
    throw new NotFoundError("Document", documentId);
  }

  const { data: existingRows, error: fetchError } = await supabase
    .from("contract_sections")
    .select("id")
    .eq("document_id", documentId);

  if (fetchError) {
    throw new ActionError(fetchError.message, "DATABASE");
  }

  const existingIds = new Set((existingRows ?? []).map((r) => r.id));
  const incomingIds = new Set(parsed.flatMap((s) => (s.id ? [s.id] : [])));
  const idsToDelete = [...existingIds].filter((id) => !incomingIds.has(id));

  if (idsToDelete.length > 0) {
    const { error: deleteError } = await supabase.from("contract_sections").delete().in("id", idsToDelete);

    if (deleteError) {
      throw new ActionError(deleteError.message, "DATABASE");
    }
  }

  const toUpsert = parsed
    .filter((s) => s.id && existingIds.has(s.id))
    .map((s) => ({
      id: s.id as string,
      document_id: documentId,
      title: s.title,
      body_html: s.bodyHtml,
      sort_order: s.sortOrder,
    }));

  const toInsert = parsed
    .filter((s) => !s.id || !existingIds.has(s.id))
    .map((s) => ({
      document_id: documentId,
      title: s.title,
      body_html: s.bodyHtml,
      sort_order: s.sortOrder,
    }));

  if (toUpsert.length > 0) {
    const { error: upsertError } = await supabase.from("contract_sections").upsert(toUpsert, { onConflict: "id" });

    if (upsertError) {
      throw new ActionError(upsertError.message, "DATABASE");
    }
  }

  if (toInsert.length > 0) {
    const { error: insertError } = await supabase.from("contract_sections").insert(toInsert);

    if (insertError) {
      throw new ActionError(insertError.message, "DATABASE");
    }
  }
}

export async function getRenderedContract(documentId: string): Promise<{ html: string }> {
  const supabase = createServiceClient();

  const { data: doc, error: docError } = await supabase.from("documents").select("name").eq("id", documentId).single();

  if (docError) {
    if (docError.code === "PGRST116") {
      throw new NotFoundError("Document", documentId);
    }
    throw new ActionError(docError.message, "DATABASE");
  }

  if (!doc) {
    throw new NotFoundError("Document", documentId);
  }

  const { data: sectionRows, error: sectionsError } = await supabase
    .from("contract_sections")
    .select("id, title, body_html, sort_order")
    .eq("document_id", documentId)
    .order("sort_order");

  if (sectionsError) {
    throw new ActionError(sectionsError.message, "DATABASE");
  }

  const { data: config, error: configError } = await supabase
    .from("app_config")
    .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
    .eq("id", "default")
    .single();

  if (configError) {
    throw new ActionError(configError.message, "DATABASE");
  }

  const sections: ContractSection[] = (sectionRows ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    bodyHtml: row.body_html,
    sortOrder: row.sort_order,
  }));

  const html = renderContractHtml({
    template: {
      campName: config?.camp_name ?? "",
      legalEntity: config?.legal_entity ?? "",
      logoUrl: config?.logo_path ?? null,
      addressLines: config?.address_lines ?? [],
      footerText: config?.contract_footer_text ?? null,
    },
    documentName: doc.name,
    sections,
  });

  return { html };
}
function sanitizeSignatureDownloadBase(name: string): string {
  return (
    name
      .replace(/[/\\?%*:|"<>]/g, "-")
      .replace(/\s+/g, " ")
      .trim() || "signed-document"
  );
}

function getSignedPdfBucket(path: string): "documents" | "signatures" {
  return path.startsWith("signed/") ? "documents" : "signatures";
}

async function removeSignedPdfPaths(
  supabase: ReturnType<typeof createServiceClient>,
  rawPaths: Array<string | null | undefined>,
) {
  const documentPaths: string[] = [];
  const signaturePaths: string[] = [];

  for (const path of rawPaths) {
    if (typeof path !== "string" || path.length === 0) {
      continue;
    }

    if (getSignedPdfBucket(path) === "documents") {
      documentPaths.push(path);
    } else {
      signaturePaths.push(path);
    }
  }

  await removeFromBucket(supabase, "documents", documentPaths);
  await removeFromBucket(supabase, "signatures", signaturePaths);
}

async function removeFromBucket(
  supabase: ReturnType<typeof createServiceClient>,
  bucket: "documents" | "signatures",
  rawPaths: Array<string | null | undefined>,
) {
  const paths = rawPaths.filter((path): path is string => typeof path === "string" && path.length > 0);

  if (paths.length === 0) {
    return;
  }

  const { error } = await supabase.storage.from(bucket).remove(paths);

  if (error) {
    logError(error, {
      action: "admin/documents.removeFromBucket",
      extra: { bucket, paths },
    });
    throw new ActionError(`Failed to remove files from ${bucket} storage`, "DATABASE");
  }
}
