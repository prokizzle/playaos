import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  document: vi.fn(),
  where: vi.fn(),
  existing: vi.fn(),
  insert: vi.fn(),
  pdf: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  target: vi.fn(),
  writable: vi.fn(),
  signer: vi.fn(),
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
// The lock order itself is covered by signing-lock.test.ts and the lock-order integration test.
vi.mock("./signing-lock", () => ({
  lockSigner: mocks.signer,
  lockSigningTarget: (tx: unknown, orgId: string, _profileId: string, target: { kind: string; eventId?: string }) =>
    mocks.writable(tx, orgId, target.kind === "annual" ? null : target.eventId),
}));
// The target lookup is mocked; existingSignatureWhere stays real so the duplicate check's SQL is asserted.
vi.mock("./event-signature", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-signature")>()),
  resolveMemberSigningTarget: mocks.target,
}));

import { ConflictError, EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { PgDialect } from "drizzle-orm/pg-core";

import { signContractDocument } from "./contract-signing";
import { NEEDS_EVENT_WAIVER } from "./event-signature";

const input = {
  orgId: "org",
  profileId: "member",
  documentId: "document",
  ipAddress: "192.0.2.1",
  userAgent: "browser",
  signature: { type: "drawn" as const, signerName: "Legal Name", dataUrl: "data:image/png;base64,aW1hZ2U=" },
  renderedEventId: null,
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
  mocks.target.mockResolvedValue({ kind: "annual" });
  mocks.writable.mockResolvedValue(undefined);
  mocks.signer.mockResolvedValue(undefined);
});
describe("strict contract signature persistence", () => {
  it("locks the signer before the document, and the target before the insert (#2358 review)", async () => {
    await signContractDocument(input);
    expect(mocks.signer).toHaveBeenCalledWith(expect.anything(), "org", "member");
    expect(mocks.signer.mock.invocationCallOrder[0]).toBeLessThan(mocks.document.mock.invocationCallOrder[0]);
    expect(mocks.writable.mock.invocationCallOrder[0]).toBeLessThan(mocks.insert.mock.invocationCallOrder[0]);
  });

  it("returns conflict and uploads nothing when the application changed before its lock (#2358 review)", async () => {
    mocks.writable.mockRejectedValue(new ConflictError("The application changed"));
    expect(await signContractDocument(input)).toEqual({
      ok: false,
      code: "conflict",
      error: "The application changed",
    });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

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

describe("strict contract signing on an event (#2358 review)", () => {
  const sqlOf = (where: unknown) => new PgDialect().sqlToQuery(where as never);
  const eventInput = { ...input, renderedEventId: "event-a" };

  it("signs an event-less document for the resolved event through the member's application", async () => {
    mocks.target.mockResolvedValue({ kind: "event_application", eventId: "event-a", applicationId: "app-a" });

    expect((await signContractDocument(eventInput)).ok).toBe(true);

    expect(mocks.target).toHaveBeenCalledWith("org", "member", undefined, "event-a", {
      admin: undefined,
      db: expect.anything(),
    });
    expect(mocks.writable).toHaveBeenCalledWith(expect.anything(), "org", "event-a");
    // The target reads run on the signing tx that holds the document lock, not the pool (#2358 review).
    expect(mocks.target.mock.calls[0][4].db).toBe(mocks.writable.mock.calls[0][0]);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "app-a" }));
    // Only a signature for event A is a duplicate there, so a legacy signature no longer blocks.
    const { sql, params } = sqlOf(mocks.existing.mock.calls[0][0].where);
    expect(sql).toContain('"document_signatures"."event_id" = $');
    expect(params).toEqual(expect.arrayContaining(["event-a", "app-a"]));
  });

  it.each([
    [{ kind: "event_unavailable" }, { code: "not_found", error: "Event not found" }],
    [{ kind: "needs_event_waiver" }, { code: "validation", error: NEEDS_EVENT_WAIVER }],
  ])("refuses %o before building or uploading anything", async (target, refusal) => {
    mocks.target.mockResolvedValue(target);

    expect(await signContractDocument(eventInput)).toEqual({ ok: false, ...refusal });
    expect(mocks.pdf).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rethrows an archived event's refusal instead of reporting a 500", async () => {
    mocks.target.mockResolvedValue({ kind: "event_document", eventId: "event-a" });
    mocks.writable.mockRejectedValue(new EventReadOnlyError("event-a"));

    await expect(signContractDocument(eventInput)).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
