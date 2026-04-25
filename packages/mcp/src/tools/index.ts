import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerReadTools } from "./read.js";

/** Register all PlayaOS MCP tools on the server. */
export function registerTools(server: McpServer): void {
  registerReadTools(server);
}
