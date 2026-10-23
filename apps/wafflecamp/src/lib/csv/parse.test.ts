import { describe, expect, it } from "vitest";

import { mapColumns, parseCSV, validateRows } from "./parse";

describe("parseCSV", () => {
  it("parses basic CSV with headers", () => {
    const csv = "name,email\nAlice,alice@example.com\nBob,bob@example.com";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
  });

  it("handles quoted fields with commas", () => {
    const csv = 'name,email\n"Last, First",test@example.com';
    const result = parseCSV(csv);
    expect(result.rows[0][0]).toBe("Last, First");
  });

  it("trims whitespace from values", () => {
    const csv = "name , email \n  Alice  , alice@example.com  ";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
  });

  it("skips empty rows", () => {
    const csv = "name,email\nAlice,alice@example.com\n\nBob,bob@example.com\n";
    const result = parseCSV(csv);
    expect(result.rows).toHaveLength(2);
  });

  it("returns empty headers and rows for all-whitespace input (line 77 early return)", () => {
    expect(parseCSV("")).toEqual({ headers: [], rows: [] });
    expect(parseCSV("   \n  \n  ")).toEqual({ headers: [], rows: [] });
  });

  it("strips UTF-8 BOM from the start of input", () => {
    // Excel and Google Sheets sometimes prepend \uFEFF to CSV exports
    const csv = "\uFEFFname,email\nAlice,alice@example.com";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
  });

  it("handles escaped double-quotes inside quoted fields", () => {
    // CSV spec: "" inside a quoted field represents a literal "
    const csv = 'name,bio\nAlice,"She said ""hello"" to me"';
    const result = parseCSV(csv);
    expect(result.rows[0][1]).toBe('She said "hello" to me');
  });

  it("leaves non-BOM content untouched", () => {
    const csv = "name,email\nAlice,alice@example.com";
    const result = parseCSV(csv);
    expect(result.headers[0]).toBe("name");
  });
});

describe("mapColumns", () => {
  it("maps exact header names case-insensitively", () => {
    const headers = ["Name", "Email", "Phone"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1, phone: 2 });
  });

  it("maps common aliases", () => {
    const headers = ["Full Name", "Email Address", "Phone Number", "Playa Name"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1, phone: 2, playa_name: 3 });
  });

  it("maps year_joined and role/status", () => {
    const headers = ["name", "email", "Year Joined", "Role", "Status"];
    const mapping = mapColumns(headers);
    expect(mapping.year_joined).toBe(2);
    expect(mapping.role).toBe(3);
    expect(mapping.status).toBe(4);
  });

  it("ignores unknown columns", () => {
    const headers = ["name", "email", "favorite_color"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1 });
  });
});

describe("validateRows", () => {
  const mapping = { name: 0, email: 1, phone: 2 };

  it("falls back to empty string via ?? when row is shorter than the column mapping expects", () => {
    // row[2] is undefined → (row[2] ?? "").trim() === "" → phone becomes undefined
    const rows = [["Alice", "alice@example.com"]]; // only 2 columns; phone at index 2 is missing
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.phone).toBeUndefined();
  });

  it("derives name from first_name + last_name and resolves attending_this_year", () => {
    // Covers: line 149 TRUE arm (first_name || last_name truthy),
    //         line 156 TRUE arm (attendingRaw truthy)
    const splitMapping = mapColumns(["first_name", "last_name", "email", "attending_this_year"]);
    const rows = [["Alice", "Smith", "alice@example.com", "yes"]];
    const result = validateRows(rows, splitMapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Alice Smith");
    expect(result[0].data.attending_this_year).toBe(true);
  });

  it("reports first_name / last_name in error message when that column mapping is used and name is missing", () => {
    // Covers: line 175 TRUE arm (mapping.first_name !== undefined)
    const splitMapping = mapColumns(["first_name", "last_name", "email"]);
    const rows = [["", "", "alice@example.com"]];
    const result = validateRows(rows, splitMapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("first_name / last_name");
  });

  it("returns valid rows when all required fields present", () => {
    const rows = [["Alice", "alice@example.com", "555-1234"]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Alice");
    expect(result[0].data.email).toBe("alice@example.com");
  });

  it("flags missing name", () => {
    const rows = [["", "alice@example.com", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("name");
  });

  it("flags missing email", () => {
    const rows = [["Alice", "", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("email");
  });

  it("flags invalid email format", () => {
    const rows = [["Alice", "not-an-email", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("email");
  });

  it("flags duplicate emails within the batch", () => {
    const rows = [
      ["Alice", "alice@example.com", ""],
      ["Alice 2", "alice@example.com", ""],
    ];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[1].valid).toBe(false);
    expect(result[1].error).toContain("Duplicate");
  });

  it("applies default role and status when not mapped", () => {
    const rows = [["Alice", "alice@example.com", ""]];
    const result = validateRows(rows, mapping);
    expect(result[0].data.role).toBe("member");
    expect(result[0].data.status).toBe("active");
  });
});
