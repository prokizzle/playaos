import { describe, expect, it } from "vitest";

import { escapeCsvValue, toCsv } from "./csv";

describe("CSV helpers", () => {
  it("escapes values with commas, quotes, or newlines", () => {
    expect(escapeCsvValue("plain")).toBe("plain");
    expect(escapeCsvValue("Last, First")).toBe('"Last, First"');
    expect(escapeCsvValue('John "The Legend" Doe')).toBe('"John ""The Legend"" Doe"');
    expect(escapeCsvValue("line 1\nline 2")).toBe('"line 1\nline 2"');
  });

  it("serializes nullish values as empty fields", () => {
    expect(escapeCsvValue(null)).toBe("");
    expect(escapeCsvValue(undefined)).toBe("");
  });

  it("renders headers and rows as CSV", () => {
    expect(
      toCsv(
        ["Name", "Paid", "Notes"],
        [
          ["Alice", true, null],
          ["Bob, Jr.", false, 'uses "quotes"'],
        ],
      ),
    ).toBe('Name,Paid,Notes\nAlice,true,\n"Bob, Jr.",false,"uses ""quotes"""');
  });
});
