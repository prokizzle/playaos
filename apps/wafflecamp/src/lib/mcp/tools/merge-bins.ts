import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const TOOL_NAME = "merge_bins";

const INPUT = z.object({
  source_bin_id: z.string().uuid(),
  target_bin_id: z.string().uuid(),
});

interface BinItemRow {
  id: string;
  bin_id: string;
  item_id: string | null;
  custom_item_id: string | null;
}

function rowKey(r: BinItemRow): string | null {
  if (r.item_id) return `d:${r.item_id}`;
  if (r.custom_item_id) return `c:${r.custom_item_id}`;
  return null;
}

export function registerMergeBins(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: "Merge Bins",
      description:
        "Move all items from source bin into target bin, then delete source. If an item happens to be in both bins, the source assignment is dropped (target wins). DESTRUCTIVE — confirm with user. Present source/target names and item counts before calling.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      if (args.source_bin_id === args.target_bin_id) {
        throw mcpError(MCP_INVALID_PARAMS, "source_bin_id and target_bin_id must differ");
      }

      // 1. Verify both bins owned by user + scoped to current year. Single
      //    SELECT with IN() — must return exactly 2 rows; otherwise one is
      //    missing or wrong-year.
      const binsRes = await supabase
        .from("pack_bins")
        .select("id, name")
        .in("id", [args.source_bin_id, args.target_bin_id])
        .eq("user_id", user.id)
        .eq("year", year);
      throwSupabaseError(binsRes.error, TOOL_NAME);
      const bins = binsRes.data ?? [];
      if (bins.length !== 2) {
        throw mcpError(MCP_INVALID_PARAMS, "One or both bins not found for the current camp year");
      }

      // 2. Fetch existing items in both bins. RLS already scopes by bin
      //    ownership (auth.uid()) → already user-scoped.
      const itemsRes = await supabase
        .from("pack_bin_items")
        .select("id, bin_id, item_id, custom_item_id")
        .in("bin_id", [args.source_bin_id, args.target_bin_id]);
      throwSupabaseError(itemsRes.error, TOOL_NAME);
      const allItems = (itemsRes.data ?? []) as BinItemRow[];

      // 3. Compute conflict source rows: source rows whose item_id (or
      //    custom_item_id) is already present in target. Target wins, so
      //    these source rows must be deleted before the UPDATE — otherwise
      //    the (bin_id, item_id) / (bin_id, custom_item_id) unique indexes
      //    from migration 00279 would reject the UPDATE.
      const targetKeys = new Set(
        allItems
          .filter((r) => r.bin_id === args.target_bin_id)
          .map(rowKey)
          .filter((k): k is string => k !== null),
      );
      const sourceRows = allItems.filter((r) => r.bin_id === args.source_bin_id);
      const conflicts = sourceRows.filter((r) => {
        const k = rowKey(r);
        return k !== null && targetKeys.has(k);
      });
      const conflictIds = new Set(conflicts.map((c) => c.id));
      const moves = sourceRows.filter((r) => !conflictIds.has(r.id));

      // 4. Delete conflict rows from source.
      if (conflicts.length > 0) {
        const del = await supabase
          .from("pack_bin_items")
          .delete()
          .in(
            "id",
            conflicts.map((c) => c.id),
          );
        throwSupabaseError(del.error, TOOL_NAME);
      }

      // 5. Move remaining source rows to target.
      if (moves.length > 0) {
        const upd = await supabase
          .from("pack_bin_items")
          .update({ bin_id: args.target_bin_id })
          .eq("bin_id", args.source_bin_id);
        throwSupabaseError(upd.error, TOOL_NAME);
      }

      // 6. Delete source bin. ON DELETE CASCADE on pack_bin_items.bin_id
      //    catches any leftovers (defensive — moves + dedupe above should
      //    have already cleared source).
      const delBin = await supabase.from("pack_bins").delete().eq("id", args.source_bin_id).eq("user_id", user.id);
      throwSupabaseError(delBin.error, TOOL_NAME);

      const payload = {
        merged: true,
        source_bin_id: args.source_bin_id,
        target_bin_id: args.target_bin_id,
        moved_count: moves.length,
        deduped_count: conflicts.length,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
