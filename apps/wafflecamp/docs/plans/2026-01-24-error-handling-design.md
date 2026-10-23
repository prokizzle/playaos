# Error Handling Standardization Design

**Date:** 2026-01-24
**Status:** Draft
**Scope:** Centralize error handling across all server actions

---

## Problem Statement

The codebase has scattered error handling patterns:
- Sentry imports in 50+ files
- Inconsistent return types (`{ error }`, `{ success }`, `void`)
- Repeated auth check boilerplate in every action
- No environment-aware logging (Sentry in dev is noisy)

**Goal:** Reduce error handling coupling from 50+ files to a single `lib/errors/` module.

---

## Design Overview

### File Structure

```
lib/errors/
├── index.ts          # Re-exports everything
├── result.ts         # Result<T>, ok(), err()
├── errors.ts         # ActionError, AuthError, NotFoundError, etc.
├── handler.ts        # withErrorHandling()
├── helpers.ts        # requireAuth(), unwrap(), unwrapMutation()
└── logger.ts         # logError(), logWarning(), logInfo()

lib/hooks/
└── use-action.ts     # useAction() hook for components
```

---

## Component Specifications

### 1. Result Type (`lib/errors/result.ts`)

```typescript
/** Success case - includes optional data payload */
type Success<T = void> = { success: true; data: T };

/** Failure case - includes error message and optional code */
type Failure = { success: false; error: string; code?: ErrorCode };

/** Discriminated union for action results */
export type Result<T = void> = Success<T> | Failure;

/** Known error codes for programmatic handling */
export type ErrorCode =
  | "AUTH_REQUIRED"      // User not logged in
  | "FORBIDDEN"          // User lacks permission
  | "NOT_FOUND"          // Resource doesn't exist
  | "VALIDATION"         // Invalid input
  | "CONFLICT"           // Already exists, capacity full, etc.
  | "DATABASE"           // Supabase error
  | "UNKNOWN";           // Unexpected error

/** Helper to create success result */
export const ok = <T>(data: T): Success<T> => ({ success: true, data });

/** Helper to create failure result */
export const err = (error: string, code: ErrorCode = "UNKNOWN"): Failure =>
  ({ success: false, error, code });
```

### 2. Error Classes (`lib/errors/errors.ts`)

```typescript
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
    super(id ? `${resource} not found: ${id}` : `${resource} not found`, "NOT_FOUND");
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
    super(message, "VALIDATION", { fields });
  }
}
```

### 3. Environment-Aware Logger (`lib/errors/logger.ts`)

```typescript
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

### 4. Error Handler Wrapper (`lib/errors/handler.ts`)

```typescript
import { Result, err, ErrorCode } from "./result";
import { ActionError } from "./errors";
import { logError } from "./logger";

type ActionContext = {
  action: string;              // e.g., "createShelter"
  userId?: string;             // For Sentry user context
  extra?: Record<string, unknown>; // Additional context
};

/**
 * Wraps an async action with standardized error handling.
 * - Catches all errors
 * - Reports to Sentry with context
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
    const message = error instanceof Error ? error.message : "Unknown error";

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

### 5. Helper Functions (`lib/errors/helpers.ts`)

```typescript
import { createClient } from "@/lib/supabase/server";
import { AuthError, NotFoundError, ActionError } from "./errors";

/**
 * Get authenticated user or throw AuthError.
 * Replaces the repeated auth check pattern.
 */
export async function requireAuth() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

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
export function unwrapMutation(
  result: { error: { message: string } | null }
): void {
  if (result.error) {
    throw new ActionError(result.error.message, "DATABASE");
  }
}
```

### 6. Barrel Export (`lib/errors/index.ts`)

```typescript
export * from "./result";
export * from "./errors";
export * from "./handler";
export * from "./helpers";
export * from "./logger";
```

### 7. useAction Hook (`lib/hooks/use-action.ts`)

```typescript
import { useState } from "react";
import { Result } from "@/lib/errors/result";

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

---

## Migration Example

### Before (current pattern)

```typescript
export async function createShelter(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { data: existingShelter } = await supabase
    .from("shelters").select("id").eq("owner_user_id", user.id).single();

  if (existingShelter) {
    return { error: "You already have a shelter registered for this year" };
  }

  const { data: shelter, error: shelterError } = await supabase
    .from("shelters").insert({...}).select().single();

  if (shelterError) return { error: shelterError.message };

  try {
    await calculateMemberFees(user.id, shelterType, rvAmperage, null);
  } catch (error) {
    Sentry.captureException(error, {
      tags: { action: "createShelter" },
      extra: { userId: user.id, shelterType },
    });
  }

  revalidatePath("/member/shelter");
  return { success: true, shelterId: shelter.id };
}
```

### After (new pattern)

```typescript
import { withErrorHandling, requireAuth, unwrap, ConflictError } from "@/lib/errors";

export async function createShelter(formData: FormData) {
  return withErrorHandling(async () => {
    const user = await requireAuth();
    const supabase = await createClient();

    const { data: existingShelter } = await supabase
      .from("shelters").select("id").eq("owner_user_id", user.id).single();

    if (existingShelter) {
      throw new ConflictError("You already have a shelter registered for this year");
    }

    const shelter = unwrap(
      await supabase.from("shelters").insert({...}).select().single(),
      "Shelter"
    );

    await calculateMemberFees(user.id, shelterType, rvAmperage, null);

    revalidatePath("/member/shelter");
    return { shelterId: shelter.id };
  }, { action: "createShelter" });
}
```

### Component Update

```typescript
// Before
const result = await createShelter(formData);
if (result.error) {
  setError(result.error);
}

// After
const result = await createShelter(formData);
if (!result.success) {
  setError(result.error);
  if (result.code === "AUTH_REQUIRED") {
    router.push("/login");
  }
  return;
}
// TypeScript knows result.data exists
console.log("Created:", result.data.shelterId);
```

---

## Migration Strategy

| Phase | Scope | Description |
|-------|-------|-------------|
| 1 | Infrastructure | Create all files in `lib/errors/` and `lib/hooks/` |
| 2 | Pilot | Migrate `shelter/actions.ts` as proof of concept |
| 3 | Tests | Update test assertions for new `{ success, data }` shape |
| 4 | Rollout | Migrate remaining action files incrementally |
| 5 | Components | Update `if (result.error)` → `if (!result.success)` as needed |

**Key principle:** Old and new patterns can coexist during migration.

---

## Test Updates

```typescript
// Before
expect(result).toEqual({ success: true });
expect(result).toEqual({ error: "Not authenticated" });

// After
expect(result).toEqual({ success: true, data: { shelterId: "123" } });
expect(result).toEqual({ success: false, error: "Not authenticated", code: "AUTH_REQUIRED" });
```

---

## Benefits

- **Centralized logging:** Sentry imports go from 50+ files → 1 file
- **Type safety:** `Result<T>` makes error handling explicit in types
- **Less boilerplate:** `requireAuth()` and `unwrap()` eliminate repeated checks
- **Environment-aware:** Console in dev, Sentry in prod
- **Incremental adoption:** Migrate one file at a time
- **Testable:** Error classes can be asserted on directly

---

## CLAUDE.md Updates

After implementation, update CLAUDE.md:

```markdown
## Error Handling
- Use `withErrorHandling()` wrapper for all server actions
- Throw typed errors: `AuthError`, `NotFoundError`, `ConflictError`, `ValidationError`
- Use `requireAuth()` instead of manual auth checks
- Use `unwrap()` for Supabase queries, `unwrapMutation()` for mutations
- All actions return `Result<T>` - check `result.success` in components
```
