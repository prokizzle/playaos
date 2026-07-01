/**
 * Public Burning Man events + art for the marketing site (PLA-849). Fetched from
 * the anonymous public API (`/api/public/playa/*`), which holds the single
 * platform `BURNING_MAN_API_KEY` and caches upstream — so the marketing app never
 * needs the BM key. Best-effort: an unset API URL or a failed/stalled call yields
 * an empty list, and the page renders an empty state rather than erroring.
 */

export interface PublicEvent {
  uid: string;
  title: string;
  description?: string | null;
  year?: number | null;
  hosted_by_camp?: string | null;
}

export interface PublicArt {
  uid: string;
  name: string;
  artist?: string | null;
  description?: string | null;
  year?: number | null;
  location_string?: string | null;
  url?: string | null;
  images?: { thumbnail_url?: string | null }[] | null;
}

async function fetchPublicPlaya<T>(path: "events" | "art", key: "events" | "art"): Promise<T[]> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) return [];
  try {
    const res = await fetch(`${baseUrl}/api/public/playa/${path}`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as Record<string, unknown>;
    return Array.isArray(data[key]) ? (data[key] as T[]) : [];
  } catch {
    return [];
  }
}

export function fetchPublicEvents(): Promise<PublicEvent[]> {
  return fetchPublicPlaya<PublicEvent>("events", "events");
}

export function fetchPublicArt(): Promise<PublicArt[]> {
  return fetchPublicPlaya<PublicArt>("art", "art");
}
