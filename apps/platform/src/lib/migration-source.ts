/**
 * Pure helpers for the migration source-connection step. These live outside the
 * `"use server"` connect-action module because a server-action file may only export
 * async functions — sync exports there fail the Turbopack production build.
 */

/**
 * Validate + normalize a source project URL to its bare origin, or null if it isn't
 * an acceptable source. The source is always a hosted Supabase project, so we require
 * https + a `*.supabase.co` host and reject anything with a path, query, fragment, or
 * userinfo. This:
 *   - closes the SSRF class (no loopback / link-local 169.254.169.254 / RFC1918 — and
 *     supabase.co DNS isn't attacker-controlled, so no rebinding), and
 *   - prevents a path in the input (e.g. `…/rest/v1`) from doubling into the probe URL.
 * Returns the origin (e.g. `https://abcd.supabase.co`) so callers append `/rest/v1/...`
 * to a clean base.
 */
export function normalizeSourceUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.port) return null; // no explicit port — the allowlist targets the default 443 host
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.endsWith(".supabase.co")) return null;
  // Rebuild the origin from the normalized host so a trailing dot can't survive.
  return `https://${host}`;
}

/** PostgREST `count=exact` answers with `Content-Range: 0-0/123` (or `*\/123`). */
export function parseContentRangeCount(header: string | null): number | null {
  if (!header) return null;
  const slash = header.lastIndexOf("/");
  if (slash === -1) return null;
  const total = header.slice(slash + 1).trim();
  if (total === "" || total === "*") return null;
  const n = Number(total);
  return Number.isInteger(n) && n >= 0 ? n : null;
}
