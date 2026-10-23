import { describe, expect, it } from "vitest";

import { isExternalUrl, toEmbedUrl } from "./external-url";

describe("toEmbedUrl", () => {
  it("converts Google Drive /view link to /preview", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123/view?usp=sharing")).toBe(
      "https://drive.google.com/file/d/abc123/preview",
    );
  });

  it("converts Google Drive /view link without query params", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123/view")).toBe(
      "https://drive.google.com/file/d/abc123/preview",
    );
  });

  it("converts YouTube watch URL to embed", () => {
    expect(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });

  it("converts short YouTube URL to embed", () => {
    expect(toEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  });

  it("converts bare Google Drive URL without trailing path", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123")).toBe("https://drive.google.com/file/d/abc123/preview");
  });

  it("converts Google Drive URL with query params but no path segment", () => {
    expect(toEmbedUrl("https://drive.google.com/file/d/abc123?usp=sharing")).toBe(
      "https://drive.google.com/file/d/abc123/preview",
    );
  });

  it("strips timestamp from YouTube URL", () => {
    expect(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42")).toBe(
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    );
  });

  it("strips playlist from YouTube URL", () => {
    expect(toEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLxyz")).toBe(
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
    );
  });

  it("returns other URLs unchanged", () => {
    expect(toEmbedUrl("https://example.com/doc.pdf")).toBe("https://example.com/doc.pdf");
  });
});

describe("isExternalUrl", () => {
  it("returns true for http URLs", () => {
    expect(isExternalUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
  });

  it("returns false for null", () => {
    expect(isExternalUrl(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isExternalUrl(undefined)).toBe(false);
  });

  it("returns false for empty string", () => {
    expect(isExternalUrl("")).toBe(false);
  });

  it("returns false for file paths", () => {
    expect(isExternalUrl("2026/leo-video.mp4")).toBe(false);
  });

  it("returns false for strings that start with http but are not URLs", () => {
    expect(isExternalUrl("httpwhatever")).toBe(false);
  });

  it("returns true for http URLs", () => {
    expect(isExternalUrl("http://example.com/video.mp4")).toBe(true);
  });

  it("returns false for ftp URLs", () => {
    expect(isExternalUrl("ftp://files.example.com/doc.pdf")).toBe(false);
  });

  it("returns false for javascript: URIs", () => {
    expect(isExternalUrl("javascript:alert(1)")).toBe(false);
  });
});
