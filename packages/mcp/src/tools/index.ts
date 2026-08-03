import type { McpServer } from "@modelcontextprotocol/server";

import { registerReadTools } from "./read.js";
import { registerWriteTools } from "./write.js";

/** Register all PlayaOS MCP tools on the server. */
export function registerTools(server: McpServer): void {
  registerReadTools(server);
  registerWriteTools(server);
}
