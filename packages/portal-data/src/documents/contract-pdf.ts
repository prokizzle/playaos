import { ValidationError } from "@playa-os/portal-infra/errors";
import { SignableError } from "@prokizzle/signable";
import { appendSignaturePage, type Signer, signAcknowledgment, signHtmlDocument } from "@prokizzle/signable/pdf";

import { isExternalUrl } from "./contract-external-url";

export interface BuildSignedPdfInput {
  documentName: string;
  htmlContent: string | null;
  filePath: string | null;
  externalUrl: string | null;
  signaturePngBuffer: Buffer;
  legalName: string;
  /** Human-readable signing date/time */
  signedAtLabel: string;
  downloadDocumentsFile: (path: string) => Promise<Buffer>;
}

export function hasHtmlContent(html: string | null | undefined): boolean {
  return typeof html === "string" && html.trim().length > 0;
}

/**
 * Builds a flattened signed PDF from the available source content, with @prokizzle/signable
 * (ADR-140):
 * - HTML contract text with the signature block at the bottom of the last content page, or
 * - the uploaded PDF's pages, or an acknowledgment page, followed by a signature page.
 *
 * Bad input (an unreadable PDF, a signature that is not a PNG) is a `ValidationError`, so the
 * signer sees what to fix.
 */
export async function buildContractSignedPdf(input: BuildSignedPdfInput): Promise<Uint8Array> {
  const signer: Signer = {
    signaturePng: input.signaturePngBuffer,
    legalName: input.legalName,
    signedAtLabel: input.signedAtLabel,
  };
  const filePath = input.filePath;

  try {
    if (hasHtmlContent(input.htmlContent)) {
      return await signHtmlDocument({ ...signer, documentName: input.documentName, html: input.htmlContent ?? "" });
    }
    if (filePath?.toLowerCase().endsWith(".pdf")) {
      const sourcePdf = await input.downloadDocumentsFile(filePath);
      return await appendSignaturePage({ ...signer, documentName: input.documentName, sourcePdf });
    }
    return await signAcknowledgment({
      ...signer,
      documentName: input.documentName,
      ...(isExternalUrl(input.externalUrl)
        ? { referenceUrl: input.externalUrl, statement: "Review the full document at the link below." }
        : filePath
          ? {
              statement:
                "This record is tied to an uploaded file in the portal. The signature below confirms you reviewed and accepted it.",
            }
          : { statement: "Electronic acceptance record." }),
    });
  } catch (err) {
    if (err instanceof SignableError) throw new ValidationError(err.message);
    throw err;
  }
}
