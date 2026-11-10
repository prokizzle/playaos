import { describe, expect, expectTypeOf, it } from "vitest";

import { ERROR_CODES, type ErrorCode, err, isErr, isOk, ok, type Result } from "./result";

describe("Result type", () => {
  describe("ok()", () => {
    it("creates success result with data", () => {
      const result = ok({ id: "123" });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ id: "123" });
    });

    it("creates success result with void data", () => {
      const result = ok(undefined);

      expect(result.success).toBe(true);
      expect(result.data).toBeUndefined();
    });
  });

  describe("err()", () => {
    it("creates failure result with message", () => {
      const result = err("Something went wrong");

      expect(result.success).toBe(false);
      expect(result.error).toBe("Something went wrong");
      expect(result.code).toBe("UNKNOWN");
    });

    it("creates failure result with code", () => {
      const result = err("Not authenticated", "AUTH_REQUIRED");

      expect(result.success).toBe(false);
      expect(result.error).toBe("Not authenticated");
      expect(result.code).toBe("AUTH_REQUIRED");
    });
  });

  describe("type narrowing", () => {
    it("narrows to success type", () => {
      const result: Result<{ id: string }> = ok({ id: "123" });

      if (result.success) {
        expect(result.data.id).toBe("123");
      }
    });

    it("narrows to failure type", () => {
      const result: Result<{ id: string }> = err("Failed", "NOT_FOUND");

      if (!result.success) {
        expect(result.error).toBe("Failed");
        expect(result.code).toBe("NOT_FOUND");
      }
    });
  });

  describe("isOk / isErr type guards", () => {
    it("isOk narrows to Success and returns true for success", () => {
      const result: Result<{ id: string }> = ok({ id: "123" });
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.data.id).toBe("123");
      }
    });

    it("isOk returns false for failure", () => {
      const result: Result<{ id: string }> = err("Failed");
      expect(isOk(result)).toBe(false);
    });

    it("isErr narrows to Failure and returns true for failure", () => {
      const result: Result<{ id: string }> = err("Not found", "NOT_FOUND");
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBe("Not found");
        expect(result.code).toBe("NOT_FOUND");
      }
    });

    it("isErr returns false for success", () => {
      const result: Result<{ id: string }> = ok({ id: "1" });
      expect(isErr(result)).toBe(false);
    });
  });

  // ErrorCode must remain in lockstep with the ERROR_CODES tuple — the
  // tuple feeds the runtime KNOWN_ERROR_CODES Set in handler.ts. Drift
  // would silently downgrade a valid code to "UNKNOWN" via duck-typing.
  describe("ERROR_CODES tuple ↔ ErrorCode type parity", () => {
    it("ErrorCode union equals (typeof ERROR_CODES)[number]", () => {
      expectTypeOf<ErrorCode>().toEqualTypeOf<(typeof ERROR_CODES)[number]>();
    });

    it("ERROR_CODES is non-empty and frozen-shape (length is the source of truth)", () => {
      expect(ERROR_CODES.length).toBeGreaterThan(0);
      expect(ERROR_CODES).toContain("PLAN_LIMIT");
      expect(ERROR_CODES).toContain("UNKNOWN");
    });
  });
});
