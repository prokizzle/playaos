import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import { ContractError } from "../contracts";
import { AuthError, NotFoundError } from "./errors";
import { withErrorHandling } from "./handler";
import { logError, logWarning } from "./logger";

vi.mock("./logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

describe("withErrorHandling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success result when function succeeds", async () => {
    const result = await withErrorHandling(async () => ({ id: "123" }), { action: "testAction" });

    expect(result).toEqual({ success: true, data: { id: "123" } });
    expect(logError).not.toHaveBeenCalled();
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("returns success result with undefined data", async () => {
    const result = await withErrorHandling(async () => undefined, { action: "testAction" });

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("returns failure result when function throws Error", async () => {
    const error = new Error("Something went wrong");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Something went wrong",
      code: "UNKNOWN",
    });
    expect(logError).toHaveBeenCalledWith(error, { action: "testAction" });
  });

  it("returns failure result with correct code for AuthError", async () => {
    const error = new AuthError();

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Not authenticated",
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalledWith("Not authenticated", { action: "testAction" });
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns failure result with correct code for NotFoundError", async () => {
    const error = new NotFoundError("Shelter", "abc-123");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Shelter not found: abc-123",
      code: "NOT_FOUND",
    });
    expect(logWarning).toHaveBeenCalledWith("Shelter not found: abc-123", { action: "testAction" });
    expect(logError).not.toHaveBeenCalled();
  });

  it("passes context to logger", async () => {
    const error = new Error("Test");

    await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "createShelter", userId: "user-123", extra: { key: "value" } },
    );

    expect(logError).toHaveBeenCalledWith(error, {
      action: "createShelter",
      userId: "user-123",
      extra: { key: "value" },
    });
  });

  it("handles non-Error throws", async () => {
    const result = await withErrorHandling(
      async () => {
        throw "string error";
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "string error",
      code: "UNKNOWN",
    });
  });

  it("treats Supabase 'Invalid JWT' as AUTH_REQUIRED and logs warning instead of error", async () => {
    const error = new Error("Invalid JWT");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Invalid JWT",
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalledWith("Invalid JWT", { action: "testAction" });
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    "bad_jwt",
    "refresh_token_not_found",
    "jwt expired",
  ])("treats Supabase '%s' error as AUTH_REQUIRED", async (msg) => {
    const result = await withErrorHandling(
      async () => {
        throw new Error(msg);
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: msg,
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("handles ZodError: extracts messages, logs as warning, returns VALIDATION code", async () => {
    const zodError = new ZodError([
      {
        code: "too_small",
        minimum: 1,
        type: "string",
        inclusive: true,
        exact: false,
        message: "Name is required",
        path: ["name"],
      },
      { code: "invalid_email", message: "Invalid email", path: ["email"], validation: "email" },
    ]);

    const result = await withErrorHandling(
      async () => {
        throw zodError;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Name is required; Invalid email",
      code: "VALIDATION",
    });
    expect(logWarning).toHaveBeenCalledWith("Name is required; Invalid email", { action: "testAction" });
    expect(logError).not.toHaveBeenCalled();
  });

  it("treats ContractError precondition as VALIDATION and logs a warning", async () => {
    const error = new ContractError("Height is required for this shelter type", "precondition");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "updateShelter" },
    );

    expect(result).toEqual({
      success: false,
      error: "Height is required for this shelter type",
      code: "VALIDATION",
    });
    expect(logWarning).toHaveBeenCalledWith("Height is required for this shelter type", { action: "updateShelter" });
    expect(logError).not.toHaveBeenCalled();
  });

  it.each([
    "postcondition",
    "invariant",
  ] as const)("does not treat ContractError %s as user-facing validation", async (type) => {
    const error = new ContractError("broken invariant", type);

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: `Contract violation (${type}): broken invariant`,
      code: "UNKNOWN",
    });
    expect(logError).toHaveBeenCalledWith(error, { action: "testAction" });
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("handles object-shaped error without a string message (code-only object)", async () => {
    // Covers the false branch of 'typeof obj.message === "string"' in isSessionError
    const error = { code: "bad_jwt" }; // no message field

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "[object Object]", // extractMessage falls through to String(error)
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("treats Supabase object-shaped auth error { code, message } as AUTH_REQUIRED", async () => {
    const error = { code: "bad_jwt", message: "Bad JWT" };

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Bad JWT",
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("handles object error with message but non-string code (line 35 false branch)", async () => {
    // object has message (string) but code is a number — covers the false branch of
    // `typeof obj.code === "string"` in isSessionError
    const error = { message: "invalid_grant", code: 401 };

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "invalid_grant",
      code: "AUTH_REQUIRED",
    });
    expect(logWarning).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });
});
