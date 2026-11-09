import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  NotImplementedError,
  SHIFT_EVENT_READ_ONLY_MESSAGE,
  safeHandler,
  toolError,
  toolSuccess,
} from "./tool-helpers";
import { EVENT_READ_ONLY_MESSAGE } from "./tools/event-scope";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EVENT_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

/** Read a workspace source file: this package bundles neither portal-infra nor portal-data's shift modules. */
function workspaceSource(relativePath: string): string {
  return readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../..", relativePath), "utf8");
}

/** A domain error shaped like a host-side portal-infra ActionError (a different module copy). */
function actionError(message: string, code: string, extra?: Record<string, unknown>): Error {
  const err = new Error(message) as Error & { code: string; extra?: Record<string, unknown> };
  err.name = "ActionError";
  err.code = code;
  err.extra = extra;
  return err;
}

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

describe("safeHandler with an archived-event refusal (ADR-128/132)", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("mirrors the domain's read-only copy exactly", () => {
    // Arrange
    const infra = workspaceSource("portal-infra/src/errors/errors.ts");
    const shifts = workspaceSource("portal-data/src/shifts/event-participation.ts");

    // Act
    const infraMessage = /static readonly MESSAGE = "([^"]+)"/.exec(infra)?.[1];
    const shiftMessage = /export const SHIFT_EVENT_READ_ONLY = "([^"]+)"/.exec(shifts)?.[1];

    // Assert
    expect(infraMessage).toBe(EVENT_READ_ONLY_MESSAGE);
    expect(shiftMessage).toBe(SHIFT_EVENT_READ_ONLY_MESSAGE);
  });

  it("returns the EVENT_READ_ONLY envelope with the event id for an EventReadOnlyError", async () => {
    // Arrange
    const err = actionError(EVENT_READ_ONLY_MESSAGE, "EVENT_READ_ONLY", { eventId: EVENT_ID });

    // Act
    const result = await safeHandler(async () => {
      throw err;
    });

    // Assert
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
      error: EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
      details: { eventId: EVENT_ID },
    });
  });

  it("omits details when the refusal names no event", async () => {
    // Arrange
    const err = actionError(EVENT_READ_ONLY_MESSAGE, "EVENT_READ_ONLY");

    // Act
    const result = await safeHandler(async () => {
      throw err;
    });

    // Assert
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
      error: EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
    });
  });

  it("maps ShiftEventReadOnlyError by name", async () => {
    // Arrange
    const err = new Error(SHIFT_EVENT_READ_ONLY_MESSAGE);
    err.name = "ShiftEventReadOnlyError";

    // Act
    const result = await safeHandler(async () => {
      throw err;
    });

    // Assert
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
      error: SHIFT_EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
    });
  });

  it("maps the shift guards' ForbiddenError(SHIFT_EVENT_READ_ONLY)", async () => {
    // Arrange
    const err = actionError(SHIFT_EVENT_READ_ONLY_MESSAGE, "FORBIDDEN");

    // Act
    const result = await safeHandler(async () => {
      throw err;
    });

    // Assert
    expect(JSON.parse(result.content[0]?.text ?? "")).toEqual({
      error: SHIFT_EVENT_READ_ONLY_MESSAGE,
      code: "EVENT_READ_ONLY",
    });
  });

  it("still hides any other ActionError behind 'Internal error'", async () => {
    // Arrange
    const err = actionError("Permission denied for row 42", "FORBIDDEN");

    // Act
    const result = await safeHandler(async () => {
      throw err;
    });

    // Assert
    expect(result.content[0]?.text).toBe("Internal error");
  });
});
