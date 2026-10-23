import { describe, expect, it } from "vitest";

import { blokRichText } from "./richtext";

describe("blokRichText", () => {
  // ---------------------------------------------------------------------------
  // Legacy plain strings
  // ---------------------------------------------------------------------------

  it("wraps plain string in <p> with HTML escaping", () => {
    const blok = { body: "Hello world" };
    const result = blokRichText(blok, "body", "fallback");
    expect(result).toBe("<p>Hello world</p>");
  });

  it("escapes HTML special characters in plain string", () => {
    const blok = { body: '<script>alert("xss")</script>' };
    const result = blokRichText(blok, "body", "fallback");
    expect(result).toContain("&lt;script&gt;");
    expect(result).toContain("&quot;xss&quot;");
    expect(result).not.toContain("<script>");
  });

  it("escapes < > & \" ' in plain string", () => {
    const blok = { body: "A & B < C > D \"E\" 'F'" };
    const result = blokRichText(blok, "body", "fallback");
    expect(result).toContain("&amp;");
    expect(result).toContain("&lt;");
    expect(result).toContain("&gt;");
    expect(result).toContain("&quot;");
    expect(result).toContain("&#39;");
  });

  it("trims whitespace from plain string", () => {
    const blok = { body: "  trimmed  " };
    const result = blokRichText(blok, "body", "fallback");
    expect(result).toBe("<p>trimmed</p>");
  });

  // ---------------------------------------------------------------------------
  // Missing/undefined fields
  // ---------------------------------------------------------------------------

  it("returns fallback when field is missing from blok", () => {
    const blok = { other_field: "value" };
    const result = blokRichText(blok, "body", "Missing field fallback");
    expect(result).toBe("<p>Missing field fallback</p>");
  });

  it("returns fallback when field is undefined", () => {
    const blok = { body: undefined };
    const result = blokRichText(blok, "body", "Undefined fallback");
    expect(result).toBe("<p>Undefined fallback</p>");
  });

  it("returns fallback when field is null", () => {
    const blok = { body: null };
    const result = blokRichText(blok, "body", "Null fallback");
    expect(result).toBe("<p>Null fallback</p>");
  });

  it("returns fallback when field is empty string", () => {
    const blok = { body: "" };
    const result = blokRichText(blok, "body", "Empty fallback");
    expect(result).toBe("<p>Empty fallback</p>");
  });

  it("returns fallback when field is whitespace-only string", () => {
    const blok = { body: "   " };
    const result = blokRichText(blok, "body", "Whitespace fallback");
    expect(result).toBe("<p>Whitespace fallback</p>");
  });

  // ---------------------------------------------------------------------------
  // Fallback escaping (prevents latent XSS if fallback contains HTML)
  // ---------------------------------------------------------------------------

  it("escapes HTML in fallback strings", () => {
    const blok = {};
    const result = blokRichText(blok, "body", '<script>alert("xss")</script>');
    expect(result).not.toContain("<script>");
    expect(result).toContain("&lt;script&gt;");
  });

  it("returns trusted fallback as sanitized HTML", () => {
    const blok = {};
    const result = blokRichText(
      blok,
      "body",
      '<p onclick="alert(1)">Trusted <strong>HTML</strong><script>alert("xss")</script></p>',
      { trusted: true },
    );
    expect(result).toBe("<p>Trusted <strong>HTML</strong></p>");
  });
});
