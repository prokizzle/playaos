/**
 * Public camp directory for the marketing site (PLA-853). Fetched from the
 * anonymous public API (`/api/public/directory`) — camps that opted into a public
 * profile, optionally filtered by community slug + a fuzzy name query. Best-effort:
 * an unset API URL or a failed/stalled call yields an empty list.
 */

export interface PublicCamp {
  id: string;
  name: string;
  slug: string;
  tagline: string | null;
  description: string | null;
  logoUrl: string | null;
  community: { name: string; slug: string } | null;
}

export async function fetchPublicDirectory(opts: { community?: string; q?: string } = {}): Promise<PublicCamp[]> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) return [];

  const params = new URLSearchParams();
  if (opts.community) params.set("community", opts.community);
  if (opts.q) params.set("q", opts.q);
  const qs = params.toString();

  try {
    const res = await fetch(`${baseUrl}/api/public/directory${qs ? `?${qs}` : ""}`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { camps?: unknown };
    return Array.isArray(data.camps) ? (data.camps as PublicCamp[]) : [];
  } catch {
    return [];
  }
}

/**
 * The public portal URL for a camp, e.g. https://waffles.playaos.app. Returns "#"
 * for a slug that isn't a plain subdomain label — a slug carrying `/`, `@`, `.`,
 * etc. would otherwise escape the subdomain and become an open redirect to an
 * attacker host (defense-in-depth; slugs are already format-validated at creation).
 */
export function campUrl(slug: string): string {
  if (!/^[a-z0-9-]+$/.test(slug)) return "#";
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  return `https://${slug}.${baseDomain}`;
}
