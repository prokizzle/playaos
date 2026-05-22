import { describe, expect, it } from "vitest";

import { isUniqueViolation } from "./errors";

describe("isUniqueViolation", () => {
  it("matches the canonical pg SQLSTATE 23505 via .code", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("matches an Error subclass carrying the duplicate-key text", () => {
    const err = new Error('duplicate key value violates unique constraint "member_tags_org_id_name_key"');
    expect(isUniqueViolation(err)).toBe(true);
  });

  it("matches an Error carrying the SQLSTATE substring in the message", () => {
    const err = new Error("pg error 23505: conflict");
    expect(isUniqueViolation(err)).toBe(true);
  });

  it("matches a plain object with a string message field (non-Error wrappers)", () => {
    // Some doubles + fetch-error envelopes carry the duplicate-key signal in
    // a plain object that does not extend Error. Previously short-circuited
    // on `instanceof Error`.
    expect(isUniqueViolation({ message: "duplicate key value violates" })).toBe(true);
    expect(isUniqueViolation({ message: "rpc 23505" })).toBe(true);
  });

  it("returns false for unrelated codes / messages", () => {
    expect(isUniqueViolation({ code: "42P01" })).toBe(false);
    expect(isUniqueViolation(new Error("foreign key violation"))).toBe(false);
    expect(isUniqueViolation({ message: "row not found" })).toBe(false);
  });

  it("returns false for non-object inputs", () => {
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
    expect(isUniqueViolation(42)).toBe(false);
  });
});
