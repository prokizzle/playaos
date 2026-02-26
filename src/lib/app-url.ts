/**
 * Resolve the public app URL for links in emails, redirects, etc.
 * In production, never returns localhost so cron/edge runs with wrong env still get valid links.
 */

const PRODUCTION_APP_URL = "https://app.wafflecamp.com";

export function getAppUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL;
  const isProduction = process.env.VERCEL_ENV === "production";

  if (isProduction && (!envUrl || /localhost/i.test(envUrl))) {
    return PRODUCTION_APP_URL;
  }
  if (envUrl) return envUrl;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return PRODUCTION_APP_URL;
}
