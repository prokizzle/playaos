import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { MCP_INTERNAL, MCP_INVALID_PARAMS, mcpError, requireAuthInfo, throwSupabaseError } from "../errors";
import { getDefaultCampYear } from "../year";

const INPUT = z.object({
  name: z.string().min(1).max(80).describe("Bin name (e.g. 'Blue Bin')"),
  transport_type: z.enum(["shipping", "carrying", "container"]).describe("How the bin reaches camp"),
});

export function registerCreateBin(server: McpServer): void {
  server.registerTool(
    "create_bin",
    {
      title: "Create Pack Bin",
      description: "Create a new pack-organizer bin for the current camp year.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const name = args.name.trim();
      if (!name) throw mcpError(MCP_INVALID_PARAMS, "name cannot be blank");
      const year = getDefaultCampYear();

      // The (user_id, year, sort_order) index is unique (migration 00280). If two
      // concurrent create_bin calls compute the same `max + 1` they collide on
      // Postgres error 23505 (unique_violation). Retry by re-reading max+1 and
      // inserting again. A handful of attempts is plenty — even a few concurrent
      // calls will converge in O(N) rounds.
      const MAX_ATTEMPTS = 5;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const existing = await supabase
          .from("pack_bins")
          .select("sort_order")
          .eq("user_id", user.id)
          .eq("year", year)
          .order("sort_order", { ascending: false })
          .limit(1);
        throwSupabaseError(existing.error, "create_bin");
        const nextSortOrder = (existing.data?.[0]?.sort_order ?? -1) + 1;

        const inserted = await supabase
          .from("pack_bins")
          .insert({
            user_id: user.id,
            name,
            transport_type: args.transport_type,
            sort_order: nextSortOrder,
            year,
          })
          .select("id, name, transport_type")
          .single();

        if (!inserted.error) {
          const payload = inserted.data ?? { id: null, name, transport_type: args.transport_type };
          return {
            content: [{ type: "text", text: JSON.stringify(payload) }],
            structuredContent: payload,
          };
        }

        // Postgres error code 23505 = unique_violation. PostgREST surfaces it on
        // the error object as `.code`. Anything else is a real failure.
        const errCode = (inserted.error as { code?: string } | null)?.code;
        if (errCode !== "23505") {
          throwSupabaseError(inserted.error, "create_bin");
        }
        // Otherwise: a concurrent create grabbed our sort_order. Retry.
      }
      // Exhausting the retry loop is a concurrency / internal failure, not a
      // client-input error — return -32603 so callers don't retry on the same args.
      throw mcpError(MCP_INTERNAL, `Could not allocate a unique sort_order for new bin after ${MAX_ATTEMPTS} attempts`);
    },
  );
}
