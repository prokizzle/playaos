import { afterEach, describe, expect, it, vi } from "vitest";

import { globalBackend, resolveBackend } from "./flag";

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_OVERRIDE = process.env.PLAYAOS_BACKEND__SESSION;

afterEach(() => {
  vi.stubEnv("NODE_ENV", ORIGINAL_NODE_ENV);
  if (ORIGINAL_OVERRIDE === undefined) {
    delete process.env.PLAYAOS_BACKEND__SESSION;
  } else {
    process.env.PLAYAOS_BACKEND__SESSION = ORIGINAL_OVERRIDE;
  }
});

describe("PLAYAOS_BACKEND flag", () => {
  it("defaults to legacy", () => {
    expect(globalBackend()).toBe("legacy");
    expect(resolveBackend("session")).toBe("legacy");
  });

  it("honors a per-domain override outside production", () => {
    process.env.PLAYAOS_BACKEND__SESSION = "playaos";
    expect(resolveBackend("session")).toBe("playaos");
  });

  it("refuses a per-domain override in production", () => {
    process.env.PLAYAOS_BACKEND__SESSION = "playaos";
    vi.stubEnv("NODE_ENV", "production");
    expect(() => resolveBackend("session")).toThrow(/not allowed in production/);
  });
});
