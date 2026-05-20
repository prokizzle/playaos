import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { generateSignedPdf, generateWaiverPdf } from "./generate-pdf";

describe("generateWaiverPdf", () => {
  it("creates a PDF from waiver content", async () => {
    const pdfBytes = await generateWaiverPdf({
      title: "Test Waiver",
      sections: [{ id: "s1", heading: "Section 1", body: "Body text here.", required: true }],
    });

    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("adds pages when sections run past the first page", async () => {
    const sections = Array.from({ length: 20 }, (_, i) => ({
      id: `s${i}`,
      heading: `Heading ${i}`,
      body: "Paragraph ".repeat(40),
      required: true,
    }));
    const pdfBytes = await generateWaiverPdf({ title: "Long waiver", sections });
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("wraps long lines and can break mid-section onto a new page", async () => {
    const longWord = "x".repeat(120);
    const pdfBytes = await generateWaiverPdf({
      title: "Wrap test",
      sections: [{ id: "s1", heading: "A", body: `${longWord} ${longWord} ${longWord} word`, required: true }],
    });
    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
  });
});

describe("generateSignedPdf", () => {
  it("overlays signature onto a PDF", async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage();
    const sourceBytes = await sourcePdf.save();

    // Minimal 1x1 white PNG
    const pngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    const signedBytes = await generateSignedPdf({
      sourcePdfBytes: sourceBytes,
      signatureDataUrl: pngDataUrl,
      signerName: "Test User",
      signedAt: "2026-04-05T12:00:00Z",
      ipAddress: "127.0.0.1",
    });

    const doc = await PDFDocument.load(signedBytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(signedBytes.byteLength).toBeGreaterThan(sourceBytes.byteLength);
  });

  it("throws when signature data URL has no base64 payload", async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage();
    const sourceBytes = await sourcePdf.save();

    await expect(
      generateSignedPdf({
        sourcePdfBytes: sourceBytes,
        signatureDataUrl: "data:image/png;base64,",
        signerName: "X",
        signedAt: "2026-04-05T12:00:00Z",
        ipAddress: "127.0.0.1",
      }),
    ).rejects.toThrow(/missing base64 content/i);
  });

  it("renders the signer/date/IP panel without a signature image when signatureDataUrl is omitted", async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage();
    const sourceBytes = await sourcePdf.save();

    const signedBytes = await generateSignedPdf({
      sourcePdfBytes: sourceBytes,
      signerName: "Typed Signer",
      signedAt: "2026-05-19T12:00:00Z",
      ipAddress: "127.0.0.1",
    });

    const reloaded = await PDFDocument.load(signedBytes);
    expect(reloaded.getPageCount()).toBe(1);
    expect(signedBytes.byteLength).toBeGreaterThan(sourceBytes.byteLength);
  });
});
