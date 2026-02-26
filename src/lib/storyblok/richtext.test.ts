import { describe, expect, it, vi } from "vitest";

// Mock @storyblok/react's renderRichText
vi.mock("@storyblok/react", () => ({
  renderRichText: vi.fn((doc: { type: string; content?: unknown[] }) => {
    // Simulate Storyblok's renderRichText: convert doc nodes to simple HTML
    if (!doc?.content) return "";
    return doc.content
      .map((node: unknown) => {
        const n = node as Record<string, unknown>;
        if (n.type === "paragraph" && Array.isArray(n.content)) {
          const text = n.content.map((c: unknown) => (c as Record<string, unknown>).text ?? "").join("");
          return `<p>${text}</p>`;
        }
        return "";
      })
      .join("");
  }),
}));

import { blokRichText } from "./richtext";

describe("blokRichText", () => {
  // ---------------------------------------------------------------------------
  // Richtext document objects
  // ---------------------------------------------------------------------------

  it("renders richtext document with content to HTML", () => {
    const blok = {
      body: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "Hello world" }] }],
      },
    };
    const result = blokRichText(blok, "body", "fallback");
    expect(result).toBe("<p>Hello world</p>");
  });

  it("falls back when richtext document is empty (single empty paragraph)", () => {
    const blok = {
      body: {
        type: "doc",
        content: [{ type: "paragraph" }], // no content — Storyblok sends this for empty richtext
      },
    };
    const result = blokRichText(blok, "body", "Default text");
    expect(result).toBe("<p>Default text</p>");
  });

  it("falls back when richtext document has empty content array", () => {
    const blok = {
      body: { type: "doc", content: [] },
    };
    const result = blokRichText(blok, "body", "Fallback");
    expect(result).toBe("<p>Fallback</p>");
  });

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

  it("escapes HTML in fallback for empty richtext document", () => {
    const blok = {
      body: { type: "doc", content: [{ type: "paragraph" }] },
    };
    const result = blokRichText(blok, "body", "A & B <C>");
    expect(result).toContain("&amp;");
    expect(result).toContain("&lt;C&gt;");
  });
});
