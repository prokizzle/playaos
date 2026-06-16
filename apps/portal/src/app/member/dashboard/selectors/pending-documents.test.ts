import { describe, expect, it } from "vitest";

import { mapPendingDocuments } from "./pending-documents";

describe("mapPendingDocuments", () => {
  it("returns empty + zero counts for no required docs", () => {
    expect(mapPendingDocuments([], [])).toEqual({
      pendingDocuments: [],
      signedCount: 0,
      totalDocs: 0,
    });
  });

  it("returns all as pending when nothing signed", () => {
    const required = [
      { id: "a", name: "Waiver" },
      { id: "b", name: "Code of Conduct" },
    ];
    const result = mapPendingDocuments(required, []);
    expect(result.totalDocs).toBe(2);
    expect(result.signedCount).toBe(0);
    expect(result.pendingDocuments).toEqual(required);
  });

  it("filters out signed docs", () => {
    const required = [
      { id: "a", name: "Waiver" },
      { id: "b", name: "Code of Conduct" },
      { id: "c", name: "Photo Release" },
    ];
    const signed = [{ documentId: "b" }];
    const result = mapPendingDocuments(required, signed);
    expect(result.signedCount).toBe(1);
    expect(result.pendingDocuments.map((d) => d.id)).toEqual(["a", "c"]);
  });

  it("ignores extra signatures for non-required docs", () => {
    const required = [{ id: "a", name: "Waiver" }];
    const signed = [{ documentId: "a" }, { documentId: "z" }];
    const result = mapPendingDocuments(required, signed);
    expect(result.totalDocs).toBe(1);
    expect(result.signedCount).toBe(1);
    expect(result.pendingDocuments).toEqual([]);
  });
});
