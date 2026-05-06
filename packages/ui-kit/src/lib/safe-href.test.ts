import { describe, expect, it } from "vitest";

import { safeHref } from "./safe-href.js";

describe("safeHref", () => {
  // Each row: [input, expected output, what we're asserting]. The
  // table-driven form keeps related cases together and prevents the
  // sprawl of one-line `expect(safeHref(x)).toBe(y)` describe-blocks.
  const cases: ReadonlyArray<readonly [string | null | undefined, string, string]> = [
    // Allowed schemes
    ["https://example.com", "https://example.com", "https"],
    ["http://example.com/path?q=1", "http://example.com/path?q=1", "http with query"],
    ["mailto:hi@example.com", "mailto:hi@example.com", "mailto"],
    ["tel:+15551234567", "tel:+15551234567", "tel"],
    // Relative + anchors
    ["/about", "/about", "absolute path"],
    ["./local", "./local", "relative ./"],
    ["../up", "../up", "relative ../"],
    ["#section", "#section", "anchor"],
    ["plain-relative", "plain-relative", "bare path"],
    ["foo/bar", "foo/bar", "scheme-less nested path"],
    // Blocked schemes (case-insensitive)
    ["javascript:alert(1)", "#", "javascript:"],
    ["JavaScript:alert(1)", "#", "JavaScript: case-folding"],
    ["  javascript:alert(1)  ", "#", "javascript: with whitespace"],
    ["data:text/html,<script>alert(1)</script>", "#", "data:"],
    ["vbscript:msgbox()", "#", "vbscript:"],
    ["file:///etc/passwd", "#", "file:"],
    ["//evil.example.com", "#", "protocol-relative URL"],
    ["//evil.example.com/path", "#", "protocol-relative with path"],
    // Empty inputs
    ["", "", "empty string"],
    ["   ", "", "whitespace-only"],
    [null, "", "null"],
    [undefined, "", "undefined"],
  ];

  it.each(cases)("safeHref(%j) === %j (%s)", (input, expected) => {
    expect(safeHref(input)).toBe(expected);
  });
});
