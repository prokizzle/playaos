import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createServer } from "./index.js";

async function main() {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  // biome-ignore lint/suspicious/noConsole: MCP process startup — no logger available
  console.error("PlayaOS MCP server failed to start:", err);
  process.exit(1);
});
