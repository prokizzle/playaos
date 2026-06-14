const ALLOWED_ORIGINS = ["https://playaos.app", "https://app.playaos.app", "https://auth.playaos.app"];

export function resolveCorsOrigin(origin: string | undefined): string {
  if (!origin) return "*";

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return "";
  }

  if (ALLOWED_ORIGINS.includes(origin)) return origin;

  if (parsed.hostname.endsWith(".playaos.app")) return origin;
  if (parsed.hostname.endsWith("-feeling-mindful.vercel.app")) return origin;

  if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return origin;

  return "";
}
