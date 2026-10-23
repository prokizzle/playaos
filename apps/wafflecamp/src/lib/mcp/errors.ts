import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

export { McpError };

export const MCP_UNAUTHORIZED = -32001;
export const MCP_INVALID_PARAMS = -32602;
export const MCP_INTERNAL = -32603;

export function mcpError(code: number, message: string): McpError {
  return new McpError(code, message);
}

export function requireAuthInfo(authInfo: AuthInfo | undefined): AuthInfo {
  if (!authInfo) {
    throw mcpError(MCP_UNAUTHORIZED, "Authentication required");
  }
  return authInfo;
}

/**
 * Returns a sanitized message for the MCP client. The raw Supabase / Result error
 * message can leak internal details (table or column names, constraint names,
 * search paths). Log the raw message via `logError`, surface only a stable
 * tool-tagged string to the client.
 */
function sanitizedMessage(tool: string): string {
  return `Internal error in ${tool}. The error has been logged.`;
}

export function unwrapResult<T>(result: Result<T>, tool?: string): T {
  if (result.success) return result.data;
  logError(new Error(result.error ?? "Action failed"), { action: tool, extra: { source: "mcp" } });
  throw mcpError(MCP_INTERNAL, sanitizedMessage(tool ?? "unknown"));
}

export function throwSupabaseError(error: { message: string } | null, tool: string): void {
  if (!error) return;
  logError(new Error(error.message), { action: tool, extra: { source: "mcp" } });
  throw mcpError(MCP_INTERNAL, sanitizedMessage(tool));
}
