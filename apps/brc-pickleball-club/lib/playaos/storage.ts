/** Public configuration shared by the image optimizer and member-safe photo projection. */
export function publicStorageHostname(storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL): string | null {
  if (!storageUrl) return null;
  try {
    const url = new URL(storageUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !/^[a-z0-9.-]+$/.test(url.hostname)
    )
      return null;
    return url.hostname;
  } catch {
    return null;
  }
}

export function publicStoragePhoto(
  value: string | null,
  storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
): string | null {
  if (!value) return null;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  const hostname = publicStorageHostname(storageUrl);
  if (!hostname) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === hostname &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith("/storage/v1/object/public/")
      ? value
      : null;
  } catch {
    return null;
  }
}
