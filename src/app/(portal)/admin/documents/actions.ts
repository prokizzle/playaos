"use server";

import { invalidate } from "@/lib/cache";
import { createDocumensoTemplate, deleteDocumensoTemplate } from "@/lib/documenso/actions";
import { createServiceClient } from "@/lib/supabase/server";

interface CreateDocumentData {
  name: string;
  description?: string;
  document_type: string;
  deadline?: string | null;
  file_path?: string | null;
  requires_esignature?: boolean;
}

export async function createDocument(data: CreateDocumentData) {
  const supabase = createServiceClient();
  const year = new Date().getFullYear();

  let documensoTemplateId: string | null = null;

  // Auto-create Documenso template when e-signature is required and a PDF is uploaded
  if (data.requires_esignature && data.file_path) {
    const { data: fileData, error: downloadError } = await supabase.storage.from("documents").download(data.file_path);

    if (downloadError || !fileData) {
      return { error: "Failed to download file for e-signature template creation" };
    }

    try {
      const fileBuffer = await fileData.arrayBuffer();
      const fileName = data.file_path.split("/").pop() || "document.pdf";
      const result = await createDocumensoTemplate(data.name, fileBuffer, fileName);
      documensoTemplateId = String(result.templateId);
    } catch (e) {
      return {
        error: `Failed to create e-signature template: ${e instanceof Error ? e.message : "Unknown error"}`,
      };
    }
  }

  const { error } = await supabase.from("documents").insert({
    name: data.name,
    description: data.description || null,
    document_type: data.document_type,
    deadline: data.deadline || null,
    file_path: data.file_path || null,
    requires_esignature: data.requires_esignature || false,
    documenso_template_id: documensoTemplateId,
    year,
  });

  if (error) return { error: error.message };

  invalidate.adminDocuments();
  return {
    success: true,
    documensoTemplateId: documensoTemplateId ? Number(documensoTemplateId) : undefined,
  };
}

export async function toggleDocumentActive(id: string, isActive: boolean) {
  const supabase = createServiceClient();

  const { error } = await supabase.from("documents").update({ is_active: isActive }).eq("id", id);

  if (error) return { error: error.message };

  invalidate.adminDocuments();
  return { success: true };
}

export async function getDocumentDownloadUrl(filePath: string) {
  const supabase = createServiceClient();

  const { data, error } = await supabase.storage.from("documents").createSignedUrl(filePath, 300); // 5 minute expiry for inline viewer

  if (error) return { error: error.message };
  return { url: data.signedUrl };
}

export async function deleteSignature(signatureId: string) {
  const supabase = createServiceClient();

  const { error } = await supabase.from("document_signatures").delete().eq("id", signatureId);

  if (error) return { error: error.message };

  invalidate.adminDocuments();
  invalidate.memberDocuments();
  return { success: true };
}

export async function deleteDocument(id: string) {
  const supabase = createServiceClient();

  // Get file path and Documenso template ID
  const { data: doc } = await supabase
    .from("documents")
    .select("file_path, documenso_template_id")
    .eq("id", id)
    .single();

  // Delete from storage if exists
  if (doc?.file_path) {
    await supabase.storage.from("documents").remove([doc.file_path]);
  }

  // Delete linked Documenso template if exists
  if (doc?.documenso_template_id) {
    try {
      await deleteDocumensoTemplate(doc.documenso_template_id);
    } catch {
      // Non-blocking — template may already be deleted in Documenso
    }
  }

  // Delete signatures
  await supabase.from("document_signatures").delete().eq("document_id", id);

  // Delete reminders
  await supabase.from("document_reminders").delete().eq("document_id", id);

  // Delete document
  const { error } = await supabase.from("documents").delete().eq("id", id);

  if (error) return { error: error.message };

  invalidate.adminDocuments();
  return { success: true };
}

export async function updateDocument(id: string, data: { name: string; description: string | null }) {
  const supabase = createServiceClient();

  const { error } = await supabase
    .from("documents")
    .update({ name: data.name, description: data.description })
    .eq("id", id);

  if (error) return { error: error.message };

  invalidate.adminDocuments();
  return { success: true };
}

export async function getDocumentById(id: string) {
  const supabase = createServiceClient();

  const { data, error } = await supabase.from("documents").select("*").eq("id", id).single();

  if (error) return { error: error.message };
  return { document: data };
}
