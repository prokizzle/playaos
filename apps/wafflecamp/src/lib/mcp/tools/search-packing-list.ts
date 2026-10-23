import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { createAnonSupabaseClient } from "../auth";
import { throwSupabaseError } from "../errors";

const INPUT = z.object({
  query: z.string().min(1).max(80).describe("Substring to match against catalog item names"),
});

const MAX_RESULTS = 25;

function escapeLikePattern(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

export function registerSearchPackingList(server: McpServer): void {
  server.registerTool(
    "search_packing_list",
    {
      title: "Search Packing Catalog",
      description: "Search the default Waffles & House packing catalog by name. Public, no auth required.",
      inputSchema: INPUT.shape,
    },
    async ({ query }) => {
      // Anon client, scoped by RLS — the "Anon can read items" policy on
      // `packing_list_items` (migration 00281) makes the catalog readable
      // without auth. Service role would also work but bypasses RLS, which
      // expands blast radius if this query ever grows to include joins or
      // other tables. Least-privilege wins here.
      const supabase = createAnonSupabaseClient();
      const { data, error } = await supabase
        .from("packing_list_items")
        .select("id, name, category_id, priority")
        .ilike("name", `%${escapeLikePattern(query)}%`)
        .limit(MAX_RESULTS);
      throwSupabaseError(error, "search_packing_list");
      const items = data ?? [];
      return {
        content: [{ type: "text", text: JSON.stringify({ items }) }],
        structuredContent: { items },
      };
    },
  );
}
