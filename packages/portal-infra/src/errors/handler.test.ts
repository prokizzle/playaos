import { PlanLimitError } from "@playa-os/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LOCK_CONFLICT_MESSAGE } from "../db/errors";
import { ActionError, AuthError, EventReadOnlyError, NotFoundError } from "./errors";
import { withErrorHandling } from "./handler";
import { logError, logWarning } from "./logger";

vi.mock("./logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

/** Duck-typed the way portal-data's ContractError presents at runtime. */
function contractError(type: "precondition" | "postcondition" | "invariant", message: string): Error {
  return Object.assign(new Error(`Contract violation (${type}): ${message}`), { name: "ContractError", type });
}

describe("withErrorHandling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ["40P01", "deadlock"],
    ["40001", "serialization failure"],
  ])("maps a wrapped %s (%s) to a retryable CONFLICT with a warning, not logError", async (code) => {
    // Drizzle wraps the driver error, so the SQLSTATE is on `cause`.
    const aborted = Object.assign(new Error("Failed query: update ..."), { cause: { code } });

    const result = await withErrorHandling(
      async () => {
        throw aborted;
      },
      { action: "lockedAction" },
    );

    expect(result).toEqual({ success: false, error: LOCK_CONFLICT_MESSAGE, code: "CONFLICT" });
    expect(logWarning).toHaveBeenCalledWith(expect.stringContaining("Lock conflict"), { action: "lockedAction" });
    expect(logError).not.toHaveBeenCalled();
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

  it("sanitizes raw messages for unknown errors but still logs the original", async () => {
    const error = new Error("Failed query: select * from profiles where secret = $1");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Something went wrong. Please try again.",
      code: "UNKNOWN",
    });
    // The raw query text is logged for diagnosis but never returned to the UI.
    expect(logError).toHaveBeenCalledWith(error, { action: "testAction" });
  });

  it("maps a ContractError precondition to VALIDATION without sending it to Sentry", async () => {
    const error = contractError("precondition", "Height is required for this shelter type");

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

  it("treats non-precondition ContractErrors as unexpected", async () => {
    const error = contractError("invariant", "occupancy invariant violated");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "updateShelter" },
    );

    expect(result).toMatchObject({ success: false, code: "UNKNOWN" });
    expect(logError).toHaveBeenCalledWith(error, { action: "updateShelter" });
    expect(logWarning).not.toHaveBeenCalled();
  });

  it("sanitizes DATABASE error messages", async () => {
    const error = new ActionError("Failed query: insert into payments ...", "DATABASE");

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "recordPayment" },
    );

    expect(result).toEqual({
      success: false,
      error: "Something went wrong. Please try again.",
      code: "DATABASE",
    });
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

  it("handles non-Error throws with a sanitized message", async () => {
    const result = await withErrorHandling(
      async () => {
        throw "string error";
      },
      { action: "testAction" },
    );

    expect(result).toEqual({
      success: false,
      error: "Something went wrong. Please try again.",
      code: "UNKNOWN",
    });
  });

  it("returns an archived-event write refusal with its message and EVENT_READ_ONLY code", async () => {
    const result = await withErrorHandling(
      async () => {
        throw new EventReadOnlyError();
      },
      { action: "createFeeTier" },
    );

    expect(result).toEqual({
      success: false,
      error: "This event is archived and read-only",
      code: "EVENT_READ_ONLY",
    });
  });

  // PlanLimitError lives in @playa-os/db so it can't extend portal's
  // ActionError. categorizeError must recognize it via duck-typing on
  // the `code` field — this test pins that bridge so a regression in
  // KNOWN_ERROR_CODES or the duck-type predicate is caught immediately.
  it("categorizes PlanLimitError from @playa-os/db as PLAN_LIMIT via duck-typing", async () => {
    const error = new PlanLimitError({
      limitName: "members",
      currentCount: 10,
      maxAllowed: 10,
      planName: "Free",
    });

    const result = await withErrorHandling(
      async () => {
        throw error;
      },
      { action: "inviteUser" },
    );

    expect(result).toEqual({
      success: false,
      error: "Your Free plan allows 10 members. Upgrade your plan to add more.",
      code: "PLAN_LIMIT",
    });
  });

  it("does NOT misclassify foreign errors with a string `code` outside the KNOWN_ERROR_CODES set", async () => {
    // Postgres-style SQLSTATE error: has a string `code` field but value
    // is not in our domain (e.g. "23505" = unique_violation). Must fall
    // through to UNKNOWN, otherwise foreign error codes would poison
    // the Result classification.
    const pgError = Object.assign(new Error("duplicate key"), { code: "23505" });

    const result = await withErrorHandling(
      async () => {
        throw pgError;
      },
      { action: "createProfile" },
    );

    expect(result).toMatchObject({ success: false, code: "UNKNOWN" });
  });
});
