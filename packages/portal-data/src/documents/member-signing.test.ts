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
const insertValues = vi.hoisted(() => vi.fn());
const assertEventWritable = vi.hoisted(() => vi.fn());
const resolveMemberSigningTarget = vi.hoisted(() => vi.fn());
const lockSigner = vi.hoisted(() => vi.fn());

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
// The lock order itself is covered by signing-lock.test.ts and the lock-order integration test.
vi.mock("./signing-lock", () => ({
  lockSigner: (...args: unknown[]) => lockSigner(...args),
  lockSigningTarget: (tx: unknown, orgId: string, _profileId: string, target: { kind: string; eventId?: string }) =>
    assertEventWritable(tx, orgId, target.kind === "annual" ? null : target.eventId),
}));
vi.mock("./signed-pdf", () => ({ buildSignedPdf: (...args: unknown[]) => buildSignedPdf(...args) }));
// The target lookup is mocked; existingSignatureWhere stays real so the duplicate check's SQL is asserted.
vi.mock("./event-signature", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-signature")>()),
  resolveMemberSigningTarget: (...args: unknown[]) => resolveMemberSigningTarget(...args),
}));

import { ConflictError, EventReadOnlyError } from "@playa-os/portal-infra/errors";

import { NEEDS_EVENT_WAIVER } from "./event-signature";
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
  insert.mockImplementation(() => ({
    values: (values: unknown) => {
      insertValues(values);
      return { returning: insertReturning };
    },
  }));
  assertEventWritable.mockResolvedValue(undefined);
  lockSigner.mockResolvedValue(undefined);
  resolveMemberSigningTarget.mockImplementation(async (_org, _profile, documentEventId, renderedEventId) => {
    if (documentEventId) return { kind: "event_document", eventId: documentEventId };
    return renderedEventId
      ? { kind: "event_application", eventId: renderedEventId, applicationId: "app-a" }
      : { kind: "annual" };
  });
});

describe("signMemberDocument", () => {
  it("checks the document's event inside the signing transaction", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, orgId: ORG, source: "uploaded", filePath: "x", eventId: "event-a" });
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    expect(assertEventWritable).toHaveBeenCalledWith(expect.anything(), ORG, "event-a");
  });

  it("locks the signer, then the target, before the insert (#2358 review)", async () => {
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: "event-a" });
    expect(lockSigner).toHaveBeenCalledWith(expect.anything(), ORG, PROFILE);
    const [signer] = lockSigner.mock.invocationCallOrder;
    const [event] = assertEventWritable.mock.invocationCallOrder;
    const [write] = insert.mock.invocationCallOrder;
    expect(signer).toBeLessThan(event);
    expect(event).toBeLessThan(write);
  });

  it("returns conflict, recording nothing, when the application changed before its lock (#2358 review)", async () => {
    assertEventWritable.mockRejectedValue(new ConflictError("The application changed"));
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: "event-a",
    });
    expect(res).toEqual({ ok: false, code: "conflict", error: "The application changed" });
    expect(insert).not.toHaveBeenCalled();
  });

  it("throws EventReadOnlyError for an archived event's document and records no signature", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, orgId: ORG, source: "uploaded", filePath: "x", eventId: "event-a" });
    assertEventWritable.mockRejectedValue(new EventReadOnlyError("event-a"));
    await expect(
      signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null }),
    ).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
    });
    expect(insert).not.toHaveBeenCalled();
  });

  it("signs and records the signed PDF", async () => {
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.id).toBe("sig-1");
      expect(res.value.signedPdfPath).toBe("org-1/doc-1/sig-1.pdf");
    }
  });

  it("returns not_found when the document is not in the org", async () => {
    docsFindFirst.mockResolvedValue(undefined);
    expect(
      await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null }),
    ).toEqual({
      ok: false,
      code: "not_found",
      error: "Document not found",
    });
  });

  it("returns conflict when already signed", async () => {
    sigFindFirst.mockResolvedValue({ id: "sig-1" });
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("uploads the signature image and keeps the row when PDF rendering fails", async () => {
    buildSignedPdf.mockRejectedValue(new Error("no source"));
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: null,
      signature: { dataUrl: PNG, type: "drawn" },
    });
    expect(uploadFile).toHaveBeenCalledWith(
      "signature-images",
      expect.stringMatching(new RegExp(`^${ORG}/signatures/${PROFILE}/${DOC}/[0-9a-f-]+\\.png$`)),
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
      renderedEventId: null,
      signature: { dataUrl: "", type: "drawn" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });

  it("maps a unique-violation on insert to a conflict", async () => {
    insertReturning.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("rejects a signature that is not a base64 image data URL", async () => {
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: null,
      signature: { dataUrl: "notadataurl", type: "drawn" },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("signMemberDocument on an event (playa-0i3qp.11.55)", () => {
  const EVENT_A = "event-a";
  const sqlOf = (where: unknown) => new PgDialect().sqlToQuery(where as never);

  it("signs an event-less document for the rendered event through the member's application", async () => {
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: EVENT_A });
    expect(res.ok).toBe(true);
    expect(resolveMemberSigningTarget).toHaveBeenCalledWith(ORG, PROFILE, undefined, EVENT_A, { admin: undefined });
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "app-a", userId: PROFILE }));
    expect(assertEventWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_A);
  });

  it("signs through the member's participation when there is no application (playa-0i3qp.11.106)", async () => {
    resolveMemberSigningTarget.mockResolvedValueOnce({
      kind: "event_participation",
      eventId: EVENT_A,
      participationId: "ep-a",
    });
    const res = await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: EVENT_A });
    expect(res.ok).toBe(true);
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ participationId: "ep-a", userId: PROFILE }));
    expect(insertValues).toHaveBeenCalledWith(expect.not.objectContaining({ applicationId: expect.anything() }));
    expect(assertEventWritable).toHaveBeenCalledWith(expect.anything(), ORG, EVENT_A);
  });

  it("counts only a signature for that event as a duplicate, so a legacy signature does not block", async () => {
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: EVENT_A });
    const { sql, params } = sqlOf(sigFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(sql).toContain('"document_signatures"."application_id" = $');
    expect(params).toEqual(expect.arrayContaining([EVENT_A, "app-a", PROFILE, DOC]));
  });

  it("refuses with NEEDS_EVENT_WAIVER before any upload when the member has no application to the event", async () => {
    resolveMemberSigningTarget.mockResolvedValue({ kind: "needs_event_waiver" });
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: EVENT_A,
      signature: { dataUrl: PNG, type: "drawn" },
    });
    expect(res).toEqual({ ok: false, code: "validation", error: NEEDS_EVENT_WAIVER });
    expect(sigFindFirst).not.toHaveBeenCalled();
    expect(uploadFile).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("refuses a draft event, or one the member no longer takes part in, before any upload (#2358 review)", async () => {
    resolveMemberSigningTarget.mockResolvedValue({ kind: "event_unavailable" });
    const res = await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: EVENT_A,
      signature: { dataUrl: PNG, type: "drawn" },
    });
    expect(res).toEqual({ ok: false, code: "not_found", error: "Event not found" });
    expect(uploadFile).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("passes the verified-admin exemption to the target check", async () => {
    await signMemberDocument({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: EVENT_A,
      admin: true,
    });
    expect(resolveMemberSigningTarget).toHaveBeenCalledWith(ORG, PROFILE, undefined, EVENT_A, { admin: true });
  });

  it("keeps an event document on its own event and carries no application", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, orgId: ORG, source: "uploaded", filePath: "x", eventId: EVENT_A });
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: EVENT_A });
    expect(insertValues).toHaveBeenCalledWith(expect.not.objectContaining({ applicationId: expect.anything() }));
    const { sql } = sqlOf(sigFindFirst.mock.calls[0][0].where);
    expect(sql).not.toContain('"document_signatures"."event_id"');
  });

  it("writes an annual signature with no event and no application", async () => {
    await signMemberDocument({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    expect(insertValues).toHaveBeenCalledWith(expect.not.objectContaining({ applicationId: expect.anything() }));
    expect(assertEventWritable).toHaveBeenCalledWith(expect.anything(), ORG, null);
  });
});

describe("getMemberDocumentDownloadUrl", () => {
  it("returns the source file when unsigned", async () => {
    const res = await getMemberDocumentDownloadUrl({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: null,
    });
    expect(res).toEqual({ ok: true, value: { url: "https://signed", signed: false } });
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("documents", "org-1/doc.pdf");
  });

  it("returns the signed PDF when signed", async () => {
    sigFindFirst.mockResolvedValue({ signedPdfPath: "org-1/doc-1/sig-1.pdf" });
    const res = await getMemberDocumentDownloadUrl({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: null,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.signed).toBe(true);
    expect(getSignedDownloadUrl).toHaveBeenCalledWith("signed-pdfs", "org-1/doc-1/sig-1.pdf");
  });

  it.each([
    ["the requested event on an event-less document", null, "event-a", "event-a"],
    ["the document's own event", "event-doc", null, "event-doc"],
  ])("selects the signature for %s (#2358 review)", async (_label, documentEventId, renderedEventId, expected) => {
    docsFindFirst.mockResolvedValue({ id: DOC, filePath: "org-1/doc.pdf", eventId: documentEventId });
    await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId });
    const { sql, params } = new PgDialect().sqlToQuery(sigFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(params).toContain(expected);
  });

  it("counts an embed signature on the member's application as theirs (#2358 review)", async () => {
    docsFindFirst.mockResolvedValue({ id: DOC, filePath: "org-1/doc.pdf", eventId: null });
    await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: "event-a" });
    const { sql, params } = new PgDialect().sqlToQuery(sigFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"document_signatures"."user_id" is null');
    expect(sql).toContain("member_app.user_id = $");
    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(params).toEqual(expect.arrayContaining([PROFILE, "event-a"]));
  });

  it("selects only the event-less signature on the annual path (#2358 review)", async () => {
    await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null });
    const { sql } = new PgDialect().sqlToQuery(sigFindFirst.mock.calls[0][0].where);
    expect(sql).toContain('"document_signatures"."event_id" is null');
    expect(sql).not.toContain('"signed_pdf_path"');
  });

  it("keeps any signed copy for a legacy caller with no scope, event-less first (#2358 review)", async () => {
    await getMemberDocumentDownloadUrl({ orgId: ORG, profileId: PROFILE, documentId: DOC });
    const call = sigFindFirst.mock.calls[0][0];
    const { sql } = new PgDialect().sqlToQuery(call.where);
    expect(sql).not.toContain('"document_signatures"."event_id"');
    // Only rows with a PDF, so a failed legacy PDF cannot hide another event's signed copy.
    expect(sql).toContain('"document_signatures"."signed_pdf_path" is not null');
    expect(call.orderBy).toHaveLength(3);
    expect(new PgDialect().sqlToQuery(call.orderBy[0]).sql).toContain('"document_signatures"."event_id" is not null');
  });

  it("returns not_found when the document is not in the org", async () => {
    docsFindFirst.mockResolvedValue(undefined);
    const res = await getMemberDocumentDownloadUrl({
      orgId: ORG,
      profileId: PROFILE,
      documentId: DOC,
      renderedEventId: null,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

it.each(["sign", "download"])("%s only selects published active documents in the acting camp", async (operation) => {
  const input = { orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null };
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
    const input = { orgId: ORG, profileId: PROFILE, documentId: DOC, renderedEventId: null };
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
  const input = { orgId: ORG, profileId: PROFILE, documentId: DOC, admin: true, renderedEventId: null };
  if (operation === "sign") await signMemberDocument(input);
  else await getMemberDocumentDownloadUrl(input);
  const { sql } = new PgDialect().sqlToQuery(docsFindFirst.mock.calls[0][0].where);
  expect(sql).not.toContain('"event_participations"');
});
