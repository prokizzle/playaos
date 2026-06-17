import { logWarning } from "@playa-os/portal-infra/errors/logger";
import type { Block } from "@playaos/ui-kit";

/**
 * Replace `{APP_URL}` placeholders in block JSON with the resolved app origin.
 *
 * Seeded block content stores app-internal hrefs as `{APP_URL}/path` so rows
 * are environment-agnostic. Call this after fetching blocks (or on the
 * in-code fallback if it ever uses the placeholder).
 */
export function resolveBlockAppUrls(blocks: ReadonlyArray<Block>, appUrl: string): ReadonlyArray<Block> {
  const origin = appUrl.replace(/\/+$/, "");
  return JSON.parse(JSON.stringify(blocks).replaceAll("{APP_URL}", origin)) as ReadonlyArray<Block>;
}

function getSupabasePublicConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.PUBLIC_SUPABASE_ANON_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY;
  if (!url || !key) {
    return null;
  }
  return { url, key };
}

/**
 * Fetch the `blocks` jsonb for a global `page_id` row from Supabase via
 * PostgREST and the publishable (anon) key. The `page_blocks_read_global` RLS
 * policy (PLA-438) allows public reads on rows where `org_id IS NULL`.
 *
 * Returns `null` when Supabase env vars are missing, the fetch fails, or no
 * row exists. Callers should fall back to static defaults.
 */
export async function loadPageBlocks(pageId: string): Promise<ReadonlyArray<Block> | null> {
  const config = getSupabasePublicConfig();
  if (!config) {
    return null;
  }

  const url = new URL(`${config.url.replace(/\/$/, "")}/rest/v1/page_blocks`);
  url.searchParams.set("page_id", `eq.${pageId}`);
  url.searchParams.set("select", "blocks");
  url.searchParams.set("limit", "1");

  try {
    const res = await fetch(url, {
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) {
      // Handled degradation, not an exception: the caller falls back to static
      // block content, so log a warning (Axiom only) instead of capturing a
      // Sentry exception that would page on a non-incident (PLA-768).
      logWarning(`Failed to fetch '${pageId}': HTTP ${res.status} — using fallback content.`, {
        action: "page-blocks",
        extra: { pageId, status: res.status, fallback: true },
      });
      return null;
    }
    const rows = (await res.json()) as ReadonlyArray<{ blocks: ReadonlyArray<Block> }>;
    return rows[0]?.blocks ?? null;
  } catch (err) {
    // Network/DNS failure (e.g. a dead Supabase host on a stale build-time env)
    // is recoverable here — the caller renders fallback blocks. Warn instead of
    // capturing a Sentry exception (PLA-768).
    logWarning(`Failed to fetch page blocks for '${pageId}' — using fallback content.`, {
      action: "page-blocks",
      extra: { pageId, fallback: true, error: err instanceof Error ? err.message : String(err) },
    });
    return null;
  }
}
