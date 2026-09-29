import { describe, expect, it } from "vitest";

import { contractPreconditionMessage } from "./contract-error";

/** Duck-typed the way portal-data's ContractError presents at runtime. */
function contractError(type: "precondition" | "postcondition" | "invariant", message: string): Error {
  return Object.assign(new Error(`Contract violation (${type}): ${message}`), { name: "ContractError", type });
}

describe("contractPreconditionMessage", () => {
  it("strips the prefix from a precondition message", () => {
    expect(contractPreconditionMessage(contractError("precondition", "Height is required"))).toBe("Height is required");
  });

  it("ignores postcondition and invariant contract errors", () => {
    expect(contractPreconditionMessage(contractError("postcondition", "x"))).toBeNull();
    expect(contractPreconditionMessage(contractError("invariant", "y"))).toBeNull();
  });

  it("ignores plain errors and non-objects", () => {
    expect(contractPreconditionMessage(new Error("Contract violation (precondition): no"))).toBeNull();
    expect(contractPreconditionMessage(null)).toBeNull();
    expect(contractPreconditionMessage("nope")).toBeNull();
  });
});
