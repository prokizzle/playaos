import { McpServer } from "@modelcontextprotocol/server";

import { registerResources } from "./resources/index.js";
import { registerTools } from "./tools/index.js";
import { registerPublicTools } from "./tools/public.js";
import { createRequire } from "node:module";

// Authenticated camp-admin tools (PLA-963, Slice 2) — per-call orgSlug selection.
export { registerCampAdminTools } from "./tools/camp-admin.js";
// Authenticated camp-admin READ tools (PLA-967, Slice 2.2) — roster + shifts, CASL-gated.
export { registerCampReadTools } from "./tools/camp-read.js";
// Authenticated camp-admin WRITE tools (PLA-968, Slice 2.3) — CASL-gated, per-action confirmation.
export { registerCampWriteTools } from "./tools/camp-write.js";
// Re-exported so a transport host (e.g. mcp-handler in services/api) can register
// the anonymous public tools onto its own McpServer (PLA-848 / M2).
export { registerPublicTools } from "./tools/public.js";
// Authenticated public READ tools (PLA-961) — the caller's own listings/packing list.
export { registerPublicReadTools } from "./tools/public-read.js";
// Authenticated public tools (M6.8) — require a per-request pk_user_* key.
export { registerPublicWriteTools } from "./tools/public-write.js";
// OAuth scopes advertised by the hosted account-required MCP.
export { MCP_OAUTH_SCOPES } from "./tools/security.js";
// Re-exported so a transport host's protocol tests can register a synthetic widget and prove
// `_meta` (including CSP `resourceDomains`) survives real JSON-RPC/SSE serialization —
// independent of which shipped widget, if any, currently declares resourceDomains.
export { registerWidgetResource, type WidgetDef } from "./tools/widgets.js";

const require = createRequire(import.meta.url);
const pkg = require("../package.json") as { version: string };

export interface CreateServerOptions {
  /**
   * Public-data mode: register ONLY the gift-layer tools
   * (events, art, packing list, camp directory) and none of the per-org private
   * tools/resources. The hosted `/mcp` transport requires account auth.
   */
  publicOnly?: boolean;
}

export function createServer(options: CreateServerOptions = {}): McpServer {
  const server = new McpServer({
    name: options.publicOnly ? "playaos-public" : "playaos",
    version: pkg.version,
  });

  if (options.publicOnly) {
    registerPublicTools(server);
  } else {
    registerTools(server);
    registerResources(server);
  }

  return server;
}
