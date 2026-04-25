import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import { registerResources } from "./resources/index.js";
import { registerTools } from "./tools/index.js";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export function createServer(): McpServer {
  const server = new McpServer({
    name: "playaos",
    version: pkg.version,
  });

  registerTools(server);
  registerResources(server);

  return server;
}
