import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { mcpError, requireAuthInfo } from "../errors";
import { getDefaultCampYear } from "../year";
import { assignOneItemToBin, normalizeAssignFailure } from "./_shared/bin-helpers";

const INPUT = z.object({
  bin_id: z.string().uuid(),
  item_id: z.string().uuid(),
  is_custom: z.boolean(),
});

export function registerAssignItemToBin(server: McpServer): void {
  server.registerTool(
    "assign_item_to_bin",
    {
      title: "Assign Item to Bin",
      description: "Assign a default or custom packing item to a bin for the current camp year.",
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      const r = await assignOneItemToBin(supabase, user.id, year, args);
      if (!r.ok) {
        const e = normalizeAssignFailure(r, "assign_item_to_bin");
        throw mcpError(e.code, e.error);
      }

      const payload = { bin_item_id: r.bin_item_id, bin_id: args.bin_id, bin_name: r.bin_name };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
