import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ document: vi.fn(), signature: vi.fn(), org: vi.fn(), signed: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: mocks.document },
      documentSignatures: { findFirst: mocks.signature },
      organizations: { findFirst: mocks.org },
    },
  },
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  getSignedDownloadUrl: mocks.signed,
  createSignedUploadUrl: vi.fn(),
  deleteFile: vi.fn(),
}));

import {
  getContractSections,
  renderDocumentContract,
  signatureDownloadUrl,
  sourceDocumentDownloadUrl,
  validateDocumentFilePath,
} from "./admin";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.signed.mockResolvedValue("signed");
});
const dialect = new PgDialect();
describe("document tenant and ownership boundaries", () => {
  it("only signs member source URLs for active published files in their camp", async () => {
    mocks.document.mockResolvedValue({ id: "doc" });
    await sourceDocumentDownloadUrl({ orgId: "org", filePath: "path", admin: false, download: true });
    const where = dialect.sqlToQuery(mocks.document.mock.calls[0][0].where);
    expect(where.params).toEqual(expect.arrayContaining(["org", "path", true]));
    expect(where.sql).toContain('"published_at" is not null');
    expect(mocks.signed).toHaveBeenCalledWith("documents", "path", 3600, { download: true });
  });
  it("scopes signature lookup to the member and camp before signing any path", async () => {
    mocks.signature.mockResolvedValue(undefined);
    await expect(
      signatureDownloadUrl({ orgId: "org", id: "signature", profileId: "member", admin: false }),
    ).rejects.toThrow("Signature not found");
    expect(dialect.sqlToQuery(mocks.signature.mock.calls[0][0].where).params).toEqual(
      expect.arrayContaining(["org", "member", "signature"]),
    );
    expect(mocks.signed).not.toHaveBeenCalled();
  });
  it("rejects foreign and traversal uploads", () => {
    expect(() => validateDocumentFilePath("other/path", "org")).toThrow();
    expect(() => validateDocumentFilePath("org/../other", "org")).toThrow();
    expect(() => validateDocumentFilePath("org/document.pdf", "org")).not.toThrow();
  });
  it("preserves explicit HTML while escaping canonical text sections", async () => {
    mocks.document.mockResolvedValue({
      content: {
        title: "Terms",
        sections: [
          { id: "a", heading: "HTML", body: "<p>Terms</p>", format: "html" },
          { id: "b", heading: "Text", body: "<plain>" },
        ],
      },
    });
    expect(await getContractSections("org", "doc")).toMatchObject([
      { bodyHtml: "<p>Terms</p>" },
      { bodyHtml: "&lt;plain&gt;" },
    ]);
  });
  it("renders migrated legal letterhead settings", async () => {
    mocks.document.mockResolvedValue({
      name: "Terms",
      content: { title: "Terms", sections: [{ id: "a", heading: "Terms", body: "Content" }] },
    });
    mocks.org.mockResolvedValue({
      name: "Camp",
      settings: {
        contractTemplate: {
          campName: "Waffles",
          legalEntity: "Waffles LLC",
          addressLines: ["Legal address"],
          footerText: "Binding terms",
        },
      },
    });
    const { html } = await renderDocumentContract("org", "doc");
    expect(html).toContain("Waffles LLC");
    expect(html).toContain("Legal address");
    expect(html).toContain("Binding terms");
  });
});
