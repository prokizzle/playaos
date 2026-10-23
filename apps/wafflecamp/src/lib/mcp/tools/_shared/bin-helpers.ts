import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import type { Database } from "@/types/database";

import { MCP_INTERNAL, MCP_INVALID_PARAMS } from "../../errors";

export type AssignOneResult =
  | { ok: true; bin_item_id: string; bin_name: string }
  | { ok: false; code: number; error: string };

/**
 * Verify a bin belongs to the user, then assign one item to it. Used by both
 * the single-item `assign_item_to_bin` tool and the bulk variant.
 *
 * Errors are returned (not thrown) so the bulk caller can collect per-pair
 * outcomes without unwinding the full operation. Single-tool callers convert
 * `{ok:false}` → `mcpError(code, message)` at their boundary, passing the
 * failure through `normalizeAssignFailure` first to sanitize+log internal
 * errors.
 *
 * NOTE: This helper returns raw Supabase error strings in `error` for
 * MCP_INTERNAL failures. That is intentional — the bulk caller needs the
 * raw text for client-fault errors (e.g. "Bin xyz not found" for
 * MCP_INVALID_PARAMS is a useful per-row message). Callers MUST run
 * MCP_INTERNAL failures through `normalizeAssignFailure` before surfacing
 * to the MCP client so raw Postgres messages never leak.
 */
export async function assignOneItemToBin(
  supabase: SupabaseClient<Database>,
  userId: string,
  year: number,
  args: { bin_id: string; item_id: string; is_custom: boolean },
): Promise<AssignOneResult> {
  const binRes = await supabase
    .from("pack_bins")
    .select("id, name, year")
    .eq("id", args.bin_id)
    .eq("user_id", userId)
    .eq("year", year)
    .maybeSingle();
  if (binRes.error) return { ok: false, code: MCP_INTERNAL, error: binRes.error.message };
  if (!binRes.data) {
    return { ok: false, code: MCP_INVALID_PARAMS, error: `Bin ${args.bin_id} not found for the current camp year` };
  }

  if (args.is_custom) {
    const own = await supabase
      .from("member_custom_packing_items")
      .select("id")
      .eq("id", args.item_id)
      .eq("user_id", userId)
      .eq("year", year)
      .maybeSingle();
    if (own.error) return { ok: false, code: MCP_INTERNAL, error: own.error.message };
    if (!own.data) {
      return {
        ok: false,
        code: MCP_INVALID_PARAMS,
        error: `Custom item ${args.item_id} not found for the current camp year`,
      };
    }
  }

  const fkColumn = args.is_custom ? "custom_item_id" : "item_id";
  const existing = await supabase
    .from("pack_bin_items")
    .select("id")
    .eq(fkColumn, args.item_id)
    .eq("year", year)
    .order("id")
    .limit(1)
    .maybeSingle();
  if (existing.error) return { ok: false, code: MCP_INTERNAL, error: existing.error.message };

  if (existing.data) {
    const upd = await supabase
      .from("pack_bin_items")
      .update({ bin_id: args.bin_id, year })
      .eq("id", existing.data.id)
      .select("id")
      .single();
    if (upd.error) return { ok: false, code: MCP_INTERNAL, error: upd.error.message };
    return { ok: true, bin_item_id: upd.data?.id ?? existing.data.id, bin_name: binRes.data.name };
  }

  const insertPayload: { bin_id: string; year: number; item_id?: string; custom_item_id?: string } = {
    bin_id: args.bin_id,
    year,
  };
  if (args.is_custom) insertPayload.custom_item_id = args.item_id;
  else insertPayload.item_id = args.item_id;
  const ins = await supabase.from("pack_bin_items").insert(insertPayload).select("id").single();
  if (ins.error) return { ok: false, code: MCP_INTERNAL, error: ins.error.message };
  if (!ins.data?.id) return { ok: false, code: MCP_INTERNAL, error: "Insert returned no row id" };
  return { ok: true, bin_item_id: ins.data.id, bin_name: binRes.data.name };
}

/**
 * Normalize a helper failure for client consumption. Client-fault errors
 * (MCP_INVALID_PARAMS) pass through with their original message — those are
 * already safe and useful (e.g. "Bin xyz not found"). Internal errors
 * (MCP_INTERNAL) are logged for observability via `logError` and the
 * surfaced message is sanitized so raw Postgres/Supabase messages never
 * reach the MCP client.
 *
 * Use this at every tool boundary that calls `assignOneItemToBin` — both
 * the single-item tool and the bulk tool.
 */
export function normalizeAssignFailure(
  failure: { ok: false; code: number; error: string },
  toolName: string,
): { code: number; error: string } {
  if (failure.code === MCP_INTERNAL) {
    logError(new Error(failure.error), { action: toolName, extra: { source: "mcp" } });
    return {
      code: MCP_INTERNAL,
      error: `Internal error in ${toolName}. The error has been logged.`,
    };
  }
  return { code: failure.code, error: failure.error };
}
