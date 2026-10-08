import { ValidationError } from "@playa-os/portal-infra/errors";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

import {
  buildContractSignedPdf,
  computeSignatureBlockHeight,
  computeSignatureImageMetrics,
  hasHtmlContent,
  paginateBodyLinesWithTitle,
  splitBodyIntoLines,
  splitLongWord,
  wrapWords,
} from "./contract-pdf";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kZk0AAAAASUVORK5CYII=",
  "base64",
);

describe("buildContractSignedPdf", () => {
  it("creates a second page when content exceeds first-page-plus-signature capacity", async () => {
    const htmlContent = Array.from({ length: 46 }, (_, index) => `<p>Line ${index + 1}</p>`).join("");

    const pdfBytes = await buildContractSignedPdf({
      documentName: "Camp Contract",
      htmlContent,
      filePath: null,
      externalUrl: null,
      signaturePngBuffer: TINY_PNG,
      legalName: "Jane Doe",
      signedAtLabel: "January 1, 2026 at 1:00 PM",
      downloadDocumentsFile: async () => Buffer.alloc(0),
    });

    const pdfDoc = await PDFDocument.load(pdfBytes);
    expect(pdfDoc.getPageCount()).toBe(2);
  });

  it("rejects invalid PNG signature data with a helpful validation error", async () => {
    await expect(
      buildContractSignedPdf({
        documentName: "Test Document",
        htmlContent: "<p>Hello</p>",
        filePath: null,
        externalUrl: null,
        signaturePngBuffer: Buffer.from("not a png"),
        legalName: "Jane Doe",
        signedAtLabel: "January 1, 2026 at 1:00 PM",
        downloadDocumentsFile: async () => Buffer.alloc(0),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects invalid uploaded PDF files with a helpful validation error", async () => {
    await expect(
      buildContractSignedPdf({
        documentName: "Uploaded PDF",
        htmlContent: null,
        filePath: "contracts/example.pdf",
        externalUrl: null,
        signaturePngBuffer: TINY_PNG,
        legalName: "Jane Doe",
        signedAtLabel: "January 1, 2026 at 1:00 PM",
        downloadDocumentsFile: async () => Buffer.from("not a pdf"),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("appends a signature page for uploaded PDFs", async () => {
    const originalPdf = await PDFDocument.create();
    originalPdf.addPage([612, 792]);
    const originalPdfBytes = Buffer.from(await originalPdf.save());

    const downloadDocumentsFile = vi.fn(async () => originalPdfBytes);
    const output = await buildContractSignedPdf({
      documentName: "Uploaded PDF",
      htmlContent: null,
      filePath: "contracts/example.pdf",
      externalUrl: null,
      signaturePngBuffer: TINY_PNG,
      legalName: "Jane Doe",
      signedAtLabel: "January 1, 2026 at 1:00 PM",
      downloadDocumentsFile,
    });

    const signedDoc = await PDFDocument.load(output);
    expect(signedDoc.getPageCount()).toBe(2);
    expect(downloadDocumentsFile).toHaveBeenCalledWith("contracts/example.pdf");
    expect(downloadDocumentsFile).toHaveBeenCalledTimes(1);
  });

  it("creates fallback cover + signature page when only external URL is available", async () => {
    const downloadDocumentsFile = vi.fn(async () => Buffer.alloc(0));
    const output = await buildContractSignedPdf({
      documentName: "External Terms",
      htmlContent: null,
      filePath: null,
      externalUrl: "https://example.com/terms",
      signaturePngBuffer: TINY_PNG,
      legalName: "Jane Doe",
      signedAtLabel: "January 1, 2026 at 1:00 PM",
      downloadDocumentsFile,
    });

    const signedDoc = await PDFDocument.load(output);
    expect(signedDoc.getPageCount()).toBe(2);
    expect(downloadDocumentsFile).not.toHaveBeenCalled();
  });

  it("creates fallback cover + signature page when there is no source document", async () => {
    const downloadDocumentsFile = vi.fn(async () => Buffer.alloc(0));
    const output = await buildContractSignedPdf({
      documentName: "Acknowledgment Only",
      htmlContent: null,
      filePath: null,
      externalUrl: null,
      signaturePngBuffer: TINY_PNG,
      legalName: "Jane Doe",
      signedAtLabel: "January 1, 2026 at 1:00 PM",
      downloadDocumentsFile,
    });

    const signedDoc = await PDFDocument.load(output);
    expect(signedDoc.getPageCount()).toBe(2);
    expect(downloadDocumentsFile).not.toHaveBeenCalled();
  });

  it("creates fallback cover + signature page for non-PDF uploaded files", async () => {
    const downloadDocumentsFile = vi.fn(async () => Buffer.alloc(0));
    const output = await buildContractSignedPdf({
      documentName: "Uploaded DOCX Contract",
      htmlContent: null,
      filePath: "contracts/example.docx",
      externalUrl: null,
      signaturePngBuffer: TINY_PNG,
      legalName: "Jane Doe",
      signedAtLabel: "January 1, 2026 at 1:00 PM",
      downloadDocumentsFile,
    });

    const signedDoc = await PDFDocument.load(output);
    expect(signedDoc.getPageCount()).toBe(2);
    expect(downloadDocumentsFile).not.toHaveBeenCalled();
  });
});

describe("signed-pdf pure helpers", () => {
  it("detects html content only when non-empty after trim", () => {
    expect(hasHtmlContent("<p>hello</p>")).toBe(true);
    expect(hasHtmlContent("   ")).toBe(false);
    expect(hasHtmlContent(null)).toBe(false);
  });

  it("splits long words and wraps text for constrained widths", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont("Helvetica");

    const chunks = splitLongWord("supercalifragilistic", font, 12, 20);
    expect(chunks.length).toBeGreaterThan(1);

    const wrapped = wrapWords("alpha beta gamma delta", font, 12, 40);
    expect(wrapped.length).toBeGreaterThan(1);
  });

  it("splits body text by paragraphs and preserves blank lines", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont("Helvetica");

    const lines = splitBodyIntoLines("first line\n\nsecond line", font, 12, 400);
    expect(lines).toContain("first line");
    expect(lines).toContain("second line");

    // Empty blocks (all whitespace between paragraph breaks) ARE preserved as ""
    const linesWithBlankBlock = splitBodyIntoLines("first\n\n   \n\nsecond", font, 12, 400);
    expect(linesWithBlankBlock).toContain("");
    const firstIdx = linesWithBlankBlock.indexOf("first");
    const blankIdx = linesWithBlankBlock.indexOf("");
    const secondIdx = linesWithBlankBlock.indexOf("second");
    expect(firstIdx).toBeLessThan(blankIdx);
    expect(blankIdx).toBeLessThan(secondIdx);
  });

  it("paginates body lines across first, middle, and last page capacities", () => {
    const lines = Array.from({ length: 25 }, (_, i) => `line-${i}`);
    const pages = paginateBodyLinesWithTitle(lines, 5, 8, 4, 3);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.at(0)?.length).toBeLessThanOrEqual(5);
    expect(pages.at(-1)?.length).toBeLessThanOrEqual(4);
  });

  it("returns one page for empty or first-last-fitting pagination", () => {
    expect(paginateBodyLinesWithTitle([], 5, 8, 4, 3)).toEqual([[]]);
    expect(paginateBodyLinesWithTitle(["a", "b"], 5, 8, 4, 3)).toEqual([["a", "b"]]);
  });

  it("computes signature image metrics and block height deterministically", () => {
    const small = computeSignatureImageMetrics({ width: 100, height: 50 });
    const tall = computeSignatureImageMetrics({ width: 1000, height: 5000 });

    expect(small.imgW).toBeGreaterThan(0);
    expect(small.imgH).toBeGreaterThan(0);
    expect(small.blockHeight).toBe(computeSignatureBlockHeight(small.imgH));

    expect(tall.imgH).toBeLessThanOrEqual(120);
    expect(tall.blockHeight).toBe(computeSignatureBlockHeight(tall.imgH));
  });
});
