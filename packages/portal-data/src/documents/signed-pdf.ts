import { getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";

import { generateSignedPdf, generateWaiverPdf } from "../signatures/generate-pdf";
import type { WaiverContent } from "../waivers/types";

const FETCH_TIMEOUT_MS = 10_000;

export interface SignedPdfDocument {
  id: string;
  orgId: string;
  source: "generated" | "uploaded";
  /** Path inside the 'documents' bucket. Required when source='uploaded'. */
  filePath: string | null;
  /** Required when source='generated'. */
  content: WaiverContent | null;
}

export interface SignedPdfSignature {
  id: string;
  signerName: string;
  signedAt: string;
  ipAddress: string | null;
  signatureType: "checkbox" | "drawn" | "typed";
  /** Path inside the 'signature-images' bucket. PNG. Optional for typed/checkbox signatures. */
  signatureImagePath?: string;
}

export interface BuildSignedPdfInput {
  document: SignedPdfDocument;
  signature: SignedPdfSignature;
}

export interface BuildSignedPdfResult {
  /** Path inside the 'signed-pdfs' bucket. */
  pdfPath: string;
}

async function fetchSourcePdfBytes(document: SignedPdfDocument): Promise<Uint8Array> {
  if (document.source === "generated") {
    if (!document.content) {
      throw new Error("Generated document missing content");
    }
    return generateWaiverPdf({
      title: document.content.title,
      sections: document.content.sections,
    });
  }

  if (!document.filePath) {
    throw new Error("Uploaded document missing filePath");
  }

  const key = document.filePath.replace(/^documents\//, "");
  const signedUrl = await getSignedDownloadUrl("documents", key);
  const response = await fetch(signedUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Failed to download source PDF: ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

async function fetchSignatureDataUrl(signature: SignedPdfSignature): Promise<string | undefined> {
  if (!signature.signatureImagePath) return undefined;
  const key = signature.signatureImagePath.replace(/^signature-images\//, "");
  const signedUrl = await getSignedDownloadUrl("signature-images", key);
  const response = await fetch(signedUrl, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`Failed to download signature image: ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  const base64 = Buffer.from(arrayBuffer).toString("base64");
  return `data:image/png;base64,${base64}`;
}

/**
 * Build a signed PDF from a document + signature, upload it to the 'signed-pdfs'
 * bucket, and return the resulting path.
 *
 * Thin wrapper over generateWaiverPdf + generateSignedPdf in
 * src/lib/signatures/generate-pdf.ts. Uses pdf-lib (no @react-pdf/renderer).
 */
export async function buildSignedPdf(input: BuildSignedPdfInput): Promise<BuildSignedPdfResult> {
  const { document, signature } = input;

  const sourcePdfBytes = await fetchSourcePdfBytes(document);
  const signatureDataUrl = await fetchSignatureDataUrl(signature);

  const signedBytes = await generateSignedPdf({
    sourcePdfBytes,
    signatureDataUrl,
    signerName: signature.signerName,
    signedAt: signature.signedAt,
    ipAddress: signature.ipAddress ?? "unknown",
  });

  const targetPath = `${document.orgId}/${document.id}/${signature.id}.pdf`;
  const { path } = await uploadFile("signed-pdfs", targetPath, Buffer.from(signedBytes), "application/pdf");

  return { pdfPath: path };
}
