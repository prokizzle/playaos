import {
  registerCampAdminTools,
  registerCampReadTools,
  registerCampWriteTools,
  registerPublicReadTools,
  registerPublicTools,
  registerPublicWriteTools,
} from "@playaos/mcp";
import { createMcpHandler, withMcpAuth } from "mcp-handler";

import { verifyMcpBearer } from "../../src/lib/mcp-oauth-auth";
import { checkMcpRateLimit } from "../../src/lib/mcp-rate-limit";

/**
 * Account-required MCP server (PLA-848 / M2 + M6.8), served at `/mcp`.
 *
 * Hosted via `mcp-handler` (Vercel's adapter) — a stateless Streamable-HTTP
 * transport for the Next App Router. Registers the public-data gift-layer
 * tools (events, art, packing, directory) PLUS the authenticated account tools:
 * write (`registerPublicWriteTools` — create listing / vote / add packing item),
 * read (`registerPublicReadTools` — my listings / my packing list), and the
 * camp-admin foundation (`registerCampAdminTools` — `playaos_my_camps`, the
 * per-call org-selection discovery tool for Slice 2 / ADR-057) plus the
 * camp-admin READ tools (`registerCampReadTools` — `playaos_camp_members` /
 * `playaos_camp_shifts`, CASL-gated by the caller's role in the camp, Slice 2.2
 * / PLA-967) plus the camp-admin WRITE tools (`registerCampWriteTools` —
 * `playaos_approve_member`, CASL-gated + per-account rate-limited + per-action
 * confirmation, Slice 2.3 / PLA-968).
 * `withMcpAuth` requires and verifies each request via `verifyMcpBearer` — a
 * personal `pk_user_*` key OR a client-bound Supabase OAuth token
 * (PLA-961 / ADR-055 / ADR-058) — and puts the account on
 * `authInfo.extra.supabaseUserId`. The public-data tools remain free to use,
 * but every caller must first create/sign into a PlayaOS account. Kept isolated
 * from the per-org private MCP.
 *
 * A dedicated Next route (not the Hono catch-all), so `checkMcpRateLimit` stands
 * in for Hono's rate-limit guard. See ADR-public-mcp-transport.
 */
const handler = createMcpHandler(async (server) => {
  registerPublicTools(server);
  registerPublicWriteTools(server);
  registerPublicReadTools(server);
  registerCampAdminTools(server);
  registerCampReadTools(server);
  registerCampWriteTools(server);
});

const authed = withMcpAuth(handler, verifyMcpBearer, {
  required: true,
  resourceMetadataPath: "/.well-known/oauth-protected-resource/mcp",
});

const MCP_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, Traceparent, Tracestate",
  "Access-Control-Expose-Headers":
    "MCP-Session-Id, WWW-Authenticate, X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After",
} as const;

function withMcpCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(MCP_CORS_HEADERS)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function guarded(req: Request): Promise<Response> {
  const limited = checkMcpRateLimit(req);
  return withMcpCors(limited ?? (await authed(req)));
}

export const GET = guarded;
export const POST = guarded;

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
}
