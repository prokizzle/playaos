/**
 * Helpers for MCP tool handlers. Wrap a tool's business logic with
 * `safeHandler` to convert thrown errors into the MCP error response
 * format and serialize successful results as JSON text.
 */

import { isSafeErrorMessage } from "./error-sanitizer";
import { type ToolResult, toolError, toolSuccess } from "./tool-results";
import { EVENT_READ_ONLY_MESSAGE, EventScopeError } from "./tools/event-scope";

export { toolError, toolSuccess } from "./tool-results";

/**
 * Error thrown by stub tool implementations. Its message is exposed to MCP
 * clients verbatim so AI agents see "this tool is registered but not yet
 * wired up" instead of a generic "Internal error".
 */
export class NotImplementedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotImplementedError";
  }
}

/**
 * Sanitize an error message before exposing it to MCP clients. Auth/scope
 * errors and a small set of user-facing query errors are returned verbatim;
 * everything else (DB errors, drizzle internals, network failures) returns
 * a generic message. The original error is logged to stderr for ops debug.
 *
 * Exported so resource handlers (which throw rather than return ToolResult)
 * can apply the same sanitization policy as tool handlers.
 */
export function sanitizeError(err: unknown): string {
  if (!(err instanceof Error)) {
    // biome-ignore lint/suspicious/noConsole: MCP package — no app logger available
    console.error("[mcp] non-Error thrown:", err);
    return "Internal error";
  }
  // biome-ignore lint/suspicious/noConsole: MCP package — no app logger available
  console.error("[mcp] tool error:", err.name, err.message);

  if (isSafeErrorMessage(err)) return err.message;

  return "Internal error";
}

/**
 * Run `handler`, catch any thrown error, and return the appropriate MCP
 * tool response. Errors are sanitized to avoid leaking internal details
 * (DB schema, stack traces) to AI clients.
 */
export async function safeHandler(handler: () => Promise<unknown>): Promise<ToolResult> {
  try {
    const result = await handler();
    return toolSuccess(result);
  } catch (err) {
    return toolError(toolErrorText(err));
  }
}

/**
 * portal-data `SHIFT_EVENT_READ_ONLY` (shifts/event-participation). Mirrored, not imported:
 * portal-data is external to this bundle, so a static import would put it on the module-load
 * path. `tool-helpers.test.ts` asserts the two strings are equal.
 */
export const SHIFT_EVENT_READ_ONLY_MESSAGE = "This event is archived and its shifts are read-only";

interface EventReadOnlyEnvelope {
  error: string;
  code: "EVENT_READ_ONLY";
  details?: { eventId: string };
}

/**
 * A domain write refused because its event is archived (ADR-128/132), as the `/api/v1` 403
 * EVENT_READ_ONLY envelope, or undefined for any other error.
 *
 * Matched by code, name and message, never `instanceof`: the error comes from the host's
 * `@playa-os/portal-data` and `@playa-os/portal-infra`, which are a different module copy from
 * anything bundled here. Matched:
 * - portal-infra `EventReadOnlyError` (`code: "EVENT_READ_ONLY"`, event id in `extra.eventId`);
 * - portal-data `ShiftEventReadOnlyError` (by name);
 * - portal-infra `ForbiddenError(SHIFT_EVENT_READ_ONLY)` from the shift signup guards.
 *
 * Only these: an `ActionError` at large is never exposed, so its name is not in the sanitizer
 * allowlist. The message is the domain's fixed refusal copy, never DB internals.
 */
function eventReadOnlyEnvelope(err: unknown): EventReadOnlyEnvelope | undefined {
  if (!(err instanceof Error)) return undefined;
  const { code, extra } = err as { code?: unknown; extra?: { eventId?: unknown } };
  if (code === "EVENT_READ_ONLY") {
    const eventId = extra?.eventId;
    const error = err.message || EVENT_READ_ONLY_MESSAGE;
    return typeof eventId === "string"
      ? { error, code: "EVENT_READ_ONLY", details: { eventId } }
      : { error, code: "EVENT_READ_ONLY" };
  }
  const shiftReadOnly =
    err.name === "ShiftEventReadOnlyError" ||
    (err.name === "ActionError" && err.message === SHIFT_EVENT_READ_ONLY_MESSAGE);
  return shiftReadOnly ? { error: err.message || SHIFT_EVENT_READ_ONLY_MESSAGE, code: "EVENT_READ_ONLY" } : undefined;
}

/**
 * Error text for a failed tool call. An event-scope failure (ADR-132) is returned as the same
 * `{ error, code, details }` JSON envelope `/api/v1` sends, so an agent can read the code
 * (`EVENT_REQUIRED`, `NOT_FOUND`, `VALIDATION`, `EVENT_READ_ONLY`) and retry with a listed
 * `eventId`. A domain refusal for an archived event gets the same envelope with
 * `EVENT_READ_ONLY`. Messages and details hold only the caller's own org's event names and ids,
 * never DB internals.
 */
function toolErrorText(err: unknown): string {
  if (err instanceof EventScopeError) return JSON.stringify(err.toJSON(), null, 2);
  const readOnly = eventReadOnlyEnvelope(err);
  if (readOnly) return JSON.stringify(readOnly, null, 2);
  return sanitizeError(err);
}

/**
 * Like `safeHandler`, but for tools that drive a ChatGPT Apps SDK widget: the
 * handler's value is returned BOTH as JSON text (for non-widget clients) and as
 * `structuredContent` (which the widget reads via `window.openai.toolOutput`),
 * with the widget `_meta` attached. Errors are sanitized the same way.
 */
export async function safeWidgetHandler(
  meta: Record<string, unknown>,
  // Interfaces (e.g. PackingItemCard) lack an index signature; accept any object payload.
  handler: () => Promise<object>,
): Promise<ToolResult> {
  try {
    const value = await handler();
    return {
      content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
      structuredContent: value as Record<string, unknown>,
      _meta: meta,
    };
  } catch (err) {
    return toolError(toolErrorText(err));
  }
}

/**
 * Run a resource read `handler`, catch any thrown error, and re-throw it
 * with a sanitized message. Resources don't have an `isError` field on
 * their result type, so failures must propagate as thrown errors — but we
 * still don't want to leak DB internals to AI clients. The original error
 * is logged to stderr by `sanitizeError`.
 *
 * If the sanitized message matches the original error's message (i.e. the
 * error was already "safe" — auth/scope/whitelisted), rethrow the original
 * error so the class name and stack are preserved for ops debugging.
 * Otherwise wrap in a new Error and attach the original via `cause` so the
 * full chain is still recoverable from the logs.
 */
export async function safeResource<T>(handler: () => Promise<T>): Promise<T> {
  try {
    return await handler();
  } catch (err) {
    const message = sanitizeError(err);
    if (err instanceof Error && err.message === message) {
      throw err;
    }
    throw new Error(message, { cause: err });
  }
}
