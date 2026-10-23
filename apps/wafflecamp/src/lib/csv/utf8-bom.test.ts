import { describe, expect, it } from "vitest";

import { CSV_UTF8_BOM, withCsvUtf8Bom } from "./utf8-bom";

describe("withCsvUtf8Bom", () => {
  it("prepends BOM when content does not already have it", () => {
    const result = withCsvUtf8Bom("name,email");
    expect(result).toBe(`${CSV_UTF8_BOM}name,email`);
  });

  it("returns content unchanged when it already starts with BOM", () => {
    const alreadyHasBom = `${CSV_UTF8_BOM}name,email`;
    const result = withCsvUtf8Bom(alreadyHasBom);
    expect(result).toBe(alreadyHasBom);
    expect(result.startsWith(CSV_UTF8_BOM)).toBe(true);
    // Ensure BOM is not doubled
    expect(result.indexOf(CSV_UTF8_BOM, 1)).toBe(-1);
  });
});
