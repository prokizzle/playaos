import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/storage/client", () => ({
  getSignedDownloadUrl: vi.fn(),
  uploadFile: vi.fn(),
}));

vi.mock("../signatures/generate-pdf", () => ({
  generateWaiverPdf: vi.fn(),
  generateSignedPdf: vi.fn(),
}));

vi.mock("../waivers/vars", () => ({ getWaiverVars: vi.fn() }));

import { getSignedDownloadUrl, uploadFile } from "@playa-os/portal-infra/storage/client";

import { generateSignedPdf, generateWaiverPdf } from "../signatures/generate-pdf";
import { getWaiverVars } from "../waivers/vars";
import { buildSignedPdf } from "./signed-pdf";

const GENERATED_DOC = {
  id: "doc-1",
  orgId: "org-1",
  source: "generated" as const,
  filePath: null,
  eventId: null,
  year: 2026,
  content: {
    title: "2026 Camp Waiver",
    sections: [{ id: "s1", heading: "Acknowledgement of risk", body: "I understand.", required: true }],
  },
};

const UPLOADED_DOC = {
  id: "doc-2",
  orgId: "org-1",
  source: "uploaded" as const,
  filePath: "org-1/doc-2.pdf",
  content: null,
  eventId: null,
  year: 2026,
};

const SIGNATURE_DRAWN = {
  id: "sig-1",
  signerName: "Ada Lovelace",
  signedAt: "2026-05-19T12:00:00Z",
  ipAddress: "1.2.3.4",
  signatureType: "drawn" as const,
  signatureImagePath: "org-1/sig-1.png",
};

const SIGNATURE_TYPED = {
  id: "sig-2",
  signerName: "Grace Hopper",
  signedAt: "2026-05-19T13:00:00Z",
  ipAddress: null,
  signatureType: "typed" as const,
};

const fakeWaiverBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // "%PDF" magic
const fakeSignedBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x53, 0x49, 0x47]); // "%PDFSIG"

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(generateWaiverPdf).mockResolvedValue(fakeWaiverBytes);
  vi.mocked(generateSignedPdf).mockResolvedValue(fakeSignedBytes);
  vi.mocked(uploadFile).mockImplementation(async (_bucket, path) => ({ path }));
  vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/image.png");
  vi.mocked(getWaiverVars).mockResolvedValue({ campName: "Camp Waffle", eventYear: 2026 });
});

describe("buildSignedPdf — generated source", () => {
  it("renders waiver content, stamps signature, uploads to signed-pdfs/{orgId}/{docId}/{sigId}.pdf", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
    } as unknown as Response);

    const result = await buildSignedPdf({ document: GENERATED_DOC, signature: SIGNATURE_DRAWN });

    expect(generateWaiverPdf).toHaveBeenCalledWith({
      title: "2026 Camp Waiver",
      sections: GENERATED_DOC.content.sections,
    });
    expect(generateSignedPdf).toHaveBeenCalledWith({
      sourcePdfBytes: fakeWaiverBytes,
      signatureDataUrl: expect.stringMatching(/^data:image\/png;base64,/),
      signerName: "Ada Lovelace",
      signedAt: "2026-05-19T12:00:00Z",
      ipAddress: "1.2.3.4",
    });
    expect(uploadFile).toHaveBeenCalledWith(
      "signed-pdfs",
      "org-1/doc-1/sig-1.pdf",
      expect.any(Buffer),
      "application/pdf",
    );
    expect(result).toEqual({ pdfPath: "org-1/doc-1/sig-1.pdf" });

    fetchSpy.mockRestore();
  });

  it("interpolates {{campName}}/{{eventYear}} placeholders before generating the PDF", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
    } as unknown as Response);

    const doc = {
      ...GENERATED_DOC,
      content: {
        title: "Waiver — {{campName}} {{eventYear}}",
        sections: [
          { id: "s1", heading: "{{campName}} risk", body: "I join {{campName}} at {{eventYear}}.", required: true },
        ],
      },
    };
    await buildSignedPdf({ document: doc, signature: SIGNATURE_TYPED });

    expect(getWaiverVars).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 });
    expect(generateWaiverPdf).toHaveBeenCalledWith({
      title: "Waiver — Camp Waffle 2026",
      sections: [{ id: "s1", heading: "Camp Waffle risk", body: "I join Camp Waffle at 2026.", required: true }],
    });

    fetchSpy.mockRestore();
  });

  it("throws when content is null", async () => {
    await expect(
      buildSignedPdf({ document: { ...GENERATED_DOC, content: null }, signature: SIGNATURE_DRAWN }),
    ).rejects.toThrow(/missing content/i);
    expect(generateWaiverPdf).not.toHaveBeenCalled();
  });
});

describe("buildSignedPdf — uploaded source", () => {
  it("downloads source PDF, stamps signature, uploads result", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
      } as unknown as Response);

    await buildSignedPdf({ document: UPLOADED_DOC, signature: SIGNATURE_DRAWN });

    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc-2.pdf");
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signature-images", "org-1/sig-1.png");
    expect(generateWaiverPdf).not.toHaveBeenCalled();
    expect(generateSignedPdf).toHaveBeenCalledWith(expect.objectContaining({ signerName: "Ada Lovelace" }));
    expect(uploadFile).toHaveBeenCalledWith(
      "signed-pdfs",
      "org-1/doc-2/sig-1.pdf",
      expect.any(Buffer),
      "application/pdf",
    );

    fetchSpy.mockRestore();
  });

  it("throws when filePath is null", async () => {
    await expect(
      buildSignedPdf({ document: { ...UPLOADED_DOC, filePath: null }, signature: SIGNATURE_DRAWN }),
    ).rejects.toThrow(/missing filePath/i);
    expect(getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("strips 'documents/' prefix from filePath before download", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response);

    await buildSignedPdf({
      document: { ...UPLOADED_DOC, filePath: "documents/org-1/doc-2.pdf" },
      signature: SIGNATURE_TYPED,
    });

    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc-2.pdf");

    fetchSpy.mockRestore();
  });
});

describe("buildSignedPdf — signature variants", () => {
  it("typed/checkbox signature without image: passes undefined signatureDataUrl, no signature-image fetch", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response);

    await buildSignedPdf({ document: UPLOADED_DOC, signature: SIGNATURE_TYPED });

    expect(getSignedDownloadUrl).toHaveBeenCalledOnce();
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc-2.pdf");
    expect(generateSignedPdf).toHaveBeenCalledWith(
      expect.objectContaining({ signatureDataUrl: undefined, ipAddress: "unknown" }),
    );

    fetchSpy.mockRestore();
  });

  it("null ipAddress → 'unknown' string passed to generateSignedPdf", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response);

    await buildSignedPdf({
      document: UPLOADED_DOC,
      signature: { ...SIGNATURE_DRAWN, ipAddress: null, signatureImagePath: undefined },
    });

    expect(generateSignedPdf).toHaveBeenCalledWith(expect.objectContaining({ ipAddress: "unknown" }));

    fetchSpy.mockRestore();
  });

  it("strips 'signature-images/' prefix from signatureImagePath before signed-URL fetch", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
      } as unknown as Response);

    await buildSignedPdf({
      document: UPLOADED_DOC,
      signature: { ...SIGNATURE_DRAWN, signatureImagePath: "signature-images/org-1/sig-1.png" },
    });

    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signature-images", "org-1/sig-1.png");

    fetchSpy.mockRestore();
  });

  it("throws when signature image download fails", async () => {
    const fetchSpy = vi
      .spyOn(global, "fetch")
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => fakeWaiverBytes.buffer } as unknown as Response)
      .mockResolvedValueOnce({ ok: false, status: 404, statusText: "Not Found" } as unknown as Response);

    await expect(buildSignedPdf({ document: UPLOADED_DOC, signature: SIGNATURE_DRAWN })).rejects.toThrow(
      /Failed to download signature image/,
    );

    fetchSpy.mockRestore();
  });
});
