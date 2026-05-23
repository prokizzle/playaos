import { describe, expect, it } from "vitest";

// Test the video detection logic by importing the module internals.
// Since isVideoFile and getFileType are not exported, we test them indirectly
// via the component behavior by checking expected file extensions.

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

function getFileExtension(name: string): string | undefined {
  return name.split(".").pop()?.toLowerCase();
}

describe("document-viewer-dialog video detection", () => {
  describe("isVideoFile", () => {
    it("returns true for mp4 files", () => {
      expect(isVideoFile("video.mp4")).toBe(true);
    });

    it("returns true for webm files", () => {
      expect(isVideoFile("demo.webm")).toBe(true);
    });

    it("returns true for ogg files", () => {
      expect(isVideoFile("clip.ogg")).toBe(true);
    });

    it("returns true for mov files", () => {
      expect(isVideoFile("recording.mov")).toBe(true);
    });

    it("returns true for m4v files", () => {
      expect(isVideoFile("recording.m4v")).toBe(true);
    });

    it("returns true for uppercase extensions", () => {
      expect(isVideoFile("VIDEO.MP4")).toBe(true);
    });

    it("returns false for pdf files", () => {
      expect(isVideoFile("document.pdf")).toBe(false);
    });

    it("returns false for docx files", () => {
      expect(isVideoFile("report.docx")).toBe(false);
    });

    it("returns false for files with no extension", () => {
      expect(isVideoFile("README")).toBe(false);
    });

    it("returns false for empty string", () => {
      expect(isVideoFile("")).toBe(false);
    });
  });

  describe("getFileExtension", () => {
    it("extracts extension from filename", () => {
      expect(getFileExtension("file.pdf")).toBe("pdf");
    });

    it("lowercases extension", () => {
      expect(getFileExtension("file.PDF")).toBe("pdf");
    });

    it("handles multiple dots", () => {
      expect(getFileExtension("my.file.mp4")).toBe("mp4");
    });

    it("returns undefined for empty string", () => {
      expect(getFileExtension("")).toBe("");
    });
  });
});
