import { describe, expect, it } from "vitest";

import { buildIlikeOrFilter, escapePostgrestIlikePattern } from "./search-filter";

describe("escapePostgrestIlikePattern", () => {
  it("escapes the quote and backslash that terminate a quoted value", () => {
    expect(escapePostgrestIlikePattern('say "hi"')).toBe('say \\"hi\\"');
    expect(escapePostgrestIlikePattern("back\\slash")).toBe("back\\\\slash");
  });

  it("escapes backslashes before quotes so the escape itself is not re-escaped", () => {
    expect(escapePostgrestIlikePattern('a\\"b')).toBe('a\\\\\\"b');
  });

  it("treats LIKE wildcards as literal text", () => {
    expect(escapePostgrestIlikePattern("100%")).toBe("100\\%");
    expect(escapePostgrestIlikePattern("a_b")).toBe("a\\_b");
  });

  it("leaves ordinary search text untouched", () => {
    expect(escapePostgrestIlikePattern("alice")).toBe("alice");
  });
});

describe("buildIlikeOrFilter", () => {
  it("builds a quoted ilike branch per column", () => {
    expect(buildIlikeOrFilter(["name", "email"], "alice")).toBe('name.ilike."%alice%",email.ilike."%alice%"');
  });

  it("survives the input that broke the logic tree (WAFFLES-ADMIN-8Z)", () => {
    // `,` separates filters and `;` is a syntax error in a PostgREST logic
    // tree; quoting the value keeps both inside the operand.
    const filter = buildIlikeOrFilter(["name", "email"], ",o;a");

    expect(filter).toBe('name.ilike."%,o;a%",email.ilike."%,o;a%"');
    // One separator between the two branches, none from user input.
    expect(filter.replace(/"[^"]*"/g, '""').split(",")).toHaveLength(2);
  });

  it("survives the quote that broke the logic tree (WAFFLES-ADMIN-8V)", () => {
    expect(buildIlikeOrFilter(["name", "email"], '{"')).toBe('name.ilike."%{\\"%",email.ilike."%{\\"%"');
  });

  it("cannot inject an extra filter condition", () => {
    // Without quoting this would append a real `status.eq.active` branch to the
    // OR group and widen the result set.
    const filter = buildIlikeOrFilter(["name"], "x,status.eq.active");

    expect(filter).toBe('name.ilike."%x,status.eq.active%"');
    expect(filter.replace(/"[^"]*"/g, '""')).not.toContain("status.eq");
  });

  it("supports more than two columns", () => {
    expect(buildIlikeOrFilter(["title", "description", "hosted_by_camp"], "fire")).toBe(
      'title.ilike."%fire%",description.ilike."%fire%",hosted_by_camp.ilike."%fire%"',
    );
  });
});
