import { describe, expect, it } from "vitest";

import { getDomain, shouldCloseCircuit, shouldOpenCircuit } from "../circuit-breaker-policy";

describe("getDomain", () => {
  it("extracts and lowercases email domains", () => {
    expect(getDomain("user@gmail.com")).toBe("gmail.com");
    expect(getDomain("admin@camp.playaos.app")).toBe("camp.playaos.app");
    expect(getDomain("User@GMAIL.com")).toBe("gmail.com");
  });

  it("returns unknown for invalid email input", () => {
    expect(getDomain("")).toBe("unknown");
  });
});

describe("circuit breaker thresholds", () => {
  it("opens after enough attempts when failures exceed half", () => {
    expect(shouldOpenCircuit(3, 2)).toBe(true);
    expect(shouldOpenCircuit(2, 2)).toBe(false);
    expect(shouldOpenCircuit(2, 0)).toBe(false);
  });

  it("closes after enough attempts when failures are half or lower", () => {
    expect(shouldCloseCircuit(2, 3)).toBe(true);
    expect(shouldCloseCircuit(3, 2)).toBe(false);
    expect(shouldCloseCircuit(1, 1)).toBe(false);
  });
});
