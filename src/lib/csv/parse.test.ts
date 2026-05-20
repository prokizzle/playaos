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

  it("handles escaped quotes (doubled quote) inside quoted fields", () => {
    const csv = 'name,bio\n"John ""The Legend"" Doe",bio text';
    const result = parseCSV(csv);
    expect(result.rows[0][0]).toBe('John "The Legend" Doe');
  });

  it("returns empty headers and rows for empty input", () => {
    const result = parseCSV("");
    expect(result.headers).toEqual([]);
    expect(result.rows).toEqual([]);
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

  it("strips a leading UTF-8 BOM from the first header", () => {
    const csv = "\uFEFFname,email\nAlice,alice@example.com";
    const result = parseCSV(csv);
    expect(result.headers).toEqual(["name", "email"]);
    expect(result.rows[0]).toEqual(["Alice", "alice@example.com"]);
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

  it("maps first_name and last_name columns", () => {
    const headers = ["First Name", "Last Name", "Email"];
    const mapping = mapColumns(headers);
    expect(mapping.first_name).toBe(0);
    expect(mapping.last_name).toBe(1);
    expect(mapping.email).toBe(2);
  });

  it("maps first_name/last_name aliases", () => {
    const headers = ["firstname", "lastname", "email"];
    const mapping = mapColumns(headers);
    expect(mapping.first_name).toBe(0);
    expect(mapping.last_name).toBe(1);
  });

  it("ignores unknown columns", () => {
    const headers = ["name", "email", "favorite_color"];
    const mapping = mapColumns(headers);
    expect(mapping).toEqual({ name: 0, email: 1 });
  });
});

describe("validateRows", () => {
  const mapping = { name: 0, email: 1, phone: 2 };

  it("returns valid rows when all required fields present", () => {
    const rows = [["Alice", "alice@example.com", "555-1234"]];
    const result = validateRows(rows, mapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Alice");
    expect(result[0].data.email).toBe("alice@example.com");
  });

  it("flags missing name when name column is empty", () => {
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

  it("accepts first_name + last_name instead of name", () => {
    const nameMapping = { first_name: 0, last_name: 1, email: 2 };
    const rows = [["Alice", "Smith", "alice@example.com"]];
    const result = validateRows(rows, nameMapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Alice Smith");
    expect(result[0].data.first_name).toBe("Alice");
    expect(result[0].data.last_name).toBe("Smith");
  });

  it("accepts first_name only (no last_name)", () => {
    const nameMapping = { first_name: 0, email: 1 };
    const rows = [["Madonna", "madonna@example.com"]];
    const result = validateRows(rows, nameMapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.name).toBe("Madonna");
    expect(result[0].data.first_name).toBe("Madonna");
    expect(result[0].data.last_name).toBeUndefined();
  });

  it("prefers first_name/last_name over name column", () => {
    const nameMapping = { name: 0, first_name: 1, last_name: 2, email: 3 };
    const rows = [["Ignored Full", "Alice", "Smith", "alice@example.com"]];
    const result = validateRows(rows, nameMapping);
    expect(result[0].data.name).toBe("Alice Smith");
    expect(result[0].data.first_name).toBe("Alice");
  });

  it("flags missing name when neither name nor first_name provided", () => {
    const nameMapping = { last_name: 0, email: 1 };
    const rows = [["Smith", "alice@example.com"]];
    const result = validateRows(rows, nameMapping);
    expect(result[0].valid).toBe(false);
    expect(result[0].error).toContain("name");
  });

  it("handles unmapped optional fields returning empty string", () => {
    // No phone/playa_name mapping - those fields should be undefined
    const minMapping = { name: 0, email: 1 };
    const rows = [["Alice", "alice@example.com"]];
    const result = validateRows(rows, minMapping);
    expect(result[0].valid).toBe(true);
    expect(result[0].data.phone).toBeUndefined();
    expect(result[0].data.playa_name).toBeUndefined();
  });

  it("handles row shorter than expected (idx out of bounds)", () => {
    const fullMapping = { name: 0, email: 1, phone: 2 };
    // Row has only 2 elements, but mapping expects phone at index 2
    const rows = [["Alice", "alice@example.com"]];
    const result = validateRows(rows, fullMapping);
    // Should still be valid (phone is optional)
    expect(result[0].valid).toBe(true);
  });
});
