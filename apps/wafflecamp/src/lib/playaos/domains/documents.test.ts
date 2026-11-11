import type { AdminCampDocument, AdminDocumentSignature, PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildDocumentsDomain } from "./documents";

const document: AdminCampDocument = {
  id: "doc-1",
  orgId: "org-1",
  name: "Waiver",
  description: null,
  documentType: "required",
  content: "<p>Terms</p>",
  filePath: "docs/waiver.pdf",
  deadline: null,
  isActive: null,
  requiresEsignature: true,
  year: 2026,
  publishedAt: null,
  createdAt: null,
  updatedAt: null,
  signatureCount: 3,
};

const signature: AdminDocumentSignature = {
  id: "sig-1",
  documentId: "doc-1",
  signedAt: "2026-06-01T00:00:00Z",
  signedPdfPath: null,
  signatureImagePath: "signatures/sig-1.png",
  signerName: "Ada Member",
  profile: { id: "member-1", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", playaName: "Countess" },
};

const AUDIT = { ipAddress: "192.0.2.1", userAgent: "test-agent" };

function fakeClient(client: Record<string, unknown>): () => PlayaOSClient {
  return () => client as unknown as PlayaOSClient;
}

describe("documents domain — PlayaOS backend", () => {
  it("uses the API active year even when the caller supplies an older calendar year", async () => {
    const list = vi.fn().mockResolvedValue([{ ...document, year: 2030 }]);
    const membersList = vi.fn().mockResolvedValue({ data: [], nextCursor: null, total: 42 });
    const domain = buildDocumentsDomain(fakeClient({ documents: { list }, members: { list: membersList } }), "playaos");

    await expect(domain.listForYear(2026)).resolves.toEqual([
      {
        id: "doc-1",
        name: "Waiver",
        description: null,
        document_type: "required",
        deadline: null,
        is_active: true,
        file_path: "docs/waiver.pdf",
        html_content: "<p>Terms</p>",
        signed_count: 3,
        total_members: 42,
      },
    ]);
    expect(list).toHaveBeenCalledWith({ activeYear: true });
    expect(membersList).toHaveBeenCalledWith({ statuses: "active", limit: 1 });
  });

  it("maps detail document fields and declines to coerce JSON content into HTML", async () => {
    const get = vi.fn().mockResolvedValue({ ...document, content: { blocks: [] } });
    const domain = buildDocumentsDomain(fakeClient({ documents: { get } }), "playaos");

    await expect(domain.getById("doc-1")).resolves.toMatchObject({
      id: "doc-1",
      html_content: null,
      external_url: null,
      documenso_template_id: null,
    });
  });

  it("paginates active members and signature reads, preserving signature image path", async () => {
    const membersList = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ id: "member-1", name: "Ada", email: "ada@example.com" }],
        nextCursor: "next",
        total: 2,
      })
      .mockResolvedValueOnce({ data: [{ id: "member-2", name: "Grace", email: null }], nextCursor: null, total: 2 });
    const listSignatures = vi
      .fn()
      .mockResolvedValueOnce({ data: [signature], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [{ ...signature, id: "sig-2" }], nextCursor: null });
    const domain = buildDocumentsDomain(
      fakeClient({ documents: { listSignatures }, members: { list: membersList } }),
      "playaos",
    );

    await expect(domain.listActiveMembers()).resolves.toHaveLength(2);
    await expect(domain.listSignatures({ documentId: "doc-1" })).resolves.toMatchObject([
      {
        id: "sig-1",
        user_id: "member-1",
        legal_name: "Ada Member",
        member_name: "Ada Lovelace",
        signature_image_path: "signatures/sig-1.png",
      },
      { id: "sig-2" },
    ]);
    expect(listSignatures).toHaveBeenNthCalledWith(2, { documentId: "doc-1", limit: 100, cursor: "next" });
  });
});

describe("document writes — PlayaOS", () => {
  it("preserves authored content, external source and active publication on create", async () => {
    const create = vi.fn().mockResolvedValue({ id: "doc" });
    const domain = buildDocumentsDomain(() => ({ documents: { create } }) as unknown as PlayaOSClient, "playaos");
    await domain.createDocument({
      name: "Guide",
      document_type: "resource",
      external_url: "https://example.com/guide",
      deadline: "2027-06-01",
    });
    expect(create.mock.calls[0]?.[0]).not.toHaveProperty("year");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Guide",
        type: "resource",
        externalUrl: "https://example.com/guide",
        deadline: "2027-06-01",
        isActive: true,
      }),
    );
  });

  it("signs in the event the documents page resolved to, with no unscoped gates() lookup (#2364 review)", async () => {
    // The configured year has two events and the member takes part in one: the page resolves that
    // event for them, while an unscoped members.gates() would be 409. The client has no `members`,
    // so any gates() call would throw.
    const memberPage = vi.fn().mockResolvedValue({
      defaultLegalName: "Ada Member",
      documents: [],
      pastYearGroups: [],
      eventId: "event-a",
    });
    const sign = vi.fn().mockResolvedValue({ id: "signature-1" });
    const domain = buildDocumentsDomain(
      () => ({ documents: { memberPage, sign } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const page = await domain.getMemberPage(2027, "legacy-member");
    expect(page.eventId).toBe("event-a");
    await expect(
      domain.sign("doc", "data:image/png;base64,aA==", "Legal Name", "legacy-member", AUDIT, page.eventId),
    ).resolves.toBe("signature-1");
    expect(memberPage).toHaveBeenCalledWith({});
    expect(sign).toHaveBeenCalledWith("doc", expect.objectContaining({ eventId: "event-a" }));
  });

  it("requests strict signature artifact generation, retaining legal name and browser audit", async () => {
    const sign = vi.fn().mockResolvedValue({ id: "signature-1" });
    const domain = buildDocumentsDomain(() => ({ documents: { sign } }) as unknown as PlayaOSClient, "playaos");
    const audit = { ipAddress: "192.0.2.1", userAgent: "test-agent" };
    await expect(domain.sign("doc", "data:image/png;base64,aA==", "Legal Name", "legacy-member", audit)).resolves.toBe(
      "signature-1",
    );
    expect(sign).toHaveBeenCalledWith("doc", {
      signature: { dataUrl: "data:image/png;base64,aA==", type: "drawn", signerName: "Legal Name" },
      strict: true,
      audit,
    });
  });

  it("downloads source by validated path and signed copy by signature ID", async () => {
    const sourceDownloadUrl = vi.fn().mockResolvedValue({ url: "https://storage.example/source" });
    const signatureDownloadUrl = vi
      .fn()
      .mockResolvedValue({ url: "https://storage.example/signed", fileName: "Guide.pdf" });
    const domain = buildDocumentsDomain(
      () => ({ documents: { sourceDownloadUrl, signatureDownloadUrl } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.sourceDownloadUrl("org/guide.pdf", { download: true });
    await expect(domain.signedCopyUrl("sig", "legacy-member")).resolves.toEqual({
      url: "https://storage.example/signed",
    });
    expect(sourceDownloadUrl).toHaveBeenCalledWith({ filePath: "org/guide.pdf", download: true });
    expect(signatureDownloadUrl).toHaveBeenCalledWith("sig");
  });

  it("preserves section order and delegates rendering/storage deletion upstream", async () => {
    const saveSections = vi.fn().mockResolvedValue({});
    const renderContract = vi.fn().mockResolvedValue({ html: "<p>Contract</p>" });
    const deleteSignature = vi.fn().mockResolvedValue({});
    const remove = vi.fn().mockResolvedValue({});
    const domain = buildDocumentsDomain(
      () =>
        ({ documents: { saveSections, renderContract, deleteSignature, delete: remove } }) as unknown as PlayaOSClient,
      "playaos",
    );
    const sections = [{ title: "Terms", bodyHtml: "<p>Terms</p>", sortOrder: 0 }];
    await domain.saveDocumentSections("doc", sections);
    await expect(domain.getRenderedContract("doc")).resolves.toEqual({ html: "<p>Contract</p>" });
    await domain.deleteSignature("sig");
    await domain.deleteDocument("doc");
    expect(saveSections).toHaveBeenCalledWith("doc", { sections });
    expect(deleteSignature).toHaveBeenCalledWith("sig");
    expect(remove).toHaveBeenCalledWith("doc");
  });
});

describe("member documents page — PlayaOS", () => {
  it("keeps own signed status, rendered section HTML and prior-year resources", async () => {
    const memberPage = vi.fn().mockResolvedValue({
      defaultLegalName: "Ada Member",
      documents: [
        {
          id: "doc",
          name: "Contract",
          description: null,
          documentType: "required",
          deadline: null,
          filePath: null,
          externalUrl: null,
          htmlContent: "<h1>Section contract</h1>",
          signatureId: "sig",
          isSigned: true,
          signedAt: "2027-01-01",
        },
      ],
      pastYearGroups: [
        {
          year: 2026,
          documents: [
            {
              id: "past",
              name: "Guide",
              description: null,
              filePath: "org/guide.pdf",
              externalUrl: null,
              htmlContent: "<p>Old guide</p>",
              eventId: "ev-2026",
              eventName: "Burn 2026",
            },
          ],
        },
      ],
    });
    const domain = buildDocumentsDomain(() => ({ documents: { memberPage } }) as unknown as PlayaOSClient, "playaos");
    await expect(domain.getMemberPage(2027, "legacy-member")).resolves.toMatchObject({
      defaultLegalName: "Ada Member",
      requiredDocuments: [{ html_content: "<h1>Section contract</h1>", signature_id: "sig", is_signed: true }],
      pastYearGroups: [
        {
          year: 2026,
          documents: [
            {
              file_path: "org/guide.pdf",
              html_content: "<p>Old guide</p>",
              event_id: "ev-2026",
              event_name: "Burn 2026",
            },
          ],
        },
      ],
    });
    expect(memberPage).toHaveBeenCalledWith({});
  });
});
