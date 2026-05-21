import { describe, expect, it } from "vitest";

import { ContractError, ensures, invariant, requireDefined, requireNonEmpty, requires, requireUUID } from "./index";

describe("ContractError", () => {
  it("creates error with precondition type", () => {
    const error = new ContractError("test message", "precondition");
    expect(error.message).toBe("Contract violation (precondition): test message");
    expect(error.type).toBe("precondition");
    expect(error.name).toBe("ContractError");
  });

  it("creates error with postcondition type", () => {
    const error = new ContractError("test message", "postcondition");
    expect(error.message).toBe("Contract violation (postcondition): test message");
    expect(error.type).toBe("postcondition");
  });

  it("creates error with invariant type", () => {
    const error = new ContractError("test message", "invariant");
    expect(error.message).toBe("Contract violation (invariant): test message");
    expect(error.type).toBe("invariant");
  });
});

describe("requires", () => {
  it("does not throw when condition is true", () => {
    expect(() => requires(true, "should not throw")).not.toThrow();
  });

  it("throws ContractError when condition is false", () => {
    expect(() => requires(false, "condition failed")).toThrow(ContractError);
    expect(() => requires(false, "condition failed")).toThrow("condition failed");
  });

  it("throws with precondition type", () => {
    try {
      requires(false, "test");
    } catch (error) {
      expect(error).toBeInstanceOf(ContractError);
      expect((error as ContractError).type).toBe("precondition");
    }
  });
});

describe("ensures", () => {
  it("does not throw when condition is true", () => {
    expect(() => ensures(true, "should not throw")).not.toThrow();
  });

  it("throws ContractError when condition is false", () => {
    expect(() => ensures(false, "postcondition failed")).toThrow(ContractError);
    expect(() => ensures(false, "postcondition failed")).toThrow("postcondition failed");
  });

  it("throws with postcondition type", () => {
    try {
      ensures(false, "test");
    } catch (error) {
      expect(error).toBeInstanceOf(ContractError);
      expect((error as ContractError).type).toBe("postcondition");
    }
  });
});

describe("invariant", () => {
  it("does not throw when condition is true", () => {
    expect(() => invariant(true, "should not throw")).not.toThrow();
  });

  it("throws ContractError when condition is false", () => {
    expect(() => invariant(false, "invariant violated")).toThrow(ContractError);
    expect(() => invariant(false, "invariant violated")).toThrow("invariant violated");
  });

  it("throws with invariant type", () => {
    try {
      invariant(false, "test");
    } catch (error) {
      expect(error).toBeInstanceOf(ContractError);
      expect((error as ContractError).type).toBe("invariant");
    }
  });
});

describe("requireUUID", () => {
  it("accepts valid UUIDs", () => {
    expect(() => requireUUID("123e4567-e89b-12d3-a456-426614174000", "id")).not.toThrow();
    expect(() => requireUUID("550e8400-e29b-41d4-a716-446655440000", "id")).not.toThrow();
    expect(() => requireUUID("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF", "id")).not.toThrow(); // uppercase
  });

  it("rejects invalid UUIDs", () => {
    expect(() => requireUUID("not-a-uuid", "id")).toThrow(ContractError);
    expect(() => requireUUID("", "id")).toThrow(ContractError);
    expect(() => requireUUID("123", "id")).toThrow(ContractError);
    expect(() => requireUUID("123e4567-e89b-12d3-a456", "id")).toThrow(ContractError); // too short
    expect(() => requireUUID("123e4567-e89b-12d3-a456-426614174000-extra", "id")).toThrow(ContractError); // too long
  });

  it("includes field name in error message", () => {
    expect(() => requireUUID("invalid", "myFieldName")).toThrow(/myFieldName/);
  });
});

describe("requireDefined", () => {
  it("accepts defined values", () => {
    expect(() => requireDefined("hello", "value")).not.toThrow();
    expect(() => requireDefined(0, "value")).not.toThrow();
    expect(() => requireDefined(false, "value")).not.toThrow();
    expect(() => requireDefined("", "value")).not.toThrow();
    expect(() => requireDefined({}, "value")).not.toThrow();
    expect(() => requireDefined([], "value")).not.toThrow();
  });

  it("rejects null", () => {
    expect(() => requireDefined(null, "value")).toThrow(ContractError);
    expect(() => requireDefined(null, "value")).toThrow(/value must be defined/);
  });

  it("rejects undefined", () => {
    expect(() => requireDefined(undefined, "value")).toThrow(ContractError);
    expect(() => requireDefined(undefined, "value")).toThrow(/value must be defined/);
  });

  it("includes field name in error message", () => {
    expect(() => requireDefined(null, "myFieldName")).toThrow(/myFieldName/);
  });
});

describe("requireNonEmpty", () => {
  it("accepts non-empty strings", () => {
    expect(() => requireNonEmpty("hello", "value")).not.toThrow();
    expect(() => requireNonEmpty("a", "value")).not.toThrow();
    expect(() => requireNonEmpty("  hello  ", "value")).not.toThrow();
  });

  it("rejects empty strings", () => {
    expect(() => requireNonEmpty("", "value")).toThrow(ContractError);
    expect(() => requireNonEmpty("", "value")).toThrow(/value must not be empty/);
  });

  it("rejects whitespace-only strings", () => {
    expect(() => requireNonEmpty("   ", "value")).toThrow(ContractError);
    expect(() => requireNonEmpty("\t\n", "value")).toThrow(ContractError);
  });

  it("includes field name in error message", () => {
    expect(() => requireNonEmpty("", "myFieldName")).toThrow(/myFieldName/);
  });
});
