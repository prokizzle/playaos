import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";

import { generateWaiverPdf } from "../signatures/generate-pdf";
import { documentWaiverScope } from "../waivers/document-scope";
import { interpolateWaiverContent } from "../waivers/interpolate";
import { getWaiverVars } from "../waivers/vars";
import type { SignedPdfDocument, SignedPdfSignature } from "./signed-pdf-types";

const FETCH_TIMEOUT_MS = 10_000;

export async function fetchSourcePdfBytes(document: SignedPdfDocument): Promise<Uint8Array> {
  if (document.source === "generated") {
    if (!document.content) {
      throw new Error("Generated document missing content");
    }
    // Substitute {{campName}}/{{eventYear}} with the org's real values before
    // baking the PDF, so the signed output matches what the member previewed.
    const vars = await getWaiverVars(document.orgId, await documentWaiverScope(document.orgId, document));
    const interpolated = interpolateWaiverContent(
      { title: document.content.title, sections: document.content.sections },
      vars,
    );
    return generateWaiverPdf(interpolated);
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

export async function fetchSignatureDataUrl(signature: SignedPdfSignature): Promise<string | undefined> {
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
