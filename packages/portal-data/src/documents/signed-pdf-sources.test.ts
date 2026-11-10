import { ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/storage/client", () => ({
  getSignedDownloadUrl: vi.fn(),
}));

vi.mock("../signatures/generate-pdf", () => ({
  generateWaiverPdf: vi.fn(),
}));

vi.mock("../waivers/vars", () => ({ getWaiverVars: vi.fn() }));

import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";

import { generateWaiverPdf } from "../signatures/generate-pdf";
import { getWaiverVars } from "../waivers/vars";
import { fetchSignatureDataUrl, fetchSourcePdfBytes } from "./signed-pdf-sources";
import type { SignedPdfDocument } from "./signed-pdf-types";

const GENERATED_DOC: SignedPdfDocument = {
  id: "doc-1",
  orgId: "org-1",
  source: "generated",
  filePath: null,
  eventId: null,
  year: 2026,
  content: {
    title: "Waiver — {{campName}} {{eventYear}}",
    sections: [
      { id: "s1", heading: "{{campName}} risk", body: "I join {{campName}} at {{eventYear}}.", required: true },
    ],
  },
};

const fakeWaiverBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // "%PDF" magic

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(generateWaiverPdf).mockResolvedValue(fakeWaiverBytes);
  vi.mocked(getWaiverVars).mockResolvedValue({ campName: "Camp Waffle", eventYear: 2026 });
  vi.mocked(getSignedDownloadUrl).mockResolvedValue("https://signed.example/image.png");
});

describe("fetchSourcePdfBytes — generated source", () => {
  it("refuses a generated document with neither an event nor a year (playa-0i3qp.11.4.8)", async () => {
    await expect(fetchSourcePdfBytes({ ...GENERATED_DOC, eventId: null, year: null })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(getWaiverVars).not.toHaveBeenCalled();
    expect(generateWaiverPdf).not.toHaveBeenCalled();
  });

  it("interpolates {{eventYear}} from the document's own year, matching the member preview", async () => {
    await fetchSourcePdfBytes({ ...GENERATED_DOC, year: 2030 });

    expect(getWaiverVars).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2030 });
  });

  it("interpolates {{campName}}/{{eventYear}} before generating the PDF", async () => {
    const bytes = await fetchSourcePdfBytes({ ...GENERATED_DOC, year: 2026 });

    expect(getWaiverVars).toHaveBeenCalledWith("org-1", { kind: "annual", year: 2026 });
    expect(generateWaiverPdf).toHaveBeenCalledWith({
      title: "Waiver — Camp Waffle 2026",
      sections: [{ id: "s1", heading: "Camp Waffle risk", body: "I join Camp Waffle at 2026.", required: true }],
    });
    expect(bytes).toBe(fakeWaiverBytes);
    expect(getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("throws when content is null", async () => {
    await expect(fetchSourcePdfBytes({ ...GENERATED_DOC, content: null })).rejects.toThrow(/missing content/i);
    expect(generateWaiverPdf).not.toHaveBeenCalled();
  });
});

describe("fetchSignatureDataUrl", () => {
  it("returns undefined when no signature image path is present", async () => {
    const result = await fetchSignatureDataUrl({
      id: "sig-1",
      signerName: "Ada Lovelace",
      signedAt: "2026-05-19T12:00:00Z",
      ipAddress: null,
      signatureType: "typed",
    });

    expect(result).toBeUndefined();
    expect(getSignedDownloadUrl).not.toHaveBeenCalled();
  });

  it("strips 'signature-images/' prefix and returns a base64 data URL", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer,
    } as unknown as Response);

    const result = await fetchSignatureDataUrl({
      id: "sig-1",
      signerName: "Ada Lovelace",
      signedAt: "2026-05-19T12:00:00Z",
      ipAddress: null,
      signatureType: "drawn",
      signatureImagePath: "signature-images/org-1/sig-1.png",
    });

    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signature-images", "org-1/sig-1.png");
    expect(result).toMatch(/^data:image\/png;base64,/);

    fetchSpy.mockRestore();
  });
});
