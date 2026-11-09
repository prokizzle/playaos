import { DrizzleQueryError } from "drizzle-orm/errors";
import { describe, expect, it } from "vitest";

import { isDeadlockDetected, isSerializationFailure, isUniqueViolation } from "./errors";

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

  it("matches the driver error Drizzle wraps as the cause of a DrizzleQueryError", () => {
    // The thrown error's own message is "Failed query: …" with no code; only the cause has 23505.
    const driverError = Object.assign(
      new Error('duplicate key value violates unique constraint "events_org_slug_key"'),
      {
        code: "23505",
      },
    );
    expect(isUniqueViolation(new DrizzleQueryError("insert into events", ["slug"], driverError))).toBe(true);
  });

  it("does not match a wrapped error whose cause is a different violation", () => {
    const fkError = Object.assign(new Error("insert violates foreign key constraint"), { code: "23503" });
    expect(isUniqueViolation(new DrizzleQueryError("insert into events", [], fkError))).toBe(false);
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

describe("isDeadlockDetected", () => {
  it("matches 40P01 on the error or on the cause Drizzle wraps", () => {
    const driverError = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    expect(isDeadlockDetected(driverError)).toBe(true);
    expect(isDeadlockDetected(new DrizzleQueryError("update events", [], driverError))).toBe(true);
  });

  it("does not match other errors", () => {
    expect(isDeadlockDetected({ code: "23505" })).toBe(false);
    expect(isDeadlockDetected(new Error("deadlock detected"))).toBe(false);
    expect(isDeadlockDetected(undefined)).toBe(false);
  });
});

describe("isSerializationFailure", () => {
  it("matches 40001 on the error or on the cause Drizzle wraps", () => {
    const driverError = Object.assign(new Error("could not serialize access"), { code: "40001" });
    expect(isSerializationFailure(driverError)).toBe(true);
    expect(isSerializationFailure(new DrizzleQueryError("update shelters", [], driverError))).toBe(true);
  });

  it("does not match a deadlock or other errors", () => {
    expect(isSerializationFailure({ code: "40P01" })).toBe(false);
    expect(isSerializationFailure(new Error("could not serialize access"))).toBe(false);
    expect(isSerializationFailure(undefined)).toBe(false);
  });
});
