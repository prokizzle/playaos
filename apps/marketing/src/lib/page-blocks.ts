import type { Block } from "@playaos/ui-kit";

/**
 * Replace `{APP_URL}` placeholders in block JSON with the resolved app origin.
 *
 * Seeded block content stores app-internal hrefs as `{APP_URL}/path` so rows
 * are environment-agnostic. Call this after fetching blocks (or on the
 * in-code fallback if it ever uses the placeholder).
 */
export function resolveBlockAppUrls(blocks: ReadonlyArray<Block>, appUrl: string): ReadonlyArray<Block> {
  const origin = appUrl.replace(/\/+$/, ""); // NOSONAR S5852 — single-char quantifier, O(n) worst case, no exponential backtracking
  return JSON.parse(JSON.stringify(blocks).replaceAll("{APP_URL}", origin)) as ReadonlyArray<Block>;
}

/**
 * Fetch the `blocks` jsonb for a global `page_id` row from Supabase
 * at Astro build time. Uses Supabase's PostgREST endpoint with the
 * publishable (anon) key — the `page_blocks_read_global` RLS policy
 * (PLA-438) allows public reads on rows where `org_id IS NULL`.
 *
 * Returns `null` when:
 * - Supabase env vars aren't set (e.g. local `astro dev` without a
 *   `.env.local` pointing at the dev DB)
 * - The fetch fails (network, 5xx)
 * - No row exists for the given page_id
 *
 * On null, callers should fall back to a static default so a missing
 * Supabase config doesn't break the build. The seed migration ensures
 * the production row exists.
 */
export async function loadPageBlocks(pageId: string): Promise<ReadonlyArray<Block> | null> {
  const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL ?? import.meta.env.SUPABASE_URL;
  const supabaseKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? import.meta.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  const url = new URL(`${supabaseUrl.replace(/\/$/, "")}/rest/v1/page_blocks`);
  url.searchParams.set("page_id", `eq.${pageId}`);
  url.searchParams.set("select", "blocks");
  url.searchParams.set("limit", "1");

  try {
    const res = await fetch(url, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      // Env vars are present, so the consumer expects this fetch to
      // succeed — surface the failure at build time so a missing seed
      // row or wrong-environment Supabase URL doesn't silently fall
      // back to the embedded defaults.
      // biome-ignore lint/suspicious/noConsole: build-time diagnostic
      console.warn(`[page-blocks] Failed to fetch '${pageId}': HTTP ${res.status}. Using fallback content.`);
      return null;
    }
    const rows = (await res.json()) as ReadonlyArray<{ blocks: ReadonlyArray<Block> }>;
    return rows[0]?.blocks ?? null;
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: build-time diagnostic
    console.warn(`[page-blocks] Error fetching '${pageId}':`, err, ". Using fallback content.");
    return null;
  }
}
