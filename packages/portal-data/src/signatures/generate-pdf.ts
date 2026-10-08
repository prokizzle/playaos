/**
 * Native PDF signing stack — replaces external Documenso dependency.
 * Uses pdf-lib for pure-JS PDF manipulation (no native deps, runs on Vercel).
 * Decision: ADR in docs/plans/2026-04-05-native-waiver-system.md
 */

import { convert } from "html-to-text";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";

import { sanitizeContractHtml } from "../documents/contract-html";
import type { WaiverContent } from "../waivers/types";

export async function generateWaiverPdf(content: Pick<WaiverContent, "title" | "sections">): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 60;
  const lineHeight = 16;
  const maxWidth = pageWidth - margin * 2;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  page.drawText(content.title, { x: margin, y, size: 20, font: boldFont, color: rgb(0, 0, 0) });
  y -= 36;

  for (const section of content.sections) {
    if (y < margin + 120) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }

    page.drawText(section.heading, { x: margin, y, size: 14, font: boldFont, color: rgb(0, 0, 0) });
    y -= 24;

    const body =
      section.format === "html" ? convert(sanitizeContractHtml(section.body), { wordwrap: false }) : section.body;
    const words = body.split(/\s+/);
    let line = "";
    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      const textWidth = font.widthOfTextAtSize(testLine, 11);
      if (textWidth > maxWidth && line) {
        page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0.15, 0.15, 0.15) });
        y -= lineHeight;
        line = word;
        if (y < margin + 100) {
          page = doc.addPage([pageWidth, pageHeight]);
          y = pageHeight - margin;
        }
      } else {
        line = testLine;
      }
    }
    if (line) {
      page.drawText(line, { x: margin, y, size: 11, font, color: rgb(0.15, 0.15, 0.15) });
      y -= lineHeight;
    }
    y -= 16;
  }

  return doc.save();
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
  const doc = await PDFDocument.load(options.sourcePdfBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pages = doc.getPages();
  if (pages.length === 0) {
    throw new Error("Source PDF has no pages");
  }
  const page = pages[pages.length - 1];

  const sigBlockY = 80;

  if (options.signatureDataUrl !== undefined) {
    const base64Data = options.signatureDataUrl.split(",")[1];
    if (!base64Data) {
      throw new Error("Invalid signature data URL: missing base64 content");
    }

    const signatureBytes = Uint8Array.from(atob(base64Data), (c) => c.charCodeAt(0));
    const signatureImage = await doc.embedPng(signatureBytes);

    const sigWidth = 200;
    const sigHeight = (signatureImage.height / signatureImage.width) * sigWidth;

    page.drawImage(signatureImage, {
      x: 60,
      y: sigBlockY + 20,
      width: sigWidth,
      height: Math.min(sigHeight, 60),
    });
  }

  page.drawLine({
    start: { x: 60, y: sigBlockY + 16 },
    end: { x: 300, y: sigBlockY + 16 },
    thickness: 1,
    color: rgb(0, 0, 0),
  });

  page.drawText(options.signerName, {
    x: 60,
    y: sigBlockY,
    size: 10,
    font: boldFont,
    color: rgb(0, 0, 0),
  });

  const timestamp = new Date(options.signedAt).toLocaleString("en-US", {
    dateStyle: "long",
    timeStyle: "short",
  });
  page.drawText(`Signed: ${timestamp}  |  IP: ${options.ipAddress}`, {
    x: 60,
    y: sigBlockY - 14,
    size: 8,
    font,
    color: rgb(0.4, 0.4, 0.4),
  });

  return doc.save();
}
