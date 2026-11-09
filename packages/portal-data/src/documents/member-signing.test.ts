import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { docsFindFirst, sigFindFirst, insertReturning, updateWhere, uploadFile, getSignedDownloadUrl, buildSignedPdf } =
  vi.hoisted(() => ({
    docsFindFirst: vi.fn(),
    sigFindFirst: vi.fn(),
    insertReturning: vi.fn(),
    updateWhere: vi.fn(),
    uploadFile: vi.fn(),
    getSignedDownloadUrl: vi.fn(),
    buildSignedPdf: vi.fn(),
  }));
const insert = vi.hoisted(() => vi.fn());
const assertEventWritable = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      documents: { findFirst: docsFindFirst },
      documentSignatures: { findFirst: sigFindFirst },
    },
    insert: (...args: unknown[]) => insert(...args),
    transaction: (run: (tx: unknown) => unknown) => run({ insert: (...args: unknown[]) => insert(...args) }),
    update: () => ({ set: () => ({ where: updateWhere }) }),
  },
}));

vi.mock("@playa-os/portal-infra/storage/client", () => ({
  uploadFile: (...args: unknown[]) => uploadFile(...args),
  getSignedDownloadUrl: (...args: unknown[]) => getSignedDownloadUrl(...args),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../org/event-writable", () => ({
  assertEventWritable: (...args: unknown[]) => assertEventWritable(...args),
}));
vi.mock("./signed-pdf", () => ({ buildSignedPdf: (...args: unknown[]) => buildSignedPdf(...args) }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { getMemberDocumentDownloadUrl, signMemberDocument } from "./member-signing";

const ORG = "org-1";
const PROFILE = "user-1";
const DOC = "doc-1";
const PNG = "data:image/png;base64,iVBORw0KGgo=";

beforeEach(() => {
  vi.clearAllMocks();
  docsFindFirst.mockResolvedValue({
    id: DOC,
    orgId: ORG,
    source: "uploaded",
    filePath: "org-1/doc.pdf",
    content: null,
  });
  sigFindFirst.mockResolvedValue(undefined);
  insertReturning.mockResolvedValue([{ id: "sig-1", signedAt: "2026-01-01T00:00:00.000Z" }]);
  updateWhere.mockResolvedValue(undefined);
  uploadFile.mockResolvedValue({ path: "x" });
  buildSignedPdf.mockResolvedValue({ pdfPath: "org-1/doc-1/sig-1.pdf" });
  getSignedDownloadUrl.mockResolvedValue("https://signed");
  insert.mockImplementation(() => ({ values: () => ({ returning: insertReturning }) }));
  assertEventWritable.mockResolvedValue(undefined);
});

describe("signMemberDocument", () => {
  it("checks the document's event inside the signing transaction", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, orgId: ORG, source: "uploaded", filePath: "x", eventId: "event-a" });
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(assertEventWritable).toHaveBeenCalledWith(expect.anything(), ORG, "event-a");
  });

  it("throws EventReadOnlyError for an archived event's document and records no signature", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, orgId: ORG, source: "uploaded", filePath: "x", eventId: "event-a" });
    assertEventWritable.mockRejectedValue(new EventReadOnlyError("event-a"));
    await expect(signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC })).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it("signs and records the signed PDF", async () => {
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.id).toBe("sig-1");
      expect(res.value.signedPdfPath).toBe("org-1/doc-1/sig-1.pdf");
    }
  });

  it("returns not_found when the document is not in the org", async () => {
    docsFindFirst.mockResolvedValue(undefined);
    expect(await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC })).toEqual({
      ok: false,
      code: "not_found",
      error: "Document not found",
    });
  });

  it("returns conflict when already signed", async () => {
    sigFindFirst.mockResolvedValue({ id: "sig-1" });
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("uploads the signature image and keeps the row when PDF rendering fails", async () => {
    buildSignedPdf.mockRejectedValue(new Error("no source"));
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      signature: { dataUrl: PNG, type: "drawn" },
    });
    expect(uploadFile).toHaveBeenCalledWith(
      "signature-images",
      expect.stringMatching(new RegExp(`^${ORG}/signatures/${PROFILE}/[0-9a-f-]+\\.png$`)),
      expect.any(Buffer),
      "image/png",
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.signedPdfPath).toBeNull();
  });

  it("rejects an explicitly empty signature data URL", async () => {
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      signature: { dataUrl: "", type: "drawn" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });

  it("maps a unique-violation on insert to a conflict", async () => {
    insertReturning.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("rejects a signature that is not a base64 image data URL", async () => {
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      signature: { dataUrl: "notadataurl", type: "drawn" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("getMemberDocumentDownloadUrl", () => {
  it("returns the source file when unsigned", async () => {
    const res = await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res).toEqual({ ok: true, value: { url: "https://signed", signed: false } });
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc.pdf");
  });

  it("returns the signed PDF when signed", async () => {
    sigFindFirst.mockResolvedValue({ signedPdfPath: "org-1/doc-1/sig-1.pdf" });
    const res = await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.signed).toBe(true);
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signed-pdfs", "org-1/doc-1/sig-1.pdf");
  });

  it("returns not_found when the document is not in the org", async () => {
    docsFindFirst.mockResolvedValue(undefined);
    const res = await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

it.each(["sign", "download"])("%s only selects published active documents in the acting camp", async (operation) => {
  const input = { orgId: ORG, profileId: PROFILE, documentId: DOC };
  if (operation === "sign") await signMemberDocument(input);
  else await getMemberDocumentDownloadUrl(input);
  const { sql, params } = new PgDialect().sqlToQuery(docsFindFirst.mock.calls[0][0].where);
  expect(sql).toContain('"documents"."published_at" is not null');
  expect(sql).toContain('"documents"."is_active"');
  expect(params).toEqual(expect.arrayContaining([ORG, DOC, true]));
});

it.each(["sign", "download"])(
  "%s only annual documents or those of a published event the member takes part in",
  async (operation) => {
    const input = { orgId: ORG, profileId: PROFILE, documentId: DOC };
    if (operation === "sign") await signMemberDocument(input);
    else await getMemberDocumentDownloadUrl(input);
    const { sql, params } = new PgDialect().sqlToQuery(docsFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"documents"."event_id" is null');
    expect(sql).toContain('"event_participations"');
    expect(sql).toContain("member_ev.status = 'published'");
    expect(params).toEqual(expect.arrayContaining([PROFILE, "confirmed"]));
    expect(params).not.toContain("declined");
  },
);

it.each(["sign", "download"])("%s skips the participation gate for a verified admin", async (operation) => {
  const input = { orgId: ORG, profileId: PROFILE, documentId: DOC, admin: true };
  if (operation === "sign") await signMemberDocument(input);
  else await getMemberDocumentDownloadUrl(input);
  const { sql } = new PgDialect().sqlToQuery(docsFindFirst.mock.calls[0][0].where);
  expect(sql).not.toContain('"event_participations"');
});
