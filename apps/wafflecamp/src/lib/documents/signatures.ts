import type { SupabaseClient } from "@supabase/supabase-js";

import { ActionError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { isNoRowForSingle } from "@/lib/queries/profiles";
import type { Database } from "@/types/database";

import { hasHtmlContent } from "./contract-html";
import { renderContractHtml } from "./contract-template";
import { ContractSectionsLoadError, loadContractSectionsForDocuments } from "./section-loader";
import { buildSignedPdf } from "./signed-pdf";

type DocumentsClient = Pick<SupabaseClient<Database>, "from">;
type StorageClient = Pick<SupabaseClient<Database>, "storage">;

export const SIGNATURE_DATA_URL_PREFIX = "data:image/png;base64,";
export const MAX_SIGNATURE_SIZE_BYTES = 512_000;
export const MAX_SIGNATURE_DATA_URL_LENGTH =
  SIGNATURE_DATA_URL_PREFIX.length + Math.ceil(MAX_SIGNATURE_SIZE_BYTES / 3) * 4;

// Pinned to the camp's home timezone so signed-at labels are deterministic
// across the runtime that produced them (Vercel/AWS UTC, an admin laptop,
// the regen script). Important for the legal/audit trail.
export const SIGNED_AT_LABEL_TIMEZONE = "America/Los_Angeles";
export const SIGNED_AT_LABEL_FORMATTER = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: SIGNED_AT_LABEL_TIMEZONE,
});

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface SaveDocumentSignatureOptions {
  dbClient: DocumentsClient;
  storageClient: StorageClient;
  documentId: string;
  userId: string;
  signatureDataUrl: string;
  legalName: string;
  ipAddress: string;
  userAgent: string;
}

export async function saveDocumentSignature({
  dbClient,
  storageClient,
  documentId,
  userId,
  signatureDataUrl,
  legalName,
  ipAddress,
  userAgent,
}: SaveDocumentSignatureOptions): Promise<string> {
  const trimmedLegalName = legalName.trim();
  if (!trimmedLegalName) {
    throw new ValidationError("Legal name is required");
  }

  const buffer = decodeSignatureDataUrl(signatureDataUrl);

  const { data: document, error: documentError } = await dbClient
    .from("documents")
    .select("id, name, is_active, html_content, file_path, external_url")
    .eq("id", documentId)
    .single();

  if (documentError) {
    if (isNoRowForSingle(documentError)) {
      throw new NotFoundError("Document");
    }
    throw new ActionError(documentError.message, "DATABASE");
  }

  if (!document) {
    throw new NotFoundError("Document");
  }

  if (!document.is_active) {
    throw new ValidationError("Document is no longer active");
  }

  // Check for existing signature first — a duplicate sign attempt should
  // surface ConflictError, not a contract-content error from the resolver.
  const { data: existingSignature, error: existingSignatureError } = await dbClient
    .from("document_signatures")
    .select("id")
    .eq("document_id", documentId)
    .eq("user_id", userId)
    .single();

  if (existingSignatureError && !isNoRowForSingle(existingSignatureError)) {
    throw new ActionError(existingSignatureError.message, "DATABASE");
  }

  if (existingSignature) {
    throw new ConflictError("Already signed");
  }

  // Resolve final html_content. Section-based contracts (no inline html, file,
  // or url) live in contract_sections + app_config letterhead. The PDF
  // generator only sees what we pass it, so we must render here or the signed
  // PDF falls back to a blank "Electronic acceptance record" cover page.
  const resolvedHtmlContent = await resolveContractHtmlContent(dbClient, document, userId);

  const timestamp = Date.now();
  const signedAt = new Date();
  const signatureBasePath = `${userId}/${documentId}-${timestamp}`;
  const signaturePngPath = `${signatureBasePath}.png`;
  const signedPdfPath = `${signatureBasePath}.pdf`;

  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await buildSignedPdf({
      documentName: document.name,
      htmlContent: resolvedHtmlContent,
      filePath: document.file_path,
      externalUrl: document.external_url,
      signaturePngBuffer: buffer,
      legalName: trimmedLegalName,
      signedAtLabel: SIGNED_AT_LABEL_FORMATTER.format(signedAt),
      downloadDocumentsFile: async (path: string) => {
        const { data, error } = await storageClient.storage.from("documents").download(path);
        if (error || !data) {
          throw new ActionError(
            error?.message ? `Could not load document file: ${error.message}` : "Could not load document file",
            "DATABASE",
          );
        }
        return Buffer.from(await data.arrayBuffer());
      },
    });
  } catch (e) {
    if (e instanceof ActionError || e instanceof ValidationError) {
      throw e;
    }
    logError(e, { action: "saveDocumentSignature.buildSignedPdf", extra: { documentId } });
    throw new ActionError("Failed to build signed PDF", "DATABASE");
  }

  const { error: pngUploadError } = await storageClient.storage.from("signatures").upload(signaturePngPath, buffer, {
    contentType: "image/png",
    upsert: false,
  });

  if (pngUploadError) {
    throw new ActionError(`Failed to upload signature: ${pngUploadError.message}`, "DATABASE");
  }

  const { error: pdfUploadError } = await storageClient.storage
    .from("signatures")
    .upload(signedPdfPath, Buffer.from(pdfBytes), {
      contentType: "application/pdf",
      upsert: false,
    });

  if (pdfUploadError) {
    await removeSignatureUpload(storageClient, signaturePngPath, documentId, userId);
    throw new ActionError(`Failed to store signed PDF: ${pdfUploadError.message}`, "DATABASE");
  }

  const { data: insertedRow, error: insertError } = await dbClient
    .from("document_signatures")
    .insert({
      document_id: documentId,
      user_id: userId,
      ip_address: ipAddress,
      legal_name: trimmedLegalName,
      signature_image_path: signaturePngPath,
      signed_pdf_path: signedPdfPath,
      signed_html_content: resolvedHtmlContent,
      // Persist the same instant the PDF label was rendered from. The label
      // is to-the-minute (timeStyle: "short") while the column stores
      // millisecond precision, so the strings differ — but they describe the
      // same moment. Without this, the column would default to NOW() at
      // INSERT time and drift by the duration of the render + upload.
      signed_at: signedAt.toISOString(),
      user_agent: userAgent,
    })
    .select("id")
    .single();

  if (insertError) {
    await removeSignatureUpload(storageClient, signaturePngPath, documentId, userId);
    await removeSignedPdfUpload(storageClient, signedPdfPath, documentId, userId);

    if (insertError.code === "23505") {
      throw new ConflictError("Already signed");
    }

    throw new ActionError(insertError.message, "DATABASE");
  }

  if (!insertedRow?.id) {
    await removeSignatureUpload(storageClient, signaturePngPath, documentId, userId);
    await removeSignedPdfUpload(storageClient, signedPdfPath, documentId, userId);
    throw new ActionError("Failed to retrieve signature ID after insert", "DATABASE");
  }

  return insertedRow.id;
}

export function decodeSignatureDataUrl(signatureDataUrl: string): Buffer {
  if (!signatureDataUrl?.startsWith(SIGNATURE_DATA_URL_PREFIX)) {
    throw new ValidationError("Invalid signature format");
  }

  const base64Data = signatureDataUrl.slice(SIGNATURE_DATA_URL_PREFIX.length).trim();
  if (!base64Data || !BASE64_PATTERN.test(base64Data)) {
    throw new ValidationError("Invalid signature format");
  }

  if (estimateDecodedBase64Bytes(base64Data) > MAX_SIGNATURE_SIZE_BYTES) {
    throw new ValidationError("Signature image too large");
  }

  const buffer = Buffer.from(base64Data, "base64");
  if (buffer.length === 0) {
    throw new ValidationError("Invalid signature format");
  }

  if (buffer.length > MAX_SIGNATURE_SIZE_BYTES) {
    throw new ValidationError("Signature image too large");
  }

  if (buffer.length < PNG_SIGNATURE.length || !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new ValidationError("Invalid signature format");
  }

  return buffer;
}

function estimateDecodedBase64Bytes(base64Data: string): number {
  const paddingChars = base64Data.endsWith("==") ? 2 : base64Data.endsWith("=") ? 1 : 0;
  return Math.floor((base64Data.length * 3) / 4) - paddingChars;
}

async function removeSignatureUpload(
  storageClient: StorageClient,
  fileName: string,
  documentId: string,
  userId: string,
) {
  const { error: cleanupError } = await storageClient.storage.from("signatures").remove([fileName]);

  if (cleanupError) {
    logError(cleanupError, {
      action: "documents.removeSignatureUpload",
      extra: { documentId, fileName, userId },
    });
  }
}

async function removeSignedPdfUpload(storageClient: StorageClient, path: string, documentId: string, userId: string) {
  const { error } = await storageClient.storage.from("signatures").remove([path]);

  if (error) {
    logError(error, {
      action: "documents.removeSignedPdfUpload",
      extra: { documentId, userId, path },
    });
  }
}

interface DocumentForResolve {
  id: string;
  name: string;
  html_content: string | null;
  file_path: string | null;
  external_url: string | null;
}

export async function resolveContractHtmlContent(
  dbClient: DocumentsClient,
  document: DocumentForResolve,
  userId: string,
): Promise<string | null> {
  // If the document already has any of these, the PDF generator handles it.
  if (hasHtmlContent(document)) {
    return document.html_content;
  }
  if (document.file_path || document.external_url) {
    return null;
  }

  // Section-based contract — delegate the fetch + template build to the
  // shared loader so the live signing path stays in sync with the member
  // gate / documents page. allowMissingSections=true lets us raise a
  // signing-specific ValidationError instead of the gate's generic message.
  let loaded: Awaited<ReturnType<typeof loadContractSectionsForDocuments<DocumentForResolve>>>;
  try {
    loaded = await loadContractSectionsForDocuments(dbClient, [document], {
      userId,
      actionPrefix: "saveDocumentSignature",
      allowMissingSections: true,
    });
  } catch (e) {
    if (e instanceof ContractSectionsLoadError) {
      throw new ActionError(e.message, "DATABASE");
    }
    throw e;
  }

  if (loaded.missingSectionDocs.length > 0) {
    throw new ValidationError("This document has no content available to sign");
  }

  const sections = loaded.sectionsByDoc.get(document.id) ?? [];
  return renderContractHtml({
    template: loaded.template,
    documentName: document.name,
    sections: sections.map((s, i) => ({ id: `${document.id}-${i}`, ...s })),
  });
}
