import { describe, expect, it } from "vitest";

import { isVideoFile, selectUnsignedRequired } from "./document-selectors";
import type { Document } from "./types";

function makeDoc(overrides: Partial<Document> = {}): Document {
  return {
    id: "doc-1",
    name: "Waiver",
    description: null,
    document_type: "waiver",
    deadline: null,
    file_path: null,
    is_signed: false,
    signed_at: null,
    ...overrides,
  };
}

describe("isVideoFile", () => {
  it("returns true for mp4 files", () => {
    expect(isVideoFile("campfire.mp4")).toBe(true);
  });

  it("returns true for webm files", () => {
    expect(isVideoFile("intro.webm")).toBe(true);
  });

  it("returns true for ogg, mov, and m4v files", () => {
    expect(isVideoFile("clip.ogg")).toBe(true);
    expect(isVideoFile("recording.mov")).toBe(true);
    expect(isVideoFile("recording.m4v")).toBe(true);
  });

  it("returns false for pdf and doc files", () => {
    expect(isVideoFile("waiver.pdf")).toBe(false);
    expect(isVideoFile("rules.doc")).toBe(false);
  });

  it("handles case-insensitive matching", () => {
    expect(isVideoFile("CAMP_VIDEO.MP4")).toBe(true);
    expect(isVideoFile("Document.PDF")).toBe(false);
  });

  it("returns false for files with no extension", () => {
    expect(isVideoFile("README")).toBe(false);
  });
});

describe("selectUnsignedRequired", () => {
  it("returns only documents that are not signed", () => {
    const docs = [
      makeDoc({ id: "a", is_signed: false }),
      makeDoc({ id: "b", is_signed: true }),
      makeDoc({ id: "c", is_signed: false }),
    ];
    expect(selectUnsignedRequired(docs).map((d) => d.id)).toEqual(["a", "c"]);
  });

  it("returns an empty array when all are signed", () => {
    const docs = [makeDoc({ is_signed: true })];
    expect(selectUnsignedRequired(docs)).toEqual([]);
  });

  it("returns an empty array for no documents", () => {
    expect(selectUnsignedRequired([])).toEqual([]);
  });
});
