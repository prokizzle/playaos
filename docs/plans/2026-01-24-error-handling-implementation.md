# Error Handling Standardization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Centralize error handling into `lib/errors/` module, reducing Sentry coupling from 50+ files to 1.

**Architecture:** Result<T> discriminated union for action returns, typed error classes for categorization, withErrorHandling() wrapper for automatic logging/Sentry, environment-aware logger.

**Tech Stack:** TypeScript, Sentry, Next.js server actions, React hooks

---

## Task 1: Create Result Type

**Files:**
- Create: `src/lib/errors/result.ts`
- Test: `src/lib/errors/result.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/errors/result.test.ts
import { ok, err, type Result } from "./result";

describe("Result type", () => {
  describe("ok()", () => {
    it("creates success result with data", () => {
      const result = ok({ id: "123" });

      expect(result.success).toBe(true);
      expect(result.data).toEqual({ id: "123" });
    });

    it("creates success result with void data", () => {
      const result = ok(undefined);

      expect(result.success).toBe(true);
      expect(result.data).toBeUndefined();
    });
  });

  describe("err()", () => {
    it("creates failure result with message", () => {
      const result = err("Something went wrong");

      expect(result.success).toBe(false);
      expect(result.error).toBe("Something went wrong");
      expect(result.code).toBe("UNKNOWN");
    });

    it("creates failure result with code", () => {
      const result = err("Not authenticated", "AUTH_REQUIRED");

      expect(result.success).toBe(false);
      expect(result.error).toBe("Not authenticated");
      expect(result.code).toBe("AUTH_REQUIRED");
    });
  });

  describe("type narrowing", () => {
    it("narrows to success type", () => {
      const result: Result<{ id: string }> = ok({ id: "123" });

      if (result.success) {
        // TypeScript should know result.data exists
        expect(result.data.id).toBe("123");
      }
    });

    it("narrows to failure type", () => {
      const result: Result<{ id: string }> = err("Failed", "NOT_FOUND");

      if (!result.success) {
        // TypeScript should know result.error exists
        expect(result.error).toBe("Failed");
        expect(result.code).toBe("NOT_FOUND");
      }
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/errors/result.test.ts`
Expected: FAIL with "Cannot find module './result'"

**Step 3: Write the implementation**

```typescript
// src/lib/errors/result.ts

/** Known error codes for programmatic handling */
export type ErrorCode =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "DATABASE"
  | "UNKNOWN";

/** Success case - includes data payload */
type Success<T> = { success: true; data: T };

/** Failure case - includes error message and optional code */
type Failure = { success: false; error: string; code: ErrorCode };

/** Discriminated union for action results */
export type Result<T = void> = Success<T> | Failure;

/** Helper to create success result */
export const ok = <T>(data: T): Success<T> => ({ success: true, data });

/** Helper to create failure result */
export const err = (error: string, code: ErrorCode = "UNKNOWN"): Failure => ({
  success: false,
  error,
  code,
});
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/errors/result.test.ts`
Expected: PASS (all 5 tests)

**Step 5: Commit**

```bash
git add src/lib/errors/result.ts src/lib/errors/result.test.ts
git commit -m "feat(errors): add Result<T> type with ok/err helpers"
```

---

## Task 2: Create Error Classes

**Files:**
- Create: `src/lib/errors/errors.ts`
- Test: `src/lib/errors/errors.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/errors/errors.test.ts
import {
  ActionError,
  AuthError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError,
} from "./errors";

describe("Error classes", () => {
  describe("ActionError", () => {
    it("creates error with message, code, and extra", () => {
      const error = new ActionError("Test error", "DATABASE", { query: "SELECT" });

      expect(error.message).toBe("Test error");
      expect(error.code).toBe("DATABASE");
      expect(error.extra).toEqual({ query: "SELECT" });
      expect(error.name).toBe("ActionError");
      expect(error).toBeInstanceOf(Error);
    });
  });

  describe("AuthError", () => {
    it("creates with default message", () => {
      const error = new AuthError();

      expect(error.message).toBe("Not authenticated");
      expect(error.code).toBe("AUTH_REQUIRED");
    });

    it("creates with custom message", () => {
      const error = new AuthError("Session expired");

      expect(error.message).toBe("Session expired");
      expect(error.code).toBe("AUTH_REQUIRED");
    });
  });

  describe("ForbiddenError", () => {
    it("creates with default message", () => {
      const error = new ForbiddenError();

      expect(error.message).toBe("Permission denied");
      expect(error.code).toBe("FORBIDDEN");
    });
  });

  describe("NotFoundError", () => {
    it("creates with resource name only", () => {
      const error = new NotFoundError("Shelter");

      expect(error.message).toBe("Shelter not found");
      expect(error.code).toBe("NOT_FOUND");
    });

    it("creates with resource name and id", () => {
      const error = new NotFoundError("Shelter", "abc-123");

      expect(error.message).toBe("Shelter not found: abc-123");
      expect(error.code).toBe("NOT_FOUND");
    });
  });

  describe("ConflictError", () => {
    it("creates with message", () => {
      const error = new ConflictError("Shelter is at capacity");

      expect(error.message).toBe("Shelter is at capacity");
      expect(error.code).toBe("CONFLICT");
    });
  });

  describe("ValidationError", () => {
    it("creates with message only", () => {
      const error = new ValidationError("Invalid input");

      expect(error.message).toBe("Invalid input");
      expect(error.code).toBe("VALIDATION");
      expect(error.fields).toBeUndefined();
    });

    it("creates with field errors", () => {
      const error = new ValidationError("Validation failed", {
        email: "Invalid email format",
        name: "Required",
      });

      expect(error.message).toBe("Validation failed");
      expect(error.code).toBe("VALIDATION");
      expect(error.fields).toEqual({
        email: "Invalid email format",
        name: "Required",
      });
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/errors/errors.test.ts`
Expected: FAIL with "Cannot find module './errors'"

**Step 3: Write the implementation**

```typescript
// src/lib/errors/errors.ts
import type { ErrorCode } from "./result";

/** Base class for all action errors */
export class ActionError extends Error {
  constructor(
    message: string,
    public code: ErrorCode,
    public extra?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ActionError";
  }
}

/** User is not authenticated */
export class AuthError extends ActionError {
  constructor(message = "Not authenticated") {
    super(message, "AUTH_REQUIRED");
  }
}

/** User lacks permission for this action */
export class ForbiddenError extends ActionError {
  constructor(message = "Permission denied") {
    super(message, "FORBIDDEN");
  }
}

/** Resource not found */
export class NotFoundError extends ActionError {
  constructor(resource: string, id?: string) {
    super(
      id ? `${resource} not found: ${id}` : `${resource} not found`,
      "NOT_FOUND"
    );
  }
}

/** Business rule violation (capacity, duplicates, etc.) */
export class ConflictError extends ActionError {
  constructor(message: string) {
    super(message, "CONFLICT");
  }
}

/** Input validation failed */
export class ValidationError extends ActionError {
  constructor(message: string, public fields?: Record<string, string>) {
    super(message, "VALIDATION", fields ? { fields } : undefined);
  }
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/errors/errors.test.ts`
Expected: PASS (all 9 tests)

**Step 5: Commit**

```bash
git add src/lib/errors/errors.ts src/lib/errors/errors.test.ts
git commit -m "feat(errors): add typed error classes"
```

---

## Task 3: Create Environment-Aware Logger

**Files:**
- Create: `src/lib/errors/logger.ts`
- Test: `src/lib/errors/logger.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/errors/logger.test.ts
import * as Sentry from "@sentry/nextjs";
import { logError, logWarning, logInfo } from "./logger";

// Mock Sentry
jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  addBreadcrumb: jest.fn(),
}));

describe("Logger", () => {
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  describe("in development", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("logError logs to console", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction" });

      expect(console.error).toHaveBeenCalledWith(
        "[testAction]",
        "Test error",
        ""
      );
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("logWarning logs to console", () => {
      logWarning("Warning message", { action: "testAction" });

      expect(console.warn).toHaveBeenCalledWith(
        "[testAction]",
        "Warning message",
        ""
      );
      expect(Sentry.captureMessage).not.toHaveBeenCalled();
    });

    it("logInfo logs to console", () => {
      logInfo("Info message", { action: "testAction" });

      expect(console.log).toHaveBeenCalledWith(
        "[testAction]",
        "Info message",
        ""
      );
      expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
    });
  });

  describe("in production", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("logError sends to Sentry", () => {
      const error = new Error("Test error");
      logError(error, { action: "testAction", userId: "user-123" });

      expect(Sentry.captureException).toHaveBeenCalledWith(error, {
        tags: { action: "testAction" },
        user: { id: "user-123" },
        extra: undefined,
      });
      expect(console.error).not.toHaveBeenCalled();
    });

    it("logWarning sends to Sentry", () => {
      logWarning("Warning message", { action: "testAction" });

      expect(Sentry.captureMessage).toHaveBeenCalledWith("Warning message", {
        level: "warning",
        tags: { action: "testAction" },
        extra: undefined,
      });
    });

    it("logInfo adds Sentry breadcrumb", () => {
      logInfo("Info message", { action: "testAction", extra: { key: "value" } });

      expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
        message: "Info message",
        category: "testAction",
        data: { key: "value" },
        level: "info",
      });
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/errors/logger.test.ts`
Expected: FAIL with "Cannot find module './logger'"

**Step 3: Write the implementation**

```typescript
// src/lib/errors/logger.ts
import * as Sentry from "@sentry/nextjs";

type LogContext = {
  action?: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

const isDev = process.env.NODE_ENV === "development";

/**
 * Log an error - Sentry in prod, console in dev.
 */
export function logError(error: unknown, ctx: LogContext = {}) {
  const message = error instanceof Error ? error.message : String(error);

  if (isDev) {
    console.error(`[${ctx.action ?? "error"}]`, message, ctx.extra ?? "");
  } else {
    Sentry.captureException(error, {
      tags: ctx.action ? { action: ctx.action } : undefined,
      user: ctx.userId ? { id: ctx.userId } : undefined,
      extra: ctx.extra,
    });
  }
}

/**
 * Log a warning - Sentry message in prod, console.warn in dev.
 */
export function logWarning(message: string, ctx: LogContext = {}) {
  if (isDev) {
    console.warn(`[${ctx.action ?? "warn"}]`, message, ctx.extra ?? "");
  } else {
    Sentry.captureMessage(message, {
      level: "warning",
      tags: ctx.action ? { action: ctx.action } : undefined,
      extra: ctx.extra,
    });
  }
}

/**
 * Log info - console only (dev), breadcrumb in prod.
 */
export function logInfo(message: string, ctx: LogContext = {}) {
  if (isDev) {
    console.log(`[${ctx.action ?? "info"}]`, message, ctx.extra ?? "");
  } else {
    Sentry.addBreadcrumb({
      message,
      category: ctx.action ?? "info",
      data: ctx.extra,
      level: "info",
    });
  }
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/errors/logger.test.ts`
Expected: PASS (all 6 tests)

**Step 5: Commit**

```bash
git add src/lib/errors/logger.ts src/lib/errors/logger.test.ts
git commit -m "feat(errors): add environment-aware logger"
```

---

## Task 4: Create Error Handler Wrapper

**Files:**
- Create: `src/lib/errors/handler.ts`
- Test: `src/lib/errors/handler.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/errors/handler.test.ts
import { withErrorHandling } from "./handler";
import { AuthError, NotFoundError, ActionError } from "./errors";
import { logError } from "./logger";

jest.mock("./logger", () => ({
  logError: jest.fn(),
}));

describe("withErrorHandling", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns success result when function succeeds", async () => {
    const result = await withErrorHandling(
      async () => ({ id: "123" }),
      { action: "testAction" }
    );

    expect(result).toEqual({ success: true, data: { id: "123" } });
    expect(logError).not.toHaveBeenCalled();
  });

  it("returns success result with undefined data", async () => {
    const result = await withErrorHandling(
      async () => undefined,
      { action: "testAction" }
    );

    expect(result).toEqual({ success: true, data: undefined });
  });

  it("returns failure result when function throws Error", async () => {
    const error = new Error("Something went wrong");

    const result = await withErrorHandling(
      async () => { throw error; },
      { action: "testAction" }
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
      async () => { throw error; },
      { action: "testAction" }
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
      async () => { throw error; },
      { action: "testAction" }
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
      async () => { throw error; },
      { action: "createShelter", userId: "user-123", extra: { key: "value" } }
    );

    expect(logError).toHaveBeenCalledWith(error, {
      action: "createShelter",
      userId: "user-123",
      extra: { key: "value" },
    });
  });

  it("handles non-Error throws", async () => {
    const result = await withErrorHandling(
      async () => { throw "string error"; },
      { action: "testAction" }
    );

    expect(result).toEqual({
      success: false,
      error: "string error",
      code: "UNKNOWN",
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/errors/handler.test.ts`
Expected: FAIL with "Cannot find module './handler'"

**Step 3: Write the implementation**

```typescript
// src/lib/errors/handler.ts
import type { Result, ErrorCode } from "./result";
import { err } from "./result";
import { ActionError } from "./errors";
import { logError } from "./logger";

type ActionContext = {
  action: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

/**
 * Wraps an async action with standardized error handling.
 * - Catches all errors
 * - Logs via environment-aware logger
 * - Returns consistent Result<T> shape
 */
export async function withErrorHandling<T>(
  fn: () => Promise<T>,
  ctx: ActionContext
): Promise<Result<T>> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    logError(error, ctx);

    return err(message, categorizeError(error));
  }
}

function categorizeError(error: unknown): ErrorCode {
  if (error instanceof ActionError) {
    return error.code;
  }
  return "UNKNOWN";
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/errors/handler.test.ts`
Expected: PASS (all 7 tests)

**Step 5: Commit**

```bash
git add src/lib/errors/handler.ts src/lib/errors/handler.test.ts
git commit -m "feat(errors): add withErrorHandling wrapper"
```

---

## Task 5: Create Helper Functions

**Files:**
- Create: `src/lib/errors/helpers.ts`
- Test: `src/lib/errors/helpers.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/errors/helpers.test.ts
import { requireAuth, unwrap, unwrapMutation } from "./helpers";
import { AuthError, NotFoundError, ActionError } from "./errors";
import { createClient } from "@/lib/supabase/server";

jest.mock("@/lib/supabase/server", () => ({
  createClient: jest.fn(),
}));

describe("helpers", () => {
  describe("requireAuth", () => {
    it("returns user when authenticated", async () => {
      const mockUser = { id: "user-123", email: "test@example.com" };
      (createClient as jest.Mock).mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({ data: { user: mockUser } }),
        },
      });

      const user = await requireAuth();

      expect(user).toEqual(mockUser);
    });

    it("throws AuthError when not authenticated", async () => {
      (createClient as jest.Mock).mockResolvedValue({
        auth: {
          getUser: jest.fn().mockResolvedValue({ data: { user: null } }),
        },
      });

      await expect(requireAuth()).rejects.toThrow(AuthError);
      await expect(requireAuth()).rejects.toThrow("Not authenticated");
    });
  });

  describe("unwrap", () => {
    it("returns data when no error and data exists", () => {
      const result = { data: { id: "123", name: "Test" }, error: null };

      const data = unwrap(result, "Shelter");

      expect(data).toEqual({ id: "123", name: "Test" });
    });

    it("throws ActionError with DATABASE code when error exists", () => {
      const result = { data: null, error: { message: "Connection failed" } };

      expect(() => unwrap(result, "Shelter")).toThrow(ActionError);
      expect(() => unwrap(result, "Shelter")).toThrow("Connection failed");
    });

    it("throws NotFoundError when data is null and no error", () => {
      const result = { data: null, error: null };

      expect(() => unwrap(result, "Shelter")).toThrow(NotFoundError);
      expect(() => unwrap(result, "Shelter")).toThrow("Shelter not found");
    });
  });

  describe("unwrapMutation", () => {
    it("returns void when no error", () => {
      const result = { error: null };

      expect(() => unwrapMutation(result)).not.toThrow();
    });

    it("throws ActionError with DATABASE code when error exists", () => {
      const result = { error: { message: "Constraint violation" } };

      expect(() => unwrapMutation(result)).toThrow(ActionError);
      expect(() => unwrapMutation(result)).toThrow("Constraint violation");
    });
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/errors/helpers.test.ts`
Expected: FAIL with "Cannot find module './helpers'"

**Step 3: Write the implementation**

```typescript
// src/lib/errors/helpers.ts
import { createClient } from "@/lib/supabase/server";
import { AuthError, NotFoundError, ActionError } from "./errors";

/**
 * Get authenticated user or throw AuthError.
 * Replaces the repeated auth check pattern.
 */
export async function requireAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) throw new AuthError();
  return user;
}

/**
 * Unwrap Supabase query result or throw appropriate error.
 * Handles the { data, error } pattern from Supabase.
 */
export function unwrap<T>(
  result: { data: T | null; error: { message: string } | null },
  resourceName: string
): T {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
  if (result.data === null) {
    throw new NotFoundError(resourceName);
  }
  return result.data;
}

/**
 * Unwrap Supabase mutation (insert/update/delete).
 * Only checks for error, doesn't require data.
 */
export function unwrapMutation(result: {
  error: { message: string } | null;
}): void {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/errors/helpers.test.ts`
Expected: PASS (all 6 tests)

**Step 5: Commit**

```bash
git add src/lib/errors/helpers.ts src/lib/errors/helpers.test.ts
git commit -m "feat(errors): add requireAuth and unwrap helpers"
```

---

## Task 6: Create Barrel Export

**Files:**
- Create: `src/lib/errors/index.ts`

**Step 1: Write the barrel export**

```typescript
// src/lib/errors/index.ts
export * from "./result";
export * from "./errors";
export * from "./handler";
export * from "./helpers";
export * from "./logger";
```

**Step 2: Verify imports work**

Run: `pnpm build`
Expected: Build succeeds with no errors

**Step 3: Commit**

```bash
git add src/lib/errors/index.ts
git commit -m "feat(errors): add barrel export"
```

---

## Task 7: Create useAction Hook

**Files:**
- Create: `src/lib/hooks/use-action.ts`
- Test: `src/lib/hooks/use-action.test.ts`

**Step 1: Write the failing test**

```typescript
// src/lib/hooks/use-action.test.ts
import { renderHook, act } from "@testing-library/react";
import { useAction } from "./use-action";
import type { Result } from "@/lib/errors/result";

describe("useAction", () => {
  it("returns initial state", () => {
    const mockAction = jest.fn();
    const { result } = renderHook(() => useAction(mockAction));

    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets loading during execution", async () => {
    let resolve: (value: Result<{ id: string }>) => void;
    const mockAction = jest.fn(
      () => new Promise<Result<{ id: string }>>((r) => { resolve = r; })
    );

    const { result } = renderHook(() => useAction(mockAction));

    let executePromise: Promise<{ id: string } | null>;
    act(() => {
      executePromise = result.current.execute();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolve({ success: true, data: { id: "123" } });
      await executePromise;
    });

    expect(result.current.loading).toBe(false);
  });

  it("returns data on success", async () => {
    const mockAction = jest.fn().mockResolvedValue({
      success: true,
      data: { id: "123" },
    });

    const { result } = renderHook(() => useAction(mockAction));

    let data: { id: string } | null = null;
    await act(async () => {
      data = await result.current.execute();
    });

    expect(data).toEqual({ id: "123" });
    expect(result.current.error).toBeNull();
  });

  it("sets error on failure", async () => {
    const mockAction = jest.fn().mockResolvedValue({
      success: false,
      error: "Something went wrong",
      code: "UNKNOWN",
    });

    const { result } = renderHook(() => useAction(mockAction));

    let data: unknown = null;
    await act(async () => {
      data = await result.current.execute();
    });

    expect(data).toBeNull();
    expect(result.current.error).toBe("Something went wrong");
  });

  it("clears error on new execution", async () => {
    const mockAction = jest
      .fn()
      .mockResolvedValueOnce({ success: false, error: "Error", code: "UNKNOWN" })
      .mockResolvedValueOnce({ success: true, data: { id: "123" } });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBe("Error");

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBeNull();
  });

  it("clearError clears the error", async () => {
    const mockAction = jest.fn().mockResolvedValue({
      success: false,
      error: "Error",
      code: "UNKNOWN",
    });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBe("Error");

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it("passes arguments to action", async () => {
    const mockAction = jest.fn().mockResolvedValue({ success: true, data: undefined });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute("arg1", 42);
    });

    expect(mockAction).toHaveBeenCalledWith("arg1", 42);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/hooks/use-action.test.ts`
Expected: FAIL with "Cannot find module './use-action'"

**Step 3: Write the implementation**

```typescript
// src/lib/hooks/use-action.ts
"use client";

import { useState } from "react";
import type { Result } from "@/lib/errors/result";

export function useAction<T, Args extends unknown[]>(
  action: (...args: Args) => Promise<Result<T>>
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = async (...args: Args): Promise<T | null> => {
    setLoading(true);
    setError(null);

    const result = await action(...args);
    setLoading(false);

    if (!result.success) {
      setError(result.error);
      return null;
    }
    return result.data;
  };

  return { execute, loading, error, clearError: () => setError(null) };
}
```

**Step 4: Run test to verify it passes**

Run: `pnpm test src/lib/hooks/use-action.test.ts`
Expected: PASS (all 7 tests)

**Step 5: Commit**

```bash
git add src/lib/hooks/use-action.ts src/lib/hooks/use-action.test.ts
git commit -m "feat(hooks): add useAction hook for consuming Result<T>"
```

---

## Task 8: Pilot Migration - Shelter Actions

**Files:**
- Modify: `src/app/(portal)/member/shelter/actions.ts`
- Modify: Tests if they exist for this file

**Step 1: Update imports**

Replace Sentry import and add error imports:

```typescript
// Remove: import * as Sentry from "@sentry/nextjs";
// Add:
import {
  withErrorHandling,
  requireAuth,
  unwrap,
  ConflictError,
  NotFoundError,
} from "@/lib/errors";
```

**Step 2: Migrate createShelter**

```typescript
export async function createShelter(formData: FormData) {
  return withErrorHandling(async () => {
    const user = await requireAuth();
    const supabase = await createClient();

    const shelterType = formData.get("shelter_type") as string;
    const name = formData.get("name") as string;
    const maxOccupants = parseInt(formData.get("max_occupants") as string) || 1;
    const rvLengthFt = formData.get("rv_length_ft")
      ? parseInt(formData.get("rv_length_ft") as string)
      : null;
    const rvAmperage = formData.get("rv_amperage")
      ? parseInt(formData.get("rv_amperage") as string)
      : null;

    const year = new Date().getFullYear();

    // Check if user already owns a shelter this year
    const { data: existingShelter } = await supabase
      .from("shelters")
      .select("id")
      .eq("owner_user_id", user.id)
      .eq("year", year)
      .single();

    if (existingShelter) {
      throw new ConflictError("You already have a shelter registered for this year");
    }

    // Create shelter
    const shelter = unwrap(
      await supabase
        .from("shelters")
        .insert({
          owner_user_id: user.id,
          name,
          shelter_type: shelterType,
          rv_length_ft: rvLengthFt,
          rv_amperage: rvAmperage,
          max_occupants: maxOccupants,
          year,
        })
        .select()
        .single(),
      "Shelter"
    );

    // Create owner assignment
    await supabase.from("shelter_assignments").insert({
      shelter_id: shelter.id,
      user_id: user.id,
      is_owner: true,
      status: "confirmed",
    });

    // Recalculate fees if RV
    if (shelterType === "rv" && rvAmperage) {
      const fees = await calculateMemberFees(user.id, shelterType, rvAmperage, null);
      await updateMemberFees(user.id, fees.feeTierId, fees.finalAmount, fees.discountCodeId);
    }

    revalidatePath("/member/shelter");
    return { shelterId: shelter.id };
  }, { action: "createShelter" });
}
```

**Step 3: Migrate joinShelter and leaveShelter similarly**

Apply the same pattern to remaining functions.

**Step 4: Run tests**

Run: `pnpm test`
Expected: All tests pass (may need to update test assertions)

**Step 5: Commit**

```bash
git add src/app/(portal)/member/shelter/actions.ts
git commit -m "refactor(shelter): migrate to standardized error handling"
```

---

## Task 9: Update CLAUDE.md

**Files:**
- Modify: `CLAUDE.md`

**Step 1: Add Error Handling section**

Add after the "Server Actions" section:

```markdown
## Error Handling
- Use `withErrorHandling()` wrapper for all server actions
- Throw typed errors: `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError`
- Use `requireAuth()` instead of manual auth checks
- Use `unwrap()` for Supabase queries, `unwrapMutation()` for mutations
- All actions return `Result<T>` - check `result.success` in components
- Logger routes to Sentry in prod, console in dev
```

**Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: add error handling patterns to CLAUDE.md"
```

---

## Summary

| Task | Description | Tests |
|------|-------------|-------|
| 1 | Result<T> type | 5 |
| 2 | Error classes | 9 |
| 3 | Logger | 6 |
| 4 | Handler wrapper | 7 |
| 5 | Helpers | 6 |
| 6 | Barrel export | - |
| 7 | useAction hook | 7 |
| 8 | Pilot migration | - |
| 9 | CLAUDE.md update | - |

**Total new tests:** 40
