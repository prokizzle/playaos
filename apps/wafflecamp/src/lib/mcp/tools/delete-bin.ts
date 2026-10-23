import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const TOOL_NAME = "delete_bin";

const INPUT = z.object({
  bin_id: z.string().uuid(),
});

export function registerDeleteBin(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: "Delete Bin",
      description:
        "Permanently delete a pack-organizer bin. All item assignments in that bin are removed and the items return to 'unassigned'. DESTRUCTIVE — confirm with the user before calling. Present the bin name and item count so the user knows what they're losing.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      // Verify bin owned + scoped to current year. Yields a clean -32602 on miss
      // rather than a silent zero-row delete. RLS would also block cross-user
      // reads but the explicit filter makes the intent obvious.
      const found = await supabase
        .from("pack_bins")
        .select("id, name")
        .eq("id", args.bin_id)
        .eq("user_id", user.id)
        .eq("year", year)
        .maybeSingle();
      throwSupabaseError(found.error, TOOL_NAME);
      if (!found.data) {
        throw mcpError(MCP_INVALID_PARAMS, `Bin ${args.bin_id} not found for the current camp year`);
      }

      // pack_bin_items.bin_id is ON DELETE CASCADE (migration 00279), so all
      // assignments cascade away with the bin.
      const del = await supabase.from("pack_bins").delete().eq("id", args.bin_id).eq("user_id", user.id);
      throwSupabaseError(del.error, TOOL_NAME);

      const payload = { deleted: true, bin_id: args.bin_id, name: found.data.name };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
