import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

interface PackingItemOut {
  id: string;
  name: string;
  priority: string | null;
  status: string;
  is_custom: boolean;
  bin_name: string | null;
  bin_id: string | null;
}

export function registerGetMyPackingList(server: McpServer): void {
  server.registerTool(
    "get_my_packing_list",
    {
      title: "Get My Packing List",
      description:
        "List the signed-in member's packing items for the current camp year, including status and bin assignment.",
      inputSchema: z.object({}).shape,
    },
    async (_args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const bins = await supabase.from("pack_bins").select("id, name").eq("user_id", user.id).eq("year", year);
      throwSupabaseError(bins.error, "get_my_packing_list");
      const binIds = (bins.data ?? []).map((b) => b.id);

      const [defaults, memberStatuses, customs, binItems] = await Promise.all([
        supabase.from("packing_list_items").select("id, name, priority").order("sort_order"),
        supabase.from("member_packing_items").select("item_id, status").eq("user_id", user.id).eq("year", year),
        supabase
          .from("member_custom_packing_items")
          .select("id, name, priority, status")
          .eq("user_id", user.id)
          .eq("year", year),
        binIds.length > 0
          ? supabase.from("pack_bin_items").select("bin_id, item_id, custom_item_id").in("bin_id", binIds)
          : Promise.resolve({ data: [], error: null }),
      ]);

      throwSupabaseError(defaults.error, "get_my_packing_list");
      throwSupabaseError(memberStatuses.error, "get_my_packing_list");
      throwSupabaseError(customs.error, "get_my_packing_list");
      throwSupabaseError(binItems.error, "get_my_packing_list");

      const statusMap = new Map((memberStatuses.data ?? []).map((m) => [m.item_id, m.status]));
      const binNameMap = new Map((bins.data ?? []).map((b) => [b.id, b.name]));
      const defaultBin = new Map<string, string>();
      const customBin = new Map<string, string>();
      for (const bi of binItems.data ?? []) {
        if (bi.item_id && bi.bin_id) defaultBin.set(bi.item_id, bi.bin_id);
        if (bi.custom_item_id && bi.bin_id) customBin.set(bi.custom_item_id, bi.bin_id);
      }

      const items: PackingItemOut[] = [
        ...(defaults.data ?? []).map((d) => {
          const binId = defaultBin.get(d.id) ?? null;
          return {
            id: d.id,
            name: d.name,
            priority: d.priority ?? null,
            status: statusMap.get(d.id) ?? "review",
            is_custom: false,
            bin_id: binId,
            bin_name: binId ? (binNameMap.get(binId) ?? null) : null,
          };
        }),
        ...(customs.data ?? []).map((c) => {
          const binId = customBin.get(c.id) ?? null;
          return {
            id: c.id,
            name: c.name,
            priority: c.priority ?? null,
            status: c.status,
            is_custom: true,
            bin_id: binId,
            bin_name: binId ? (binNameMap.get(binId) ?? null) : null,
          };
        }),
      ];

      const payload = { year, items };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
