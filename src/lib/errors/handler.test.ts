import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthError, NotFoundError } from "./errors";
import { withErrorHandling } from "./handler";
import { logError } from "./logger";

vi.mock("./logger", () => ({
  logError: vi.fn(),
}));

describe("withErrorHandling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns success result when function succeeds", async () => {
    const result = await withErrorHandling(async () => ({ id: "123" }), { action: "testAction" });

    expect(result).toEqual({ success: true, data: { id: "123" } });
    expect(logError).not.toHaveBeenCalled();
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
});
