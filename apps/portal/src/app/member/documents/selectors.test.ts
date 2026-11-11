import { describe, expect, it } from "vitest";

import {
  type ActiveDocumentRow,
  groupPastDocumentsByYear,
  type PastDocumentRow,
  type SignatureRow,
  selectRequiredDocuments,
  selectResourceDocuments,
  toMemberDocuments,
} from "./selectors";

function activeRow(overrides: Partial<ActiveDocumentRow> = {}): ActiveDocumentRow {
  return {
    id: "doc-1",
    name: "Waiver",
    description: "A waiver",
    documentType: "waiver",
    deadline: null,
    filePath: "/path/waiver.pdf",
    content: null,
    requiresEsignature: true,
    ...overrides,
  };
}

describe("toMemberDocuments", () => {
  it("maps rows to DocumentList items and joins signatures by id", () => {
    const rows = [activeRow({ id: "a" }), activeRow({ id: "b" })];
    const signatures: SignatureRow[] = [{ documentId: "a", signedAt: "2026-01-01T00:00:00Z" }];

    const result = toMemberDocuments(rows, signatures);

    expect(result[0]).toEqual({
      id: "a",
      name: "Waiver",
      description: "A waiver",
      document_type: "waiver",
      deadline: null,
      file_path: "/path/waiver.pdf",
      content: null,
      is_signed: true,
      signed_at: "2026-01-01T00:00:00Z",
      requires_esignature: true,
      signature_id: null,
      signed_pdf_path: null,
      prior_signed_at: null,
      sign_unavailable_reason: null,
    });
    expect(result[1].is_signed).toBe(false);
    expect(result[1].signed_at).toBeNull();
  });

  it("defaults content to null and requires_esignature to false", () => {
    const result = toMemberDocuments([activeRow({ content: undefined, requiresEsignature: null })], []);
    expect(result[0].content).toBeNull();
    expect(result[0].requires_esignature).toBe(false);
  });

  it("takes signature_id and signed_pdf_path from the selected signature (null when unsigned)", () => {
    const signatures: SignatureRow[] = [
      { id: "sig-1", documentId: "a", signedAt: "2026-01-01T00:00:00Z", signedPdfPath: "org/doc/sig.pdf" },
    ];
    const [signed, unsigned] = toMemberDocuments([activeRow({ id: "a" }), activeRow({ id: "b" })], signatures);
    expect(signed).toMatchObject({ signature_id: "sig-1", signed_pdf_path: "org/doc/sig.pdf" });
    expect(unsigned).toMatchObject({ signature_id: null, signed_pdf_path: null });
  });

  it("on event A, shows the re-signed event signature's id and PDF, never the legacy row's", () => {
    const signatures: SignatureRow[] = [
      { id: "legacy", documentId: "a", signedAt: "2025-01-01T00:00:00Z", eventId: null, signedPdfPath: "old.pdf" },
      { id: "for-a", documentId: "a", signedAt: "2026-01-01T00:00:00Z", eventId: "event-a", signedPdfPath: null },
    ];

    const [row] = toMemberDocuments([activeRow({ id: "a" })], signatures, { eventId: "event-a", hasApplication: true });

    expect(row).toMatchObject({ is_signed: true, signature_id: "for-a", signed_pdf_path: null });
  });
});

describe("selectRequiredDocuments / selectResourceDocuments", () => {
  it("partitions documents by type", () => {
    const docs = toMemberDocuments(
      [activeRow({ id: "w", documentType: "waiver" }), activeRow({ id: "r", documentType: "resource" })],
      [],
    );

    expect(selectRequiredDocuments(docs).map((d) => d.id)).toEqual(["w"]);
    expect(selectResourceDocuments(docs).map((d) => d.id)).toEqual(["r"]);
  });
});

describe("groupPastDocumentsByYear", () => {
  it("groups rows by year preserving input order", () => {
    const rows: PastDocumentRow[] = [
      { id: "1", name: "A", description: null, filePath: "/a", year: 2025, eventId: null, eventName: null },
      {
        id: "2",
        name: "B",
        description: "desc",
        filePath: null,
        content: { title: "Rules", sections: [] },
        year: 2024,
        eventId: "ev-1",
        eventName: "Burn",
      },
      { id: "3", name: "C", description: null, filePath: "/c", year: 2025, eventId: null, eventName: null },
      {
        id: "4",
        name: "Guide",
        description: null,
        filePath: null,
        externalUrl: "https://example.org/guide",
        year: 2024,
        eventId: null,
        eventName: null,
      },
    ];

    const groups = groupPastDocumentsByYear(rows);

    expect(groups).toEqual([
      {
        year: 2025,
        documents: [
          {
            id: "1",
            name: "A",
            description: null,
            file_path: "/a",
            external_url: null,
            content: null,
            event_id: null,
            event_name: null,
          },
          {
            id: "3",
            name: "C",
            description: null,
            file_path: "/c",
            external_url: null,
            content: null,
            event_id: null,
            event_name: null,
          },
        ],
      },
      {
        year: 2024,
        documents: [
          {
            id: "2",
            name: "B",
            description: "desc",
            file_path: null,
            external_url: null,
            content: { title: "Rules", sections: [] },
            event_id: "ev-1",
            event_name: "Burn",
          },
          {
            id: "4",
            name: "Guide",
            description: null,
            file_path: null,
            external_url: "https://example.org/guide",
            content: null,
            event_id: null,
            event_name: null,
          },
        ],
      },
    ]);
  });

  it("returns an empty array for no rows", () => {
    expect(groupPastDocumentsByYear([])).toEqual([]);
  });

  it("turns a raw HTML string body into one HTML-format section for the preview", () => {
    const rows: PastDocumentRow[] = [
      {
        id: "4",
        name: "Map",
        description: null,
        filePath: null,
        content: "<p>Meet at {{campName}}</p>",
        year: 2025,
        eventId: null,
        eventName: null,
      },
      {
        id: "5",
        name: "Blank",
        description: null,
        filePath: null,
        content: "  ",
        year: 2025,
        eventId: null,
        eventName: null,
      },
    ];

    const [group] = groupPastDocumentsByYear(rows);

    expect(group?.documents.map((doc) => doc.content)).toEqual([
      {
        title: "Map",
        sections: [
          { id: "4-body", heading: "Map", body: "<p>Meet at {{campName}}</p>", format: "html", required: false },
        ],
      },
      null,
    ]);
  });
});
