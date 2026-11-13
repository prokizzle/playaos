import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  document: vi.fn(),
  signature: vi.fn(),
  org: vi.fn(),
  signed: vi.fn(),
  vars: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: mocks.document },
      documentSignatures: { findFirst: mocks.signature },
      organizations: { findFirst: mocks.org },
    },
  },
}));
vi.mock("../waivers/vars", () => ({ getWaiverVars: mocks.vars }));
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
  mocks.vars.mockResolvedValue({ campName: "Canonical Camp", eventYear: 2027 });
});
const dialect = new PgDialect();
describe("document tenant and ownership boundaries", () => {
  it("only signs member source URLs for active published files in their camp", async () => {
    mocks.document.mockResolvedValue({ id: "doc" });
    await sourceDocumentDownloadUrl({
      orgId: "org",
      filePath: "path",
      admin: false,
      profileId: "member",
      download: true,
    });
    const where = dialect.sqlToQuery(mocks.document.mock.calls[0][0].where);
    expect(where.params).toEqual(expect.arrayContaining(["org", "path", true]));
    expect(where.sql).toContain('"published_at" is not null');
    expect(where.sql).toContain('"documents"."event_id" is null');
    expect(where.sql).toContain('"event_participations"');
    expect(where.sql).toContain("member_ev.status = 'published'");
    expect(where.params).toEqual(expect.arrayContaining(["member", "pending", "confirmed"]));
    expect(where.params).not.toContain("cancelled");
    expect(mocks.signed).toHaveBeenCalledWith("documents", "path", 3600, { download: true });
  });
  it("also lets a member download a past resource of an event they took part in, with no year bound", async () => {
    mocks.document.mockResolvedValue({ id: "doc" });
    await sourceDocumentDownloadUrl({ orgId: "org", filePath: "path", admin: false, profileId: "member" });
    const where = dialect.sqlToQuery(mocks.document.mock.calls[0][0].where);
    // The Past list's rule, so a listed past resource always downloads (playa-0i3qp.11.2.68).
    expect(where.sql).toContain("past_ev.status in ('published', 'archived')");
    expect(where.params).toContain("resource");
    expect(where.sql).not.toContain("past_ev.id <>");
  });
  it("refuses a member download the rule does not cover without signing a URL", async () => {
    mocks.document.mockResolvedValue(undefined);
    await expect(
      sourceDocumentDownloadUrl({ orgId: "org", filePath: "path", admin: false, profileId: "outsider" }),
    ).rejects.toThrow("Document not found");
    expect(mocks.signed).not.toHaveBeenCalled();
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
  // playa-0i3qp.11.138: a draft event's signature is the unknown id's 404 for a member, not for an admin.
  it("hides a member's signature for a draft event, by its own event or its document's", async () => {
    mocks.signature.mockResolvedValue(undefined);
    await expect(
      signatureDownloadUrl({ orgId: "org", id: "signature", profileId: "member", admin: false }),
    ).rejects.toThrow("Signature not found");
    const member = dialect.sqlToQuery(mocks.signature.mock.calls[0][0].where).sql;
    expect(member).toContain("sig_ev.status = 'draft'");
    expect(member).toContain('sig_ev.id = "document_signatures"."event_id"');
    expect(member).toContain("sig_doc.event_id");

    mocks.signature.mockResolvedValue(undefined);
    await expect(
      signatureDownloadUrl({ orgId: "org", id: "signature", profileId: "admin", admin: true }),
    ).rejects.toThrow("Signature not found");
    expect(dialect.sqlToQuery(mocks.signature.mock.calls[1][0].where).sql).not.toContain("sig_ev");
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
      year: 2027,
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

it.each([
  "<p>{{campName}} agrees for {{eventYear}}</p>",
  { title: "Agreement", sections: [{ id: "terms", heading: "{{campName}} terms", body: "For {{eventYear}}" }] },
])("uses canonical legal variables in the strict signed-PDF source (%j)", async (content) => {
  mocks.document.mockResolvedValue({ name: "Agreement", year: 2027, content });
  mocks.org.mockResolvedValue({ name: "Canonical Camp", settings: {} });
  const { html } = await renderDocumentContract("org", "doc");
  expect(html).toContain("Canonical Camp");
  expect(html).toContain("2027");
  expect(html).not.toContain("{{");
  expect(mocks.vars).toHaveBeenCalledWith("org", { kind: "annual", year: 2027 });
});

it.each([
  "<p>{{campName}} for {{eventYear}}</p>",
  { title: "Rules", sections: [{ id: "a", heading: "Rules", body: "{{campName}} for {{eventYear}}" }] },
])("renders {{eventYear}} as the given placement year, over the stored year (%j)", async (content) => {
  mocks.document.mockResolvedValue({ name: "Rules", year: 2024, content });
  mocks.org.mockResolvedValue({ name: "Camp", settings: {} });
  mocks.vars.mockResolvedValue({ campName: "Canonical Camp", eventYear: 2024 });
  const { html } = await renderDocumentContract("org", "doc", { eventYear: 2026 });
  expect(html).toContain("2026");
  expect(html).not.toContain("2024");
  expect(html).toContain("Canonical Camp");
});

it("preserves template placeholders when loading editable contract sections", async () => {
  mocks.document.mockResolvedValue({
    year: 2027,
    content: { title: "Terms", sections: [{ id: "a", heading: "{{campName}} terms", body: "For {{eventYear}}" }] },
  });
  expect(await getContractSections("org", "doc")).toMatchObject([
    { title: "{{campName}} terms", bodyHtml: "For {{eventYear}}" },
  ]);
  expect(mocks.vars).not.toHaveBeenCalled();
});

it("rejects malformed structured content before rendering a signed-PDF source", async () => {
  mocks.document.mockResolvedValue({ name: "Broken", year: 2027, content: { sections: [] } });
  mocks.org.mockResolvedValue({ name: "Camp", settings: {} });
  await expect(renderDocumentContract("org", "doc")).rejects.toThrow("Invalid document content");
});
