import { ZodError } from "zod";

import { ContractError } from "../contracts";
import { ActionError } from "./errors";
import { logError, logWarning } from "./logger";
import type { ErrorCode, Result } from "./result";
import { err } from "./result";

/**
 * Structural check for ContractError that survives Next.js/Turbopack chunk-boundary
 * class duplication. When the thrown instance comes from a different bundle chunk than
 * the ContractError import in this file, `instanceof` evaluates to false even though
 * the error is semantically a ContractError. Checking `name` and the `type` property
 * duck-types around the cross-realm identity failure.
 */
function isContractError(error: unknown): error is ContractError {
  return (
    error instanceof ContractError || (error instanceof Error && error.name === "ContractError" && "type" in error)
  );
}

/**
 * Structural check for ZodError that survives chunk-boundary class duplication.
 */
function isZodError(error: unknown): error is ZodError {
  return error instanceof ZodError || (error instanceof Error && error.name === "ZodError" && "errors" in error);
}

/**
 * Structural check for ActionError that survives chunk-boundary class duplication.
 */
function isActionError(error: unknown): error is ActionError {
  return error instanceof ActionError || (error instanceof Error && error.name === "ActionError" && "code" in error);
}

type ActionContext = {
  action: string;
  userId?: string;
  extra?: Record<string, unknown>;
};

/** Supabase JWT/session errors that indicate an expired or invalid session */
const AUTH_ERROR_PATTERNS = [
  "invalid jwt",
  "bad jwt",
  "bad_jwt",
  "refresh_token_not_found",
  "invalid_grant",
  "jwt expired",
  "invalid refresh token",
];

function isSessionError(error: unknown): boolean {
  // Collect searchable text from both Error instances and plain objects
  // Supabase can throw Error instances or return { code, message } objects
  const parts: string[] = [];

  if (error instanceof Error) {
    parts.push(error.message.toLowerCase());
  } else if (error && typeof error === "object") {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === "string") parts.push(obj.message.toLowerCase());
    if (typeof obj.code === "string") parts.push(obj.code.toLowerCase());
  } else {
    parts.push(String(error).toLowerCase());
  }

  const combined = parts.join(" ");
  return AUTH_ERROR_PATTERNS.some((pattern) => combined.includes(pattern));
}

function extractMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string") {
    return (error as Record<string, unknown>).message as string;
  }
  return String(error);
}

/**
 * Wraps an async action with standardized error handling.
 * - Catches all errors
 * - Logs via environment-aware logger
 * - Returns consistent Result<T> shape
 */
export async function withErrorHandling<T>(fn: () => Promise<T>, ctx: ActionContext): Promise<Result<T>> {
  try {
    const data = await fn();
    return { success: true, data };
  } catch (error) {
    const message = extractMessage(error);

    // Zod validation errors are expected user-facing conditions — extract clean messages,
    // log as warning (not Sentry), and return as VALIDATION errors.
    if (isZodError(error)) {
      const zodMessage = error.errors.map((e) => e.message).join("; ");
      logWarning(zodMessage, ctx);
      return err(zodMessage, "VALIDATION");
    }

    // Contract precondition violations are user-facing validation failures (e.g. missing
    // required fields on legacy records). Treat them as ValidationError so they are logged
    // as warnings rather than Sentry errors, and returned to the client with a VALIDATION code.
    if (isContractError(error) && error.type === "precondition") {
      const contractMessage = error.message.replace(/^Contract violation \(precondition\): /, "");
      logWarning(contractMessage, ctx);
      return err(contractMessage, "VALIDATION");
    }

    // Domain errors (ValidationError, NotFoundError, etc.) are expected user-facing
    // conditions — log to Axiom only, not Sentry, to avoid noise.
    // Supabase session/JWT errors are also expected (expired sessions) — warn, don't alert.
    if (isActionError(error) || isSessionError(error)) {
      logWarning(message, ctx);
    } else {
      logError(error, ctx);
    }

    return err(message, categorizeError(error));
  }
}

function categorizeError(error: unknown): ErrorCode {
  if (isActionError(error)) {
    return error.code;
  }
  if (isSessionError(error)) {
    return "AUTH_REQUIRED";
  }
  return "UNKNOWN";
}
