import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The id-keyed document writes refuse an archived event's rows (ADR-132): toggleDocumentActive,
 * updateDocument, deleteDocument and deleteSignature (the signature's document's event). The row
 * lookups are stubbed here and covered in lib/row-event-writable.test.ts; deleteDocument hands the
 * document it already loads to assertDocumentDeletable, which also checks the document's signatures.
 * Nothing may be written, nor any file removed from storage, when the check refuses.
 */

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockAssertDocumentWritable: vi.fn(),
  mockAssertSignatureWritable: vi.fn(),
  mockAssertDocumentDeletable: vi.fn(),
  mockFindFirst: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
  mockDeleteFile: vi.fn(),
  mockAdminDocuments: vi.fn(),
  mockMemberDocuments: vi.fn(),
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: h.mockRequireAdminContext,
  requireOrgContext: h.mockRequireAdminContext,
}));
vi.mock("@/lib/request-event-context", () => ({ resolveRenderedAdminEvent: vi.fn() }));
vi.mock("@/lib/row-event-writable", () => ({
  assertDocumentWritable: h.mockAssertDocumentWritable,
  assertSignatureWritable: h.mockAssertSignatureWritable,
  assertDocumentDeletable: h.mockAssertDocumentDeletable,
}));
vi.mock("@playa-os/portal-infra/storage/client", () => ({
  deleteFile: h.mockDeleteFile,
  getSignedDownloadUrl: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { documents: { findFirst: h.mockFindFirst } },
    update: h.mockUpdate,
    delete: h.mockDelete,
  },
}));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminDocuments: h.mockAdminDocuments, memberDocuments: h.mockMemberDocuments },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";

import { deleteDocument, deleteSignature, toggleDocumentActive, updateDocument } from "./actions";

const CTX = {
  orgId: "org-1",
  profileId: "admin-1",
  userId: "admin-1",
  supabaseUserId: "sb-1",
  role: "admin",
  email: "admin@test.com",
};
const READ_ONLY = { success: false, error: EventReadOnlyError.MESSAGE, code: "EVENT_READ_ONLY" };

beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.mockRequireAdminContext.mockResolvedValue(CTX);
  h.mockAssertDocumentWritable.mockResolvedValue(undefined);
  h.mockAssertSignatureWritable.mockResolvedValue(undefined);
  h.mockAssertDocumentDeletable.mockResolvedValue(undefined);
  h.mockUpdate.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue([]) }) });
  h.mockDelete.mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
});

describe("toggleDocumentActive / updateDocument on an archived event", () => {
  const cases: [string, () => ReturnType<typeof updateDocument>][] = [
    ["toggleDocumentActive", () => toggleDocumentActive("doc-1", true)],
    ["updateDocument", () => updateDocument("doc-1", { name: "Waiver", description: null })],
  ];

  it.each(cases)("%s refuses with EVENT_READ_ONLY and updates nothing", async (_name, run) => {
    h.mockAssertDocumentWritable.mockRejectedValue(new EventReadOnlyError());

    const result = await run();

    expect(result).toEqual(READ_ONLY);
    expect(h.mockAssertDocumentWritable).toHaveBeenCalledWith("org-1", "doc-1");
    expect(h.mockUpdate).not.toHaveBeenCalled();
    expect(h.mockAdminDocuments).not.toHaveBeenCalled();
  });

  it.each(cases)("%s still updates an annual or published event's document", async (_name, run) => {
    const result = await run();

    expect(result.success).toBe(true);
    expect(h.mockAssertDocumentWritable).toHaveBeenCalledWith("org-1", "doc-1");
    expect(h.mockUpdate).toHaveBeenCalledOnce();
  });
});

describe("deleteDocument on an archived event", () => {
  it.each([
    ["an archived event's document", "event-archived"],
    ["a reusable document holding an archived event's signatures", null],
  ])("refuses %s before the storage delete and deletes no row", async (_label, eventId) => {
    h.mockFindFirst.mockResolvedValue({ filePath: "org-1/waiver.pdf", eventId });
    h.mockAssertDocumentDeletable.mockRejectedValue(new EventReadOnlyError());

    const result = await deleteDocument("doc-1");

    expect(result).toEqual(READ_ONLY);
    expect(h.mockAssertDocumentDeletable).toHaveBeenCalledWith("org-1", "doc-1", eventId);
    expect(h.mockDeleteFile).not.toHaveBeenCalled();
    expect(h.mockDelete).not.toHaveBeenCalled();
    expect(h.mockAdminDocuments).not.toHaveBeenCalled();
  });

  it("loads the document's event in the same org-scoped lookup", async () => {
    h.mockFindFirst.mockResolvedValue({ filePath: null, eventId: "event-a" });

    await deleteDocument("doc-1");

    expect(h.mockFindFirst).toHaveBeenCalledOnce();
    expect(h.mockFindFirst.mock.calls[0]?.[0]).toMatchObject({ columns: { filePath: true, eventId: true } });
  });

  it.each([
    ["an annual", null],
    ["a published event's", "event-a"],
  ])("still deletes %s document", async (_label, eventId) => {
    h.mockFindFirst.mockResolvedValue({ filePath: "org-1/doc.pdf", eventId });

    const result = await deleteDocument("doc-1");

    expect(result.success).toBe(true);
    expect(h.mockAssertDocumentDeletable).toHaveBeenCalledWith("org-1", "doc-1", eventId);
    expect(h.mockDeleteFile).toHaveBeenCalledWith("documents", "org-1/doc.pdf");
    expect(h.mockDelete).toHaveBeenCalledTimes(3);
  });
});

describe("deleteSignature on an archived event's document", () => {
  it("refuses with EVENT_READ_ONLY and deletes nothing", async () => {
    h.mockAssertSignatureWritable.mockRejectedValue(new EventReadOnlyError());

    const result = await deleteSignature("sig-1");

    expect(result).toEqual(READ_ONLY);
    expect(h.mockAssertSignatureWritable).toHaveBeenCalledWith("org-1", "sig-1");
    expect(h.mockDelete).not.toHaveBeenCalled();
    expect(h.mockAdminDocuments).not.toHaveBeenCalled();
    expect(h.mockMemberDocuments).not.toHaveBeenCalled();
  });

  it("still deletes a signature on an annual or published event's document", async () => {
    const result = await deleteSignature("sig-1");

    expect(result.success).toBe(true);
    expect(h.mockDelete).toHaveBeenCalledOnce();
  });
});
