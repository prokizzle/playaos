import { uploadFile } from "@playa-os/portal-infra/storage/client";

import { generateSignedPdf } from "../signatures/generate-pdf";
import { fetchSignatureDataUrl, fetchSourcePdfBytes } from "./signed-pdf-sources";
import type { BuildSignedPdfInput, BuildSignedPdfResult } from "./signed-pdf-types";

export type {
  BuildSignedPdfInput,
  BuildSignedPdfResult,
  SignedPdfDocument,
  SignedPdfSignature,
} from "./signed-pdf-types";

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
