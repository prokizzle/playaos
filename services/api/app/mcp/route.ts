import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { verifyPublicApiKey } from "@playa-os/db";
import { registerPublicTools, registerPublicWriteTools } from "@playaos/mcp";
import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { checkMcpRateLimit } from "../../src/lib/mcp-rate-limit";

/**
 * Public MCP server (PLA-848 / M2 + M6.8), served at `/mcp`.
 *
 * Hosted via `mcp-handler` (Vercel's adapter) — a stateless Streamable-HTTP
 * transport for the Next App Router. Registers the anonymous public gift-layer
 * tools (events, art, packing, directory) PLUS the authenticated write tools
 * (create listing / vote / add packing item). `withMcpAuth` verifies a personal
 * `pk_user_*` key per request (optional — anonymous read tools still work) and
 * puts the account on `authInfo.extra.supabaseUserId`; the write tools require
 * it. Kept isolated from the per-org private MCP.
 *
 * A dedicated Next route (not the Hono catch-all), so `checkMcpRateLimit` stands
 * in for Hono's rate-limit guard. See ADR-public-mcp-transport.
 */
const handler = createMcpHandler(async (server) => {
  registerPublicTools(server);
  registerPublicWriteTools(server);
});

/**
 * Resolve a `pk_user_*` bearer to the owning account. Returns undefined for a
 * missing/non-pk_user_/invalid/revoked key; with `required: false` the request
 * still proceeds anonymously (the authed tools then report they need a key).
 */
async function verifyPkUserToken(_req: Request, bearerToken?: string): Promise<AuthInfo | undefined> {
  if (!bearerToken?.startsWith("pk_user_")) return undefined;
  const verified = await verifyPublicApiKey(bearerToken);
  if (!verified) return undefined;
  return {
    token: bearerToken,
    clientId: verified.keyId,
    scopes: ["public:write"],
    extra: { supabaseUserId: verified.supabaseUserId, email: verified.email },
  };
}

const authed = withMcpAuth(handler, verifyPkUserToken, { required: false });

async function guarded(req: Request): Promise<Response> {
  const limited = checkMcpRateLimit(req);
  if (limited) return limited;
  return authed(req);
}

export const GET = guarded;
export const POST = guarded;
