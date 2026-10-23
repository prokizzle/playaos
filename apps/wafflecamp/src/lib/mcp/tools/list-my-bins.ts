import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

export function registerListMyBins(server: McpServer): void {
  server.registerTool(
    "list_my_bins",
    {
      title: "List My Bins",
      description: "List the signed-in member's pack-organizer bins with item counts for the current camp year.",
      inputSchema: z.object({}).shape,
    },
    async (_args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const binsRes = await supabase
        .from("pack_bins")
        .select("id, name, transport_type")
        .eq("user_id", user.id)
        .eq("year", year)
        .order("sort_order");
      throwSupabaseError(binsRes.error, "list_my_bins");

      const bins = binsRes.data ?? [];
      const counts = new Map<string, number>();
      if (bins.length > 0) {
        const itemsRes = await supabase
          .from("pack_bin_items")
          .select("bin_id")
          .in(
            "bin_id",
            bins.map((b) => b.id),
          );
        throwSupabaseError(itemsRes.error, "list_my_bins");
        for (const row of itemsRes.data ?? []) {
          counts.set(row.bin_id, (counts.get(row.bin_id) ?? 0) + 1);
        }
      }

      const payload = {
        bins: bins.map((b) => ({
          id: b.id,
          name: b.name,
          transport_type: b.transport_type,
          item_count: counts.get(b.id) ?? 0,
        })),
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
