import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import { mapCoreErrorCode, throwCoreFailure } from "./core-errors";

describe("mapCoreErrorCode", () => {
  it.each([
    ["not_found", "NOT_FOUND"],
    ["capacity", "CONFLICT"],
    ["conflict", "CONFLICT"],
    ["plan_limit", "PRECONDITION_FAILED"],
    ["internal", "INTERNAL_SERVER_ERROR"],
    // Unknown / unmapped codes (e.g. the member core's `validation`) fall back to BAD_REQUEST.
    ["validation", "BAD_REQUEST"],
    ["something_new", "BAD_REQUEST"],
  ] as const)("maps %s → %s", (code, expected) => {
    expect(mapCoreErrorCode(code)).toBe(expected);
  });
});

describe("throwCoreFailure", () => {
  it("throws a TRPCError carrying the mapped code and the result's error message", () => {
    let thrown: unknown;
    try {
      throwCoreFailure({ ok: false, code: "capacity", error: "Camp is full" });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(TRPCError);
    expect((thrown as TRPCError).code).toBe("CONFLICT");
    expect((thrown as TRPCError).message).toBe("Camp is full");
  });

  it("maps plan_limit to PRECONDITION_FAILED", () => {
    let thrown: unknown;
    try {
      throwCoreFailure({ ok: false, code: "plan_limit", error: "Over the member limit" });
    } catch (err) {
      thrown = err;
    }
    expect((thrown as TRPCError).code).toBe("PRECONDITION_FAILED");
    expect((thrown as TRPCError).message).toBe("Over the member limit");
  });
});
