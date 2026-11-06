import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  document: vi.fn(),
  where: vi.fn(),
  existing: vi.fn(),
  insert: vi.fn(),
  pdf: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (run: (tx: unknown) => unknown) =>
      run({
        select: () => ({
          from: () => ({
            where: (where: unknown) => {
              mocks.where(where);
              return { for: mocks.document };
            },
          }),
        }),
        query: { documentSignatures: { findFirst: mocks.existing } },
        insert: () => ({ values: mocks.insert }),
      }),
  },
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: mocks.upload,
  deleteFile: mocks.remove,
  getSignedDownloadUrl: vi.fn(),
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./admin", () => ({ renderDocumentContract: async () => ({ html: "<p>Agreed terms</p>" }) }));
vi.mock("./contract-pdf", () => ({ buildContractSignedPdf: mocks.pdf }));

import { PgDialect } from "drizzle-orm/pg-core";

import { signContractDocument } from "./contract-signing";

const input = {
  orgId: "org",
  profileId: "member",
  documentId: "document",
  ipAddress: "192.0.2.1",
  userAgent: "browser",
  signature: { type: "drawn" as const, signerName: "Legal Name", dataUrl: "data:image/png;base64,aW1hZ2U=" },
};
beforeEach(() => {
  vi.resetAllMocks();
  mocks.document.mockResolvedValue([
    { name: "Contract", content: "<p>Agreed terms</p>", filePath: null, externalUrl: null },
  ]);
  mocks.existing.mockResolvedValue(null);
  mocks.pdf.mockResolvedValue(new Uint8Array([1]));
  mocks.upload.mockResolvedValue({});
  mocks.remove.mockResolvedValue(undefined);
  mocks.insert.mockResolvedValue(undefined);
});
describe("strict contract signature persistence", () => {
  it("stores rendered evidence and browser audit only after both files exist", async () => {
    expect((await signContractDocument(input)).ok).toBe(true);
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org",
        userId: "member",
        signedContent: "<p>Agreed terms</p>",
        ipAddress: "192.0.2.1",
        userAgent: "browser",
      }),
    );
    expect(mocks.insert.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.upload.mock.invocationCallOrder[1]);
  });
  it("does not persist or upload if PDF generation fails", async () => {
    mocks.pdf.mockRejectedValue(new Error("PDF failed"));
    expect(await signContractDocument(input)).toMatchObject({ ok: false, code: "internal" });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("cleans the signature image when PDF upload fails", async () => {
    mocks.upload.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("storage failed"));
    expect(await signContractDocument(input)).toMatchObject({ ok: false, code: "internal" });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledWith("signature-images", expect.stringContaining("org/signatures/member/"));
  });
  it("cleans both assets if a concurrent signature wins the unique constraint", async () => {
    mocks.insert.mockRejectedValue({ code: "23505" });
    expect(await signContractDocument(input)).toMatchObject({ ok: false, code: "conflict" });
    expect(mocks.remove).toHaveBeenCalledTimes(2);
  });
  it("does not reveal unavailable tenant documents or overwrite existing signatures", async () => {
    mocks.document.mockResolvedValueOnce([]);
    expect(await signContractDocument(input)).toMatchObject({ ok: false, code: "not_found" });
    mocks.existing.mockResolvedValue({ id: "old" });
    expect(await signContractDocument(input)).toMatchObject({ ok: false, code: "conflict" });
    expect(mocks.upload).not.toHaveBeenCalled();
  });
  it("signs only annual documents or those of a published event the member takes part in", async () => {
    await signContractDocument(input);
    const { sql } = new PgDialect().sqlToQuery(mocks.where.mock.calls[0][0]);
    expect(sql).toContain('"event_participations"');
    await signContractDocument({ ...input, admin: true });
    expect(new PgDialect().sqlToQuery(mocks.where.mock.calls[1][0]).sql).not.toContain('"event_participations"');
  });
});
