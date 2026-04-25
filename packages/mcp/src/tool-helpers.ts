/**
 * Helpers for MCP tool handlers. Wrap a tool's business logic with
 * `safeHandler` to convert thrown errors into the MCP error response
 * format and serialize successful results as JSON text.
 */

interface ToolTextContent {
  type: "text";
  text: string;
}

interface ToolResult {
  [key: string]: unknown;
  content: ToolTextContent[];
  isError?: boolean;
}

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

/** Error classes whose messages are safe to expose to MCP clients verbatim. */
const SAFE_ERROR_NAMES = new Set([
  "InvalidApiKeyError",
  "InsufficientScopeError",
  "MissingApiKeyError",
  "NotImplementedError",
  "ZodError",
]);

/**
 * Sentinel substrings that indicate intentional user-facing messages
 * (thrown by query helpers). Anything else is treated as internal.
 */
const SAFE_MESSAGE_PREFIXES = [
  "Member not found",
  "Organization not found",
  "Application not found",
  "Shift not found",
  "Shift is full",
  "Member is already signed up",
  "Failed to sign up for shift",
];

/**
 * Format a successful result as MCP tool content. Wraps the value in a
 * single text block with JSON-stringified body so AI agents can parse it.
 */
export function toolSuccess(value: unknown): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  };
}

/**
 * Format an error as an MCP tool error response. The MCP SDK marks these
 * with `isError: true` so clients can distinguish failures from successes
 * even though both are returned as content.
 */
export function toolError(message: string): ToolResult {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

/**
 * Sanitize an error message before exposing it to MCP clients. Auth/scope
 * errors and a small set of user-facing query errors are returned verbatim;
 * everything else (DB errors, drizzle internals, network failures) returns
 * a generic message. The original error is logged to stderr for ops debug.
 */
function sanitizeError(err: unknown): string {
  if (!(err instanceof Error)) {
    console.error("[mcp] non-Error thrown:", err);
    return "Internal error";
  }
  console.error("[mcp] tool error:", err.name, err.message);

  if (SAFE_ERROR_NAMES.has(err.name)) return err.message;
  if (SAFE_MESSAGE_PREFIXES.some((p) => err.message.startsWith(p))) return err.message;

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
    return toolError(sanitizeError(err));
  }
}
