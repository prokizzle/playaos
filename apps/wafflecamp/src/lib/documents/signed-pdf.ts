import { convert } from "html-to-text";
import { PDFDocument, type PDFFont, rgb, StandardFonts } from "pdf-lib";

import { sanitizeContractHtml, stripSignatureSectionHtml } from "@/lib/documents/contract-html";
import { isExternalUrl } from "@/lib/documents/external-url";
import { ValidationError } from "@/lib/errors/errors";

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 50;

/** pdf-lib expects a real Uint8Array; Vitest's Buffer polyfill may not be instanceof Uint8Array. */
function toUint8Array(data: Buffer): Uint8Array {
  return Uint8Array.from(data);
}
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const BODY_FONT_SIZE = 10;
const BODY_LINE_HEIGHT = 13;
const TITLE_SIZE = 14;
const TITLE_BLOCK = TITLE_SIZE + 16;
const SIG_LABEL_SIZE = 10;
const SIG_GAP = 8;
const SIG_IMG_MAX_H = 120;
const SIG_BLOCK_GAP_AFTER_BODY = 16;

type SignatureLayoutMetrics = {
  imgH: number;
  imgW: number;
  blockHeight: number;
};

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

async function safeEmbedPng(pdfDoc: PDFDocument, buffer: Buffer) {
  try {
    return await pdfDoc.embedPng(toUint8Array(buffer));
  } catch {
    throw new ValidationError("The signature image could not be processed. Please provide a valid PNG image.");
  }
}

/** Split a token that exceeds maxWidth by character so each line fits (URLs, long strings). */
export function splitLongWord(word: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const out: string[] = [];
  let chunk = "";
  for (const ch of word) {
    const next = chunk + ch;
    if (font.widthOfTextAtSize(next, fontSize) <= maxWidth) {
      chunk = next;
    } else {
      if (chunk) {
        out.push(chunk);
        chunk = ch;
        if (font.widthOfTextAtSize(chunk, fontSize) > maxWidth) {
          out.push(chunk);
          chunk = "";
        }
      } else {
        out.push(ch);
      }
    }
  }
  if (chunk) out.push(chunk);
  return out.length > 0 ? out : [""];
}

export function wrapWords(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(test, fontSize) <= maxWidth) {
      current = test;
    } else {
      if (current) {
        lines.push(current);
        current = "";
      }
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        lines.push(...splitLongWord(word, font, fontSize, maxWidth));
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [""];
}

export function splitBodyIntoLines(plainText: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const blocks = plainText.split(/\n\n+/);
  const lines: string[] = [];
  for (const block of blocks) {
    const trimmed = block.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    for (const line of trimmed.split("\n")) {
      const sub = line.trim();
      if (!sub) {
        lines.push("");
        continue;
      }
      lines.push(...wrapWords(sub, font, fontSize, maxWidth));
    }
  }
  return lines;
}

/** Page 1 may reserve space for the document title; last page reserves space for the signature block. */
export function paginateBodyLinesWithTitle(
  lines: string[],
  firstPageLines: number,
  fullPageLines: number,
  lastPageLines: number,
  firstLastPageLines: number,
): string[][] {
  if (lines.length === 0) {
    return [[]];
  }

  const n = lines.length;
  if (n <= firstLastPageLines) {
    return [lines];
  }

  const pages: string[][] = [];
  let i = 0;
  const firstTake = Math.min(firstPageLines, Math.max(1, n - lastPageLines));
  pages.push(lines.slice(0, firstTake));
  i = firstTake;

  while (i < n) {
    const remaining = n - i;
    if (remaining <= lastPageLines) {
      pages.push(lines.slice(i));
      break;
    }
    const chunk = Math.min(fullPageLines, remaining - lastPageLines);
    if (chunk <= 0) {
      pages.push(lines.slice(i));
      break;
    }
    pages.push(lines.slice(i, i + chunk));
    i += chunk;
  }

  return pages;
}

/** Vertical space for the signature block — mirrors y layout in `drawSignatureBlockBottom`. */
export function computeSignatureBlockHeight(imgH: number): number {
  const dateBaseline = MARGIN + SIG_LABEL_SIZE;
  const imgBottom = dateBaseline + SIG_GAP + 4;
  const nameBaseline = imgBottom + imgH + SIG_GAP + SIG_LABEL_SIZE;
  const top = nameBaseline + SIG_LABEL_SIZE;
  return top - MARGIN + 6;
}

export function computeSignatureImageMetrics(png: { width: number; height: number }): SignatureLayoutMetrics {
  const scale = Math.min(1, CONTENT_WIDTH / png.width, SIG_IMG_MAX_H / png.height);
  const imgW = png.width * scale;
  const imgH = png.height * scale;
  const blockHeight = computeSignatureBlockHeight(imgH);
  return { imgW, imgH, blockHeight };
}

/** Draws legal name (top), signature image, date (bottom), left-aligned at MARGIN — anchored to page bottom. */
async function drawSignatureBlockBottom(
  page: ReturnType<PDFDocument["addPage"]>,
  pdfDoc: PDFDocument,
  pngEmbed: Awaited<ReturnType<PDFDocument["embedPng"]>>,
  metrics: SignatureLayoutMetrics,
  params: { legalName: string; signedAtLabel: string },
): Promise<void> {
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const margin = MARGIN;
  const dateBaseline = margin + SIG_LABEL_SIZE;
  page.drawText(`Date: ${params.signedAtLabel}`, {
    x: margin,
    y: dateBaseline,
    size: SIG_LABEL_SIZE,
    font,
    color: rgb(0.1, 0.1, 0.1),
  });

  const imgBottom = dateBaseline + SIG_GAP + 4;
  page.drawImage(pngEmbed, {
    x: margin,
    y: imgBottom,
    width: metrics.imgW,
    height: metrics.imgH,
  });

  const nameBaseline = imgBottom + metrics.imgH + SIG_GAP + SIG_LABEL_SIZE;
  page.drawText(`Legal name: ${params.legalName}`, {
    x: margin,
    y: nameBaseline,
    size: SIG_LABEL_SIZE,
    font: bold,
    color: rgb(0.05, 0.05, 0.05),
  });
}

async function addSignaturePage(
  pdfDoc: PDFDocument,
  params: {
    signaturePngBuffer: Buffer;
    legalName: string;
    signedAtLabel: string;
    documentName: string;
    subtitle?: string;
  },
): Promise<void> {
  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const { height } = page.getSize();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const png = await safeEmbedPng(pdfDoc, params.signaturePngBuffer);
  const maxImgW = CONTENT_WIDTH;
  const scale = Math.min(1, maxImgW / png.width, SIG_IMG_MAX_H / png.height);
  const imgW = png.width * scale;
  const imgH = png.height * scale;

  let y = height - MARGIN;
  page.drawText("Electronic signature", {
    x: MARGIN,
    y: y - TITLE_SIZE,
    size: TITLE_SIZE,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  y -= TITLE_SIZE + 8;
  if (params.subtitle) {
    page.drawText(params.subtitle, { x: MARGIN, y: y - 9, size: 9, font, color: rgb(0.35, 0.35, 0.35) });
    y -= 20;
  }
  page.drawText(`Document: ${params.documentName}`, { x: MARGIN, y: y - 10, size: 10, font });
  y -= 22;
  page.drawText(`Legal name: ${params.legalName}`, { x: MARGIN, y: y - 10, size: 10, font });
  y -= 22;
  page.drawText(`Date: ${params.signedAtLabel}`, { x: MARGIN, y: y - 10, size: 10, font });
  y -= 28;
  page.drawImage(png, { x: MARGIN, y: y - imgH, width: imgW, height: imgH });
}

async function buildHtmlContractPdf(input: BuildSignedPdfInput): Promise<Uint8Array> {
  const forText = stripSignatureSectionHtml(input.htmlContent ?? "");
  const safeHtml = sanitizeContractHtml(forText);
  const plain = convert(safeHtml, {
    wordwrap: false,
    preserveNewlines: true,
    selectors: [{ selector: "a", options: { ignoreHref: true } }],
  });

  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pngEmbed = await safeEmbedPng(pdfDoc, input.signaturePngBuffer);
  const metrics = computeSignatureImageMetrics({ width: pngEmbed.width, height: pngEmbed.height });

  const reservedBottom = metrics.blockHeight + SIG_BLOCK_GAP_AFTER_BODY;
  const lastPageTextHeight = PAGE_HEIGHT - 2 * MARGIN - reservedBottom;
  const lastPageLines = Math.max(1, Math.floor(lastPageTextHeight / BODY_LINE_HEIGHT));

  const fullPageHeight = PAGE_HEIGHT - 2 * MARGIN;
  const fullPageLines = Math.max(1, Math.floor(fullPageHeight / BODY_LINE_HEIGHT));

  const firstPageAfterTitleHeight = PAGE_HEIGHT - 2 * MARGIN - TITLE_BLOCK;
  const firstPageLines = Math.max(1, Math.floor(firstPageAfterTitleHeight / BODY_LINE_HEIGHT));
  const firstLastPageHeight = PAGE_HEIGHT - 2 * MARGIN - TITLE_BLOCK - reservedBottom;
  const firstLastPageLines = Math.max(1, Math.floor(firstLastPageHeight / BODY_LINE_HEIGHT));

  const lines = splitBodyIntoLines(plain, font, BODY_FONT_SIZE, CONTENT_WIDTH);
  const pages = paginateBodyLinesWithTitle(lines, firstPageLines, fullPageLines, lastPageLines, firstLastPageLines);

  for (let p = 0; p < pages.length; p++) {
    const isLast = p === pages.length - 1;
    const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - MARGIN;

    if (p === 0) {
      page.drawText(input.documentName, { x: MARGIN, y: y - TITLE_SIZE, size: TITLE_SIZE, font: bold });
      y -= TITLE_BLOCK;
    }

    for (const line of pages[p]) {
      page.drawText(line || " ", {
        x: MARGIN,
        y: y - BODY_FONT_SIZE,
        size: BODY_FONT_SIZE,
        font,
        color: rgb(0.1, 0.1, 0.1),
      });
      y -= BODY_LINE_HEIGHT;
    }

    if (isLast) {
      await drawSignatureBlockBottom(page, pdfDoc, pngEmbed, metrics, {
        legalName: input.legalName,
        signedAtLabel: input.signedAtLabel,
      });
    }
  }

  return pdfDoc.save();
}

async function buildPdfAppendSignaturePage(sourcePdfBytes: Buffer, input: BuildSignedPdfInput): Promise<Uint8Array> {
  const pdfDoc = await (async () => {
    try {
      return await PDFDocument.load(toUint8Array(sourcePdfBytes), {
        updateMetadata: false,
      });
    } catch {
      throw new ValidationError(
        "The document file could not be read as a PDF. Use a standard PDF that is not encrypted or password-protected.",
      );
    }
  })();
  try {
    pdfDoc.getForm().flatten();
  } catch {
    // No AcroForm or flatten not applicable
  }

  await addSignaturePage(pdfDoc, {
    signaturePngBuffer: input.signaturePngBuffer,
    legalName: input.legalName,
    signedAtLabel: input.signedAtLabel,
    documentName: input.documentName,
    subtitle: "The prior pages show the document on file. The signature below applies to that document.",
  });

  return pdfDoc.save();
}

async function buildFallbackCoverPdf(input: BuildSignedPdfInput): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const page = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  const { height } = page.getSize();
  let y = height - MARGIN;

  page.drawText("Signed document acknowledgment", { x: MARGIN, y: y - TITLE_SIZE, size: TITLE_SIZE, font: bold });
  y -= TITLE_SIZE + 20;
  page.drawText(`Document: ${input.documentName}`, { x: MARGIN, y: y - 11, size: 11, font });
  y -= 28;

  if (isExternalUrl(input.externalUrl)) {
    page.drawText("Reference URL (review the full document at this link):", { x: MARGIN, y: y - 10, size: 10, font });
    y -= 20;
    for (const line of wrapWords(input.externalUrl, font, 9, CONTENT_WIDTH)) {
      page.drawText(line, { x: MARGIN, y: y - 9, size: 9, font, color: rgb(0.2, 0.2, 0.8) });
      y -= 12;
    }
    y -= 10;
  } else if (input.filePath) {
    page.drawText(
      "This record is tied to an uploaded file in the portal. The signature below confirms you reviewed and accepted it.",
      { x: MARGIN, y: y - 10, size: 10, font },
    );
    y -= 36;
  } else {
    page.drawText("Electronic acceptance record.", { x: MARGIN, y: y - 10, size: 10, font });
    y -= 24;
  }

  await addSignaturePage(pdfDoc, {
    signaturePngBuffer: input.signaturePngBuffer,
    legalName: input.legalName,
    signedAtLabel: input.signedAtLabel,
    documentName: input.documentName,
  });

  return pdfDoc.save();
}

/**
 * Builds a flattened signed PDF from the available source content.
 *
 * Depending on the source type, the result is either:
 * - HTML-backed contract text with the signature block at the bottom of the last content page, or
 * - uploaded PDF pages or a short acknowledgment page, followed by a dedicated final signature page with the drawn PNG.
 */
export async function buildSignedPdf(input: BuildSignedPdfInput): Promise<Uint8Array> {
  const filePath = input.filePath;
  const lower = filePath?.toLowerCase() ?? "";
  const isPdfUpload = !!filePath && lower.endsWith(".pdf");

  if (hasHtmlContent(input.htmlContent)) {
    return buildHtmlContractPdf(input);
  }

  if (isPdfUpload) {
    const pdfBytes = await input.downloadDocumentsFile(filePath);
    return buildPdfAppendSignaturePage(pdfBytes, input);
  }

  return buildFallbackCoverPdf(input);
}
