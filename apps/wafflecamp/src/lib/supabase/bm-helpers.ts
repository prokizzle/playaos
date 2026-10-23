import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";

/**
 * Validate that a string matches YYYY-MM-DD format.
 */
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateString(value: string): boolean {
  return DATE_REGEX.test(value);
}

/** Clamp and default a pageSize query param. Min 1, max 100, default provided by caller. */
export function parsePageSize(raw: string | null, defaultSize: number): number {
  const parsed = Number.parseInt(raw || "", 10);
  if (Number.isNaN(parsed) || parsed < 1) return defaultSize;
  return Math.min(parsed, 100);
}

/**
 * Look up the current BM year from `bm_sync_meta` (key = "year").
 * Falls back to `new Date().getFullYear()` if the row is missing or the query fails.
 */
export async function getCurrentBmYear(supabase: SupabaseClient): Promise<number> {
  const { data: metaRow, error } = await supabase.from("bm_sync_meta").select("value").eq("key", "year").maybeSingle();

  if (error) {
    logError(error, {
      action: "getCurrentBmYear",
      extra: { detail: "bm_sync_meta query failed, falling back to calendar year" },
    });
  }

  const raw = (metaRow as { value: string } | null)?.value;
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isNaN(parsed)) return parsed;
  }

  return new Date().getFullYear();
}
