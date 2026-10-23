import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

export function registerWhatAmIMissing(server: McpServer): void {
  server.registerTool(
    "what_am_i_missing",
    {
      title: "What Am I Missing",
      description:
        "List must-priority default packing items the signed-in member hasn't already covered (status: 'have', 'packed', 'camp_has', or 'nope').",
      inputSchema: z.object({}).shape,
    },
    async (_args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      // A must-item is "covered" when the member has resolved it in some way:
      //   - have      → in hand
      //   - packed    → already in a bin
      //   - camp_has  → someone else is bringing it
      //   - nope      → explicitly opted out
      // Treating only `have` as covered (the original) caused false "missing" reports
      // for everyday workflows (Cursor bug review, PR #466).
      const SATISFIED_STATUSES = ["have", "packed", "camp_has", "nope"] as const;
      const [musts, owned] = await Promise.all([
        supabase.from("packing_list_items").select("id, name, priority, category_id").eq("priority", "must"),
        supabase
          .from("member_packing_items")
          .select("item_id")
          .eq("user_id", user.id)
          .eq("year", year)
          .in("status", SATISFIED_STATUSES as unknown as string[]),
      ]);
      throwSupabaseError(musts.error, "what_am_i_missing");
      throwSupabaseError(owned.error, "what_am_i_missing");

      const ownedIds = new Set((owned.data ?? []).map((r) => r.item_id));
      const missing = (musts.data ?? []).filter((m) => !ownedIds.has(m.id));
      const payload = { missing };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
