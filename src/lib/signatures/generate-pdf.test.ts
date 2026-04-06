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
});
