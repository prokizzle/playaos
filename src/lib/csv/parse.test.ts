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
