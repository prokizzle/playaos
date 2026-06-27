import { registerPublicTools } from "@playaos/mcp";
import { createMcpHandler } from "mcp-handler";

import { checkMcpRateLimit } from "../../src/lib/mcp-rate-limit";

/**
 * Anonymous public MCP server (PLA-848 / M2), served at `/mcp`.
 *
 * Hosted via `mcp-handler` (Vercel's adapter) which wraps a stateless
 * Streamable-HTTP transport for the Next App Router — no per-session state, no
 * API key. Registers ONLY the public gift-layer tools (events, art, packing,
 * camp directory) from `@playaos/mcp`, isolated from the per-org private MCP.
 *
 * This is a dedicated Next route (not the Hono catch-all), so it gets neither
 * Hono's middleware nor the `publicRateLimit()` guard — `checkMcpRateLimit`
 * stands in. See ADR-public-mcp-transport.
 */
const handler = createMcpHandler(async (server) => {
  registerPublicTools(server);
});

async function guarded(req: Request): Promise<Response> {
  const limited = checkMcpRateLimit(req);
  if (limited) return limited;
  return handler(req);
}

export const GET = guarded;
export const POST = guarded;
