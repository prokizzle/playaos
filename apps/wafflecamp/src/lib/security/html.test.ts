import { describe, expect, it } from "vitest";

import { getInlineScriptJson, getJsonLdScriptHtml, sanitizeRichTextHtml } from "./html";

describe("getJsonLdScriptHtml", () => {
  it("escapes script-breaking characters in structured data JSON", () => {
    const html = getJsonLdScriptHtml({
      name: "</script><script>alert(1)</script>",
      ampersand: "A & B",
    });

    expect(html).toContain("\\u003c/script\\u003e");
    expect(html).toContain("\\u0026");
    expect(html).not.toContain("</script>");
  });
});

describe("getInlineScriptJson", () => {
  it("serializes JSON safely for interpolation inside inline scripts", () => {
    const html = getInlineScriptJson({ value: "x</script>" });

    expect(html).toBe('{"value":"x\\u003c/script\\u003e"}');
  });

  it("escapes Unicode line separators that can break inline scripts", () => {
    const html = getInlineScriptJson({ value: "line\u2028separator\u2029end" });

    expect(html).toContain("\\u2028");
    expect(html).toContain("\\u2029");
    expect(html).not.toContain("\u2028");
    expect(html).not.toContain("\u2029");
  });

  it("escapes ampersands for safe HTML script interpolation", () => {
    const html = getInlineScriptJson({ value: "A & B" });

    expect(html).toContain("\\u0026");
    expect(html).not.toContain("&");
  });
});

describe("sanitizeRichTextHtml", () => {
  it("keeps basic formatting and strips unsafe tags and attributes", () => {
    const html = sanitizeRichTextHtml(
      '<p onclick="alert(1)">Hello <strong>friend</strong> <script>alert(1)</script><a href="https://example.com" style="color:red">link</a></p>',
    );

    expect(html).toContain("<p>Hello <strong>friend</strong> ");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("script");
    expect(html).not.toContain("style=");
  });

  it("preserves underline tags used by trusted fallback copy", () => {
    const html = sanitizeRichTextHtml("<p><u>Click EDIT</u></p>");

    expect(html).toContain("<u>Click EDIT</u>");
  });

  it("strips unsafe link schemes", () => {
    const html = sanitizeRichTextHtml(
      '<a href="javascript:alert(1)">bad</a><a href="//evil.example">protocol-relative</a><a href="/apply">relative</a><a href="./path">dot</a><a href="../up">parent</a><a href="#section">fragment</a><a href="?filter=active">query</a>',
    );

    expect(html).toContain("<a>bad</a>");
    expect(html).toContain("<a>protocol-relative</a>");
    expect(html).toContain('href="/apply"');
    expect(html).toContain('href="./path"');
    expect(html).toContain('href="../up"');
    expect(html).toContain('href="#section"');
    expect(html).toContain('href="?filter=active"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("//evil.example");
  });

  it("does not open relative or same-page links in new tabs", () => {
    const html = sanitizeRichTextHtml(
      '<a href="/apply">relative</a><a href="#section">fragment</a><a href="?filter=active">query</a>',
    );

    expect(html).toContain('<a href="/apply">relative</a>');
    expect(html).toContain('<a href="#section">fragment</a>');
    expect(html).toContain('<a href="?filter=active">query</a>');
    expect(html).not.toContain('target="_blank"');
    expect(html).not.toContain('rel="noopener noreferrer"');
  });

  it("preserves allowed email and phone link schemes", () => {
    const html = sanitizeRichTextHtml('<a href="mailto:foo@example.com">email</a><a href="tel:+123456789">phone</a>');

    expect(html).toContain('href="mailto:foo@example.com"');
    expect(html).toContain('href="tel:+123456789"');
  });

  it("strips data URLs and empty hrefs", () => {
    const html = sanitizeRichTextHtml(
      '<a href="data:text/html,<script>alert(1)</script>">data</a><a href="">empty</a><a href="  ">ws</a>',
    );

    expect(html).toContain("<a>data</a>");
    expect(html).toContain("<a>empty</a>");
    expect(html).toContain("<a>ws</a>");
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain("script");
  });

  it("treats mixed-case unsafe schemes as unsafe", () => {
    const html = sanitizeRichTextHtml('<a href="JAVASCRIPT:alert(1)">bad</a>');

    expect(html).toContain("<a>bad</a>");
    expect(html).not.toContain("JAVASCRIPT:");
  });

  it("overwrites existing link rel and target attributes", () => {
    const html = sanitizeRichTextHtml('<a href="https://ok.example" rel="nofollow" target="_self">ok</a>');

    expect(html).toContain('href="https://ok.example"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("nofollow");
    expect(html).not.toContain("_self");
  });
});
