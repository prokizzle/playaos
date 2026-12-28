/**
 * Native PDF signing stack, backed by @prokizzle/signable (ADR-140). pdf-lib underneath: pure JS,
 * no native deps, runs on Vercel.
 */

import { pngFromDataUrl, renderDocumentPdf, stampSignature } from "@prokizzle/signable/pdf";

import type { WaiverContent } from "../waivers/types";

export async function generateWaiverPdf(content: Pick<WaiverContent, "title" | "sections">): Promise<Uint8Array> {
  return renderDocumentPdf(content);
}

interface SignedPdfOptions {
  sourcePdfBytes: Uint8Array | ArrayBuffer;
  /** Optional PNG data URL ("data:image/png;base64,..."). Omit for typed/checkbox signatures. */
  signatureDataUrl?: string;
  signerName: string;
  signedAt: string;
  ipAddress: string;
}

export async function generateSignedPdf(options: SignedPdfOptions): Promise<Uint8Array> {
  const timestamp = new Date(options.signedAt).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
  return stampSignature({
    sourcePdf: new Uint8Array(options.sourcePdfBytes),
    signaturePng: options.signatureDataUrl === undefined ? undefined : pngFromDataUrl(options.signatureDataUrl),
    legalName: options.signerName,
    signedAtLabel: timestamp,
    auditLine: `IP: ${options.ipAddress}`,
  });
}
