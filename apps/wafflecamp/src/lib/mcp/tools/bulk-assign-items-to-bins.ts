import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { getAuthContext } from "../auth";
import { requireAuthInfo } from "../errors";
import { getDefaultCampYear } from "../year";
import { type AssignOneResult, assignOneItemToBin, normalizeAssignFailure } from "./_shared/bin-helpers";

const TOOL_NAME = "bulk_assign_items_to_bins";

const ASSIGNMENT = z.object({
  bin_id: z.string().uuid(),
  item_id: z.string().uuid(),
  is_custom: z.boolean(),
});

const INPUT = z.object({
  assignments: z.array(ASSIGNMENT).min(1).max(100),
});

type Assignment = z.infer<typeof ASSIGNMENT>;

interface ResultRow {
  bin_id: string;
  item_id: string;
  is_custom: boolean;
  status: "ok" | "error";
  bin_item_id?: string;
  bin_name?: string;
  error?: string;
  error_code?: number;
}

function dedupeLastWins(assignments: Assignment[]): { kept: Assignment[]; deduped: number } {
  const seen = new Map<string, Assignment>();
  for (const a of assignments) {
    seen.set(`${a.is_custom ? "c" : "d"}:${a.item_id}`, a);
  }
  return { kept: [...seen.values()], deduped: assignments.length - seen.size };
}

function rowFromResult(a: Assignment, r: AssignOneResult): ResultRow {
  if (r.ok) {
    return {
      bin_id: a.bin_id,
      item_id: a.item_id,
      is_custom: a.is_custom,
      status: "ok",
      bin_item_id: r.bin_item_id,
      bin_name: r.bin_name,
    };
  }
  const normalized = normalizeAssignFailure(r, TOOL_NAME);
  return {
    bin_id: a.bin_id,
    item_id: a.item_id,
    is_custom: a.is_custom,
    status: "error",
    error: normalized.error,
    error_code: normalized.code,
  };
}

export function registerBulkAssignItemsToBins(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: "Bulk Assign Items to Bins",
      description:
        "Assign many packing items to bins in a single call. Before calling, you should: " +
        "(1) call `list_my_bins` and `get_my_packing_list` to know the current state, " +
        "(2) ask the user about their physical packing constraints — how many real bins / totes / suitcases they have and the rough capacity / category of each (app bins are categories the user sorts mentally; they may consolidate multiple app bins into one physical container), " +
        "(3) confirm the sort plan with the user before calling. " +
        'Partial success per row — read `results[]` and surface any `status: "error"` rows to the user.',
      inputSchema: INPUT.shape,
    },
    async (args, extra) => {
      const auth = requireAuthInfo(extra.authInfo);
      const { user, supabase } = getAuthContext(auth);
      const year = getDefaultCampYear();

      // The MCP SDK validates the inputSchema shape (each assignment object's
      // fields) but does NOT apply outer-level Zod refinements like the array
      // `.min(1).max(100)`. Re-validate just the array bounds explicitly so a
      // 0-length or >100-length array surfaces a ZodError to the caller.
      z.array(z.unknown()).min(1).max(100).parse(args.assignments);

      const { kept, deduped } = dedupeLastWins(args.assignments);
      const settled = await Promise.all(kept.map((a) => assignOneItemToBin(supabase, user.id, year, a)));
      const results: ResultRow[] = kept.map((a, i) => rowFromResult(a, settled[i]));
      const succeeded = results.filter((r) => r.status === "ok").length;
      const failed = results.length - succeeded;

      const payload = { succeeded, failed, deduped, results };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
      };
    },
  );
}
