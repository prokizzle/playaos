import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotImplementedError, safeHandler, toolError, toolSuccess } from "./tool-helpers";

describe("toolSuccess", () => {
  it("wraps a value as JSON-stringified text content", () => {
    const result = toolSuccess({ members: [{ id: "m-1", name: "Alice" }] });
    expect(result.content).toHaveLength(1);
    expect(result.content[0]?.type).toBe("text");
    const parsed = JSON.parse(result.content[0]?.text ?? "");
    expect(parsed).toEqual({ members: [{ id: "m-1", name: "Alice" }] });
    expect(result.isError).toBeUndefined();
  });
});

describe("toolError", () => {
  it("returns an error result with the message", () => {
    const result = toolError("something went wrong");
    expect(result.content[0]?.text).toBe("something went wrong");
    expect(result.isError).toBe(true);
  });
});

describe("safeHandler", () => {
  // Suppress console.error logging from the sanitizer in test output
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns success when handler resolves", async () => {
    const result = await safeHandler(async () => ({ ok: true }));
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({ ok: true });
  });

  it("returns generic 'Internal error' for unknown Error types", async () => {
    const result = await safeHandler(async () => {
      throw new Error('column "foo" does not exist');
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("Internal error");
  });

  it("exposes auth error messages verbatim", async () => {
    class InvalidApiKeyError extends Error {
      constructor() {
        super("Invalid or expired API key");
        this.name = "InvalidApiKeyError";
      }
    }
    const result = await safeHandler(async () => {
      throw new InvalidApiKeyError();
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("Invalid or expired API key");
  });

  it("exposes scope error messages verbatim", async () => {
    class InsufficientScopeError extends Error {
      constructor(scope: string) {
        super(`API key missing required scope: ${scope}`);
        this.name = "InsufficientScopeError";
      }
    }
    const result = await safeHandler(async () => {
      throw new InsufficientScopeError("members:read");
    });
    expect(result.content[0]?.text).toContain("members:read");
  });

  it("exposes whitelisted user-facing messages verbatim", async () => {
    const result = await safeHandler(async () => {
      throw new Error("Member not found");
    });
    expect(result.content[0]?.text).toBe("Member not found");
  });

  it("exposes NotImplementedError message verbatim (for tool stubs)", async () => {
    const result = await safeHandler(async () => {
      throw new NotImplementedError("foo_tool is not yet implemented in this MCP version");
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("foo_tool is not yet implemented in this MCP version");
  });

  it("returns 'Internal error' for non-Error throws", async () => {
    const result = await safeHandler(async () => {
      throw "raw string";
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe("Internal error");
  });
});
