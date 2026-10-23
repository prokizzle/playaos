import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  item_id: z.string().uuid(),
  is_custom: z.boolean(),
  status: z.enum(["have", "need", "nope"]).describe("Packing status. Limited to have/need/nope in V1."),
});

export function registerUpdateItemStatus(server: McpServer): void {
  server.registerTool(
    "update_item_status",
    {
      title: "Update Packing Item Status",
      description: "Mark a packing item as have, need, or nope for the current camp year.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();
      const updatedAt = new Date().toISOString();

      if (args.is_custom) {
        // `.select("id")` returns the rows that the UPDATE actually matched, so a
        // bad item_id or another user's row (blocked by RLS) surfaces as an empty
        // result instead of silently reporting success. Also scope to `year` so the
        // tool can't mutate past-year custom items — matches the default-item path.
        const { data, error } = await supabase
          .from("member_custom_packing_items")
          .update({ status: args.status, updated_at: updatedAt })
          .eq("id", args.item_id)
          .eq("user_id", user.id)
          .eq("year", year)
          .select("id");
        throwSupabaseError(error, "update_item_status");
        if (!data || data.length === 0) {
          throw mcpError(
            MCP_INVALID_PARAMS,
            `No custom packing item found with id ${args.item_id} for the current camp year`,
          );
        }
      } else {
        const { error } = await supabase
          .from("member_packing_items")
          .upsert(
            { user_id: user.id, item_id: args.item_id, status: args.status, year, updated_at: updatedAt },
            { onConflict: "user_id,item_id,year" },
          );
        throwSupabaseError(error, "update_item_status");
      }

      const payload = { item_id: args.item_id, status: args.status, updated_at: updatedAt };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
