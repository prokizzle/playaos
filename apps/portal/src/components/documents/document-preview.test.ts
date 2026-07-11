import { describe, expect, it } from "vitest";

import { getFileExtension, resolvePreviewMode } from "./document-preview";

describe("getFileExtension", () => {
  it("extracts and lowercases the extension", () => {
    expect(getFileExtension("file.PDF")).toBe("pdf");
    expect(getFileExtension("my.report.DOCX")).toBe("docx");
  });

  it("returns empty string when there is no extension", () => {
    expect(getFileExtension("README")).toBe("");
    expect(getFileExtension("")).toBe("");
    expect(getFileExtension(".env")).toBe("");
  });
});

describe("resolvePreviewMode", () => {
  it("routes images to the image primitive", () => {
    for (const name of ["photo.png", "scan.JPG", "pic.jpeg", "anim.gif", "old.bmp"]) {
      expect(resolvePreviewMode(name)).toBe("image");
    }
  });

  it("routes pdf to the native pdf viewer", () => {
    expect(resolvePreviewMode("agreement.pdf")).toBe("pdf");
    expect(resolvePreviewMode("AGREEMENT.PDF")).toBe("pdf");
  });

  it("routes plain-text types to the escaped-text path (never a raw HTML render)", () => {
    expect(resolvePreviewMode("notes.txt")).toBe("text");
    expect(resolvePreviewMode("roster.csv")).toBe("text");
  });

  it("routes video to the video primitive", () => {
    for (const name of ["clip.mp4", "demo.webm", "audio.ogg", "rec.mov", "rec.m4v"]) {
      expect(resolvePreviewMode(name)).toBe("video");
    }
  });

  it("falls back to download for office types (no third-party online viewer)", () => {
    for (const name of ["report.doc", "report.docx", "sheet.xls", "sheet.xlsx", "deck.ppt", "deck.pptx"]) {
      expect(resolvePreviewMode(name)).toBe("download");
    }
  });

  it("falls back to download for unknown or extension-less files", () => {
    expect(resolvePreviewMode("archive.zip")).toBe("download");
    expect(resolvePreviewMode("mystery.exe")).toBe("download");
    expect(resolvePreviewMode("README")).toBe("download");
    expect(resolvePreviewMode("")).toBe("download");
  });
});
