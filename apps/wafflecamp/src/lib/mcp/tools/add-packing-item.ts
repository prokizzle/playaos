import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/types/database";

import { getAuthContext } from "../auth";
import { MCP_INTERNAL, MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  name: z.string().min(1).max(120).describe("Item name to add"),
  priority: z.enum(["must", "nice", "optional"]).default("nice"),
  category_id: z
    .string()
    .uuid()
    .optional()
    .describe("Optional packing category UUID. If omitted, item is added to the 'Other' category."),
});

async function resolveCategoryId(supabase: SupabaseClient<Database>, requested?: string): Promise<string> {
  if (requested) return requested;
  const { data, error } = await supabase.from("packing_list_categories").select("id").eq("name", "Other").single();
  throwSupabaseError(error, "add_packing_item");
  if (!data) throw mcpError(MCP_INTERNAL, "Default 'Other' category not found");
  return data.id;
}

export function registerAddPackingItem(server: McpServer): void {
  server.registerTool(
    "add_packing_item",
    {
      title: "Add Packing Item",
      description: "Add a custom item to the signed-in member's packing list for the current camp year.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const name = args.name.trim();
      if (!name) throw mcpError(MCP_INVALID_PARAMS, "name cannot be blank");

      const categoryId = await resolveCategoryId(supabase, args.category_id);

      const { data, error } = await supabase
        .from("member_custom_packing_items")
        .insert({
          user_id: user.id,
          name,
          priority: args.priority,
          status: "need",
          year: getDefaultCampYear(),
          category_id: categoryId,
        })
        .select("id, name, priority, status")
        .single();

      throwSupabaseError(error, "add_packing_item");

      const payload = data ?? { id: null, name, priority: args.priority, status: "need" };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
