import { identifyFromDb } from "@/lib/analytics";
import { hasHtmlContent } from "@/lib/documents/contract-html";
import { renderContractHtml } from "@/lib/documents/contract-template";
import {
  createDocumentsBucketSignedUrl,
  DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS,
} from "@/lib/documents/document-signed-url";
import { loadContractSectionsForDocuments } from "@/lib/documents/section-loader";
import { saveDocumentSignature } from "@/lib/documents/signatures";
import { ActionError } from "@/lib/errors/errors";
import { getProfileById } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

export async function sign(
  documentId: string,
  signatureDataUrl: string,
  legalName: string,
  memberId: string,
  audit: { ipAddress: string; userAgent: string },
): Promise<string> {
  const supabase = await createClient();
  const signatureId = await saveDocumentSignature({
    dbClient: supabase,
    storageClient: supabase,
    documentId,
    userId: memberId,
    signatureDataUrl,
    legalName,
    ipAddress: audit.ipAddress,
    userAgent: audit.userAgent,
  });

  identifyFromDb(memberId);
  return signatureId;
}

export async function sourceDownloadUrl(filePath: string, options?: { download?: boolean }): Promise<{ url: string }> {
  const supabase = await createClient();
  const { data, error } = await createDocumentsBucketSignedUrl(supabase, filePath, options);
  if (error) throw new ActionError(error.message, "DATABASE");
  return { url: data.signedUrl };
}

export async function signedCopyUrl(signatureId: string, memberId: string): Promise<{ url: string }> {
  const supabase = await createClient();

  const { data: sig, error: sigError } = await supabase
    .from("document_signatures")
    .select("signed_pdf_path, signature_image_path, user_id")
    .eq("id", signatureId)
    .maybeSingle();

  if (sigError) {
    throw new ActionError(sigError.message, "DATABASE");
  }

  if (!sig) {
    throw new ActionError("Signature not found", "NOT_FOUND");
  }

  if (sig.user_id !== memberId) {
    throw new ActionError("Access denied", "FORBIDDEN");
  }

  const storagePath = sig.signed_pdf_path || sig.signature_image_path;
  if (!storagePath) {
    throw new ActionError("No signed document available", "NOT_FOUND");
  }

  const bucket = sig.signed_pdf_path?.startsWith("signed/") ? "documents" : "signatures";
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, DOCUMENT_STORAGE_SIGNED_URL_TTL_SECONDS);

  if (error) {
    throw new ActionError(error.message, "DATABASE");
  }

  return { url: data.signedUrl };
}

export async function getMemberPage(year: number, memberId: string) {
  const supabase = await createClient();
  const { data: profile } = await getProfileById(supabase, memberId, "first_name, last_name");

  const defaultLegalName = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");

  const { data: documents } = await supabase
    .from("documents")
    .select(`
      *,
      document_signatures!left(*)
    `)
    .eq("year", year)
    .eq("is_active", true)
    .order("document_type", { ascending: false });

  const { sectionsByDoc, template } = await loadContractSectionsForDocuments(supabase, documents ?? [], {
    userId: memberId,
    actionPrefix: "MemberDocumentsPage",
  });

  const transformedDocuments =
    documents?.map((d) => {
      const signature = d.document_signatures?.find((s) => s.user_id === memberId);
      const sections = sectionsByDoc.get(d.id);
      const renderedHtml =
        !hasHtmlContent(d) && sections && sections.length > 0
          ? renderContractHtml({
              template,
              documentName: d.name,
              sections: sections.map((s, i) => ({ id: `${d.id}-${i}`, ...s })),
            })
          : d.html_content;

      return {
        id: d.id,
        name: d.name,
        description: d.description,
        document_type: d.document_type,
        deadline: d.deadline,
        file_path: d.file_path,
        external_url: d.external_url || null,
        html_content: renderedHtml || null,
        signature_id: signature?.id || null,
        is_signed: !!signature,
        signed_at: signature?.signed_at || null,
      };
    }) || [];

  const requiredDocuments = transformedDocuments.filter((d) => d.document_type === "required");
  const resourceDocuments = transformedDocuments.filter((d) => d.document_type === "resource");

  const { data: pastDocs } = await supabase
    .from("documents")
    .select("id, name, description, file_path, external_url, html_content, year")
    .eq("document_type", "resource")
    .eq("is_active", true)
    .lt("year", year)
    .order("year", { ascending: false });

  const pastYearGroups: {
    year: number;
    documents: {
      id: string;
      name: string;
      description: string | null;
      file_path: string | null;
      external_url?: string | null;
      html_content: string | null;
      event_id: string | null;
      event_name: string | null;
    }[];
  }[] = [];
  for (const doc of pastDocs || []) {
    let group = pastYearGroups.find((g) => g.year === doc.year);
    if (!group) {
      group = { year: doc.year, documents: [] };
      pastYearGroups.push(group);
    }
    group.documents.push({
      id: doc.id,
      name: doc.name,
      description: doc.description,
      file_path: doc.file_path,
      external_url: doc.external_url || null,
      html_content: doc.html_content || null,
      // The legacy backend has no events: every past resource is annual.
      event_id: null,
      event_name: null,
    });
  }

  // The legacy backend has no events; its page is always the annual read.
  return { defaultLegalName, requiredDocuments, resourceDocuments, pastYearGroups, eventId: null as string | null };
}
