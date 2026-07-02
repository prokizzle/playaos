/**
 * Canonical public Burning Man packing list for the marketing site (PLA-850).
 * Fetched from the anonymous public API (`/api/public/packing-list`). Best-effort:
 * an unset API URL or a failed/stalled call yields an empty list.
 */

export interface PackingItem {
  name: string;
  notes: string | null;
}

export interface PackingCategory {
  name: string;
  items: PackingItem[];
}

export async function fetchPublicPackingList(): Promise<PackingCategory[]> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) return [];

  try {
    const res = await fetch(`${baseUrl}/api/public/packing-list`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { categories?: unknown };
    return normalizeCategories(data.categories);
  } catch {
    return [];
  }
}

/**
 * Normalize the raw payload into well-formed categories/items — drop anything
 * missing a string `name` and coerce missing/invalid `items` to `[]`, so a
 * partially-malformed API response can't crash the page's `items.map`.
 */
function normalizeCategories(raw: unknown): PackingCategory[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((category) => {
    if (typeof category !== "object" || category === null) return [];
    const { name, items } = category as { name?: unknown; items?: unknown };
    if (typeof name !== "string") return [];
    const safeItems = Array.isArray(items)
      ? items.flatMap((item) => {
          if (typeof item !== "object" || item === null) return [];
          const { name: itemName, notes } = item as { name?: unknown; notes?: unknown };
          if (typeof itemName !== "string") return [];
          return [{ name: itemName, notes: typeof notes === "string" ? notes : null }];
        })
      : [];
    return [{ name, items: safeItems }];
  });
}
