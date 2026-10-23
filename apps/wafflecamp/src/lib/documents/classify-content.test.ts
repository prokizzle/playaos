import { describe, expect, it } from "vitest";

import { classifyContent } from "./classify-content";

describe("classifyContent", () => {
  it('returns kind "none" when all content fields are null', () => {
    const result = classifyContent({ html_content: null, file_path: null, external_url: null });
    expect(result).toEqual({ kind: "none" });
  });

  it('returns kind "html" with htmlContent when html_content is non-empty', () => {
    const result = classifyContent({
      html_content: "<p>Terms and conditions</p>",
      file_path: null,
      external_url: null,
    });
    expect(result).toEqual({ kind: "html", htmlContent: "<p>Terms and conditions</p>" });
  });

  it('returns kind "file" with filePath when file_path is set', () => {
    const result = classifyContent({
      html_content: null,
      file_path: "2026/liability-waiver.pdf",
      external_url: null,
    });
    expect(result).toEqual({ kind: "file", filePath: "2026/liability-waiver.pdf" });
  });

  it('returns kind "external" with externalUrl when external_url is a valid URL', () => {
    const result = classifyContent({
      html_content: null,
      file_path: null,
      external_url: "https://drive.google.com/file/d/abc123/view",
    });
    expect(result).toEqual({
      kind: "external",
      externalUrl: "https://drive.google.com/file/d/abc123/view",
    });
  });

  it('returns "html" when both html_content and file_path are set', () => {
    const result = classifyContent({
      html_content: "<p>Contract body</p>",
      file_path: "2026/old-version.pdf",
      external_url: null,
    });
    expect(result.kind).toBe("html");
  });

  it('returns "file" when both file_path and external_url are set', () => {
    const result = classifyContent({
      html_content: null,
      file_path: "2026/waiver.pdf",
      external_url: "https://example.com/backup",
    });
    expect(result.kind).toBe("file");
  });

  it('returns "file" when html_content is whitespace-only and file_path is set', () => {
    const result = classifyContent({
      html_content: "   \n  ",
      file_path: "2026/waiver.pdf",
      external_url: null,
    });
    expect(result.kind).toBe("file");
  });

  it('returns "none" when html_content is empty string and no other fields', () => {
    const result = classifyContent({
      html_content: "",
      file_path: null,
      external_url: null,
    });
    expect(result).toEqual({ kind: "none" });
  });

  it('returns "none" when external_url is not a valid URL', () => {
    const result = classifyContent({
      html_content: null,
      file_path: null,
      external_url: "not-a-url",
    });
    expect(result).toEqual({ kind: "none" });
  });
});
