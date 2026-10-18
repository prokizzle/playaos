/**
 * Convert a shareable URL to an embeddable URL for iframe rendering.
 * Supports Google Drive and YouTube. Returns other URLs unchanged.
 */
export function toEmbedUrl(url: string): string {
  // Google Drive: /file/d/{id} or /file/d/{id}/view → /file/d/{id}/preview
  const driveMatch = url.match(/drive\.google\.com\/file\/d\/([^/?]+)/);
  if (driveMatch) {
    return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
  }

  // YouTube: watch?v={id} or youtu.be/{id} → embed/{id}
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&?/]+)/);
  if (ytMatch) {
    return `https://www.youtube.com/embed/${ytMatch[1]}`;
  }

  return url;
}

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
