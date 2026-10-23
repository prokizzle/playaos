import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const TOOL_NAME = "rename_bin";

const INPUT = z.object({
  bin_id: z.string().uuid(),
  name: z.string().min(1).max(80),
});

export function registerRenameBin(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: "Rename Bin",
      description: "Rename an existing pack-organizer bin. Idempotent — calling with the current name is a no-op.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      // Trim then re-validate non-empty. The Zod min(1) on the SDK boundary
      // accepts "   " because the schema doesn't enforce trim. Defense-in-depth
      // here ensures we never write whitespace-only names to the DB.
      const name = args.name.trim();
      if (!name) throw mcpError(MCP_INVALID_PARAMS, "name cannot be blank");

      const upd = await supabase
        .from("pack_bins")
        .update({ name, updated_at: new Date().toISOString() })
        .eq("id", args.bin_id)
        .eq("user_id", user.id)
        .eq("year", year)
        .select("id, name, transport_type")
        .maybeSingle();
      throwSupabaseError(upd.error, TOOL_NAME);
      if (!upd.data) {
        throw mcpError(MCP_INVALID_PARAMS, `Bin ${args.bin_id} not found for the current camp year`);
      }

      const payload = { id: upd.data.id, name: upd.data.name, transport_type: upd.data.transport_type };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
