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
      signed_pdf_path: null,
    });
    expect(result[1].is_signed).toBe(false);
    expect(result[1].signed_at).toBeNull();
  });

  it("defaults content to null and requires_esignature to false", () => {
    const result = toMemberDocuments([activeRow({ content: undefined, requiresEsignature: null })], []);
    expect(result[0].content).toBeNull();
    expect(result[0].requires_esignature).toBe(false);
  });

  it("maps signedPdfPath to signed_pdf_path (null when absent)", () => {
    const withPath = toMemberDocuments([activeRow({ signedPdfPath: "org/doc/sig.pdf" })], []);
    expect(withPath[0].signed_pdf_path).toBe("org/doc/sig.pdf");
    const withoutPath = toMemberDocuments([activeRow({ signedPdfPath: undefined })], []);
    expect(withoutPath[0].signed_pdf_path).toBeNull();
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
      { id: "1", name: "A", description: null, filePath: "/a", year: 2025 },
      { id: "2", name: "B", description: "desc", filePath: null, year: 2024 },
      { id: "3", name: "C", description: null, filePath: "/c", year: 2025 },
    ];

    const groups = groupPastDocumentsByYear(rows);

    expect(groups).toEqual([
      {
        year: 2025,
        documents: [
          { id: "1", name: "A", description: null, file_path: "/a" },
          { id: "3", name: "C", description: null, file_path: "/c" },
        ],
      },
      { year: 2024, documents: [{ id: "2", name: "B", description: "desc", file_path: null }] },
    ]);
  });

  it("returns an empty array for no rows", () => {
    expect(groupPastDocumentsByYear([])).toEqual([]);
  });
});
