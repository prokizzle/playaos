/**
 * Base URL of Camp List, the community classifieds site, from `NEXT_PUBLIC_CAMP_LIST_URL`.
 *
 * Returns the URL without a trailing slash, or `null` when the variable is unset or not an
 * http(s) URL. Callers hide Camp List links and skip listing creation when it is `null`, so a
 * deployment without Camp List shows no dead link.
 */
export function getCampListUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_CAMP_LIST_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return raw.replace(/\/+$/, "");
  } catch {
    return null;
  }
}
