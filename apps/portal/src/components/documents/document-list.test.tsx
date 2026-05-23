import { describe, expect, it } from "vitest";

// Test the video detection and icon logic used in document-list
const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

describe("document-list video icon logic", () => {
  it("shows video icon for mp4 files", () => {
    expect(isVideoFile("campfire.mp4")).toBe(true);
  });

  it("shows video icon for webm files", () => {
    expect(isVideoFile("intro.webm")).toBe(true);
  });

  it("shows file icon for pdf files", () => {
    expect(isVideoFile("waiver.pdf")).toBe(false);
  });

  it("shows file icon for doc files", () => {
    expect(isVideoFile("rules.doc")).toBe(false);
  });

  it("handles case-insensitive matching", () => {
    expect(isVideoFile("CAMP_VIDEO.MP4")).toBe(true);
    expect(isVideoFile("Document.PDF")).toBe(false);
  });
});
