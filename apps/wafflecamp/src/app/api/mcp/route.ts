import { mcpHandler } from "@/lib/mcp/server";
import { hiddenUnderPlayaos } from "@/lib/playaos/dispositions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Waffles' own MCP server is hidden under PlayaOS; the hosted PlayaOS MCP replaces it (ADR-103 D6). */
async function handler(request: Request): Promise<Response> {
  const hidden = hiddenUnderPlayaos();
  if (hidden) return hidden;
  return mcpHandler(request);
}

export { handler as GET, handler as POST };
