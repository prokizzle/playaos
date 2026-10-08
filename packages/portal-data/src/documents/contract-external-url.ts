/** Check if a value is a valid external URL (https or http) */
export function isExternalUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch (_urlParseError) {
    // Malformed string is not a valid URL
    return false;
  }
}
