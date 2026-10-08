import { describe, expect, it } from "vitest";

import {
  getCurrentDateInputValue,
  hasHtmlContent,
  isFullHtmlDocument,
  sanitizeContractHtml,
  stripSignatureSectionHtml,
} from "./contract-html";

describe("contract-html utilities", () => {
  describe("getCurrentDateInputValue", () => {
    it("formats date inputs using local time", () => {
      const localEvening = new Date(2026, 0, 1, 23, 0, 0);

      expect(getCurrentDateInputValue(localEvening)).toBe("2026-01-01");
    });
  });

  describe("hasHtmlContent", () => {
    it("returns true only when html_content is a non-empty string", () => {
      expect(hasHtmlContent({ html_content: "<p>Signed</p>" })).toBe(true);
      expect(hasHtmlContent({ html_content: "   " })).toBe(false);
      expect(hasHtmlContent({ html_content: null })).toBe(false);
    });
  });

  describe("isFullHtmlDocument", () => {
    it("detects full-page HTML used by seeded contracts", () => {
      expect(isFullHtmlDocument("<!DOCTYPE html><html><body></body></html>")).toBe(true);
      expect(isFullHtmlDocument(` \n<!DOCTYPE html><html></html>`)).toBe(true);
      expect(isFullHtmlDocument("<html lang=en><head></head></html>")).toBe(true);
      expect(isFullHtmlDocument("<p>Fragment only</p>")).toBe(false);
      expect(isFullHtmlDocument("<h1>Title</h1>")).toBe(false);
    });
  });

  describe("stripSignatureSectionHtml", () => {
    it("removes nested signature-section divs", () => {
      const html = `<body><p>Terms</p><div class="signature-section"><div class="sig-field"><label>Name</label></div></div><p>footer</p></body>`;
      const out = stripSignatureSectionHtml(html);
      expect(out).toContain("Terms");
      expect(out).toContain("footer");
      expect(out).not.toContain("signature-section");
      expect(out).not.toContain("sig-field");
    });

    it("returns unchanged when no signature section", () => {
      const html = "<p>Only</p>";
      expect(stripSignatureSectionHtml(html)).toBe(html);
    });

    it("returns unchanged when signature-section div has no closing div tag (malformed HTML)", () => {
      // Covers line 97: if (nextClose === -1) return html
      const html = `<div class="signature-section"><p>Sign here — no closing div`;
      expect(stripSignatureSectionHtml(html)).toBe(html);
    });

    it("removes mixed-case nested div tags inside the signature section", () => {
      const html = `<body><DIV class="signature-section"><Div><p>sign here</p></Div></DIV><p>footer</p></body>`;
      const out = stripSignatureSectionHtml(html);
      expect(out).toContain("footer");
      expect(out).not.toContain("sign here");
      expect(out).not.toContain("signature-section");
    });
  });

  describe("sanitizeContractHtml", () => {
    it("preserves safe relative links", () => {
      const sanitized = sanitizeContractHtml('<p><a href="/docs/waiver">Waiver</a></p>');

      expect(sanitized).toContain('href="/docs/waiver"');
      expect(sanitized).toContain('rel="noopener noreferrer"');
    });

    it("strips external links and scripts", () => {
      const sanitized = sanitizeContractHtml(
        '<p><a href="https://evil.example/track">Bad</a></p><script>alert("xss")</script>',
      );

      expect(sanitized).toContain("<a>Bad</a>");
      expect(sanitized).not.toContain("https://evil.example/track");
      expect(sanitized).not.toContain("script");
    });

    it("strips protocol-relative links", () => {
      const sanitized = sanitizeContractHtml('<p><a href="//evil.example/track">Bad</a></p>');

      expect(sanitized).toContain("<a>Bad</a>");
      expect(sanitized).not.toContain("//evil.example/track");
    });

    it("removes images and inline styles", () => {
      const sanitized = sanitizeContractHtml(
        '<p style="color:red">Styled</p><img src="https://evil.example/pixel.png" alt="pixel" />',
      );

      expect(sanitized).toContain("<p>Styled</p>");
      expect(sanitized).not.toContain("style=");
      expect(sanitized).not.toContain("<img");
    });
  });
});
